"""FastAPI backend for Pacelab."""
from __future__ import annotations

import json
import shutil
import tempfile
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import db, settings as settings_mod
from .analytics import activity as act_mod
from .analytics import fitness, health, insights, overview, pipeline, plan, race, recovery, training
from .analytics.pipeline import RUN_TYPE_LABELS, RUN_TYPES
from .ingest import garmin

app = FastAPI(title="Pacelab API", version="1.0")
app.add_middleware(
    CORSMiddleware,
    # dev server, plus the iOS app (Capacitor serves its bundled page from capacitor://localhost)
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "capacitor://localhost"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------- recompute scheduling
_state: dict[str, Any] = {"recomputing": False}


def _recompute(full: bool = False) -> None:
    _state["recomputing"] = True
    try:
        with db.session() as conn:
            pipeline.recompute_all(conn, full=full)
        pipeline.invalidate()
    finally:
        _state["recomputing"] = False


def get_ds() -> pipeline.Dataset:
    with db.session() as conn:
        return pipeline.load_dataset(conn)


# ---------------------------------------------------------------- status / settings
@app.get("/api/status")
def status() -> dict:
    with db.session() as conn:
        ds = pipeline.load_dataset(conn)
        rng = ds.date_range()
        pending = conn.execute(
            "SELECT COUNT(*) FROM activities a LEFT JOIN metrics m ON m.activity_id=a.id WHERE m.activity_id IS NULL"
        ).fetchone()[0]
        return {
            "has_data": bool(ds.activities),
            "source": db.kv_get(conn, "source"),
            "last_sync": db.kv_get(conn, "last_sync"),
            "range": [rng[0].isoformat(), rng[1].isoformat()] if rng else None,
            "counts": {"activities": len(ds.activities), "runs": len(ds.runs), "days": len(ds.daily),
                       "pending": pending},
            "recomputing": _state["recomputing"],
            "settings": ds.settings,
            "run_types": [{"key": k, "label": RUN_TYPE_LABELS[k]} for k in RUN_TYPES],
            "garmin": garmin.status(conn),
        }


class SettingsPatch(BaseModel):
    max_hr: int | None = None
    resting_hr: int | None = None
    sex: str | None = None
    birth_year: int | None = None
    zone_method: str | None = None
    zone_bounds: list[float] | None = None
    band_lo: int | None = None
    band_hi: int | None = None
    elev_noise: float | None = None


@app.put("/api/settings")
def put_settings(patch: SettingsPatch) -> dict:
    data = patch.model_dump(exclude_unset=True)
    with db.session() as conn:
        s = settings_mod.save(conn, data)
        pipeline.recompute_all(conn, full=True)
    pipeline.invalidate()
    return s


# ---------------------------------------------------------------- analytics
@app.get("/api/overview")
def get_overview() -> dict:
    ds = get_ds()
    out = overview.overview(ds)
    with db.session() as conn:
        out["goal_s"] = (db.kv_get(conn, "plan_config", {}) or {}).get("target_s") or 1080
    return out


@app.get("/api/fitness")
def get_fitness() -> dict:
    return fitness.fitness_summary(get_ds())


@app.get("/api/health")
def get_health() -> dict:
    return health.health_summary(get_ds())


@app.get("/api/training")
def get_training() -> dict:
    ds = get_ds()
    out = training.training_summary(ds)
    rng = ds.date_range()
    out["calendar"] = overview.calendar(ds, rng[1]) if rng else []
    return out


@app.get("/api/recovery")
def get_recovery() -> dict:
    return recovery.recovery_summary(get_ds())


_insight_cache: dict[tuple, Any] = {}


@app.get("/api/insights")
def get_insights(metric: str = "aerobic", lag: int = 3, block: int = 1) -> dict:
    with db.session() as conn:
        version = db.kv_get(conn, "data_version", 0)
    key = (version, metric, lag, block)
    if key not in _insight_cache:
        if len(_insight_cache) > 32:
            _insight_cache.clear()
        _insight_cache[key] = insights.analyse(get_ds(), metric, lag, block)
    return _insight_cache[key]


@app.get("/api/race")
def get_race(target: int = 1080) -> dict:
    ds = get_ds()
    out = dict(race.race_summary(ds))
    if not out.get("empty"):
        out["goal"] = race.goal_gap(out, target)
    return out


@app.get("/api/plan")
def get_plan() -> dict:
    ds = get_ds()
    with db.session() as conn:
        cfg = db.kv_get(conn, "plan_config", {}) or {}
    return plan.build_plan(ds, cfg)


class PlanConfig(BaseModel):
    start: str | None = None
    weeks: int | None = None
    target_s: int | None = None
    runs_per_week: int | None = None
    team_days: dict[str, str] | None = None
    peak_km: float | None = None
    reference: list[str] | None = None


@app.put("/api/plan")
def put_plan(cfg: PlanConfig) -> dict:
    with db.session() as conn:
        cur = db.kv_get(conn, "plan_config", {}) or {}
        cur.update(cfg.model_dump(exclude_unset=True))
        db.kv_set(conn, "plan_config", cur)
    return plan.build_plan(get_ds(), cur)


@app.get("/api/history")
def get_history() -> dict:
    return overview.history(get_ds())


# ---------------------------------------------------------------- activities
@app.get("/api/activities")
def list_activities(type: str | None = None, limit: int = 500) -> list[dict]:
    keys = ("id", "date", "start_time", "name", "sport", "run_type", "distance_m", "moving_s", "duration_s", "avg_hr",
            "max_hr", "elev_gain", "trimp", "band_speed", "decoupling", "zones")
    acts = [a for a in reversed(get_ds().activities) if not type or a.get("run_type") == type]
    return [{k: a.get(k) for k in keys} for a in acts[:limit]]


@app.get("/api/activities/{aid}")
def get_activity(aid: str) -> dict:
    ds = get_ds()
    a = next((x for x in ds.activities if x["id"] == aid), None)
    if not a:
        raise HTTPException(404, "activity not found")
    with db.session() as conn:
        row = conn.execute("SELECT data FROM streams WHERE activity_id=?", (aid,)).fetchone()
    stream = act_mod.downsample(json.loads(row["data"])) if row else {"points": []}
    out = {k: v for k, v in a.items() if not k.startswith("_")}
    out["stream"] = stream["points"]
    out["zone_bounds"] = settings_mod.zone_thresholds(ds.settings)
    out["race_checks"] = pipeline.race_checks(a)
    out["athlete_max_hr"] = ds.settings.get("max_hr")
    return out


class RunTypePatch(BaseModel):
    run_type: str


@app.put("/api/activities/{aid}/type")
def set_run_type(aid: str, body: RunTypePatch) -> dict:
    """Manual override of the automatic run-type classification."""
    if body.run_type not in RUN_TYPES:
        raise HTTPException(400, "unknown run type")
    with db.session() as conn:
        overrides = db.kv_get(conn, "type_overrides", {}) or {}
        overrides[aid] = body.run_type
        db.kv_set(conn, "type_overrides", overrides)
        pipeline.recompute_all(conn)
    pipeline.invalidate()
    return {"ok": True}


# ---------------------------------------------------------------- Garmin Personal API
def _after_sync() -> None:
    pipeline.invalidate()
    _recompute()


@app.post("/api/garmin/sync")
def garmin_sync(full: bool = False) -> dict:
    """Start a background sync. First run (or full=true) pulls the entire history."""
    if not garmin.configured():
        raise HTTPException(400, "Add GARMIN_PERSONAL_API_KEY to backend/.env and restart the backend.")
    started = garmin.start_background_sync(full, _after_sync)
    return {"started": started, "job": garmin.progress()}


@app.get("/api/garmin/sync")
def garmin_sync_status() -> dict:
    return garmin.progress()


# ---------------------------------------------------------------- FIT upload
@app.post("/api/import/fit")
async def import_fit(files: list[UploadFile] = File(...)) -> dict:
    from .ingest import fit

    tmp = Path(tempfile.mkdtemp(prefix="pacelab-fit-"))
    try:
        for f in files:
            name = Path(f.filename or "upload.fit").name
            with open(tmp / name, "wb") as out:
                shutil.copyfileobj(f.file, out)
        with db.session() as conn:
            n = fit.import_path(conn, str(tmp), log=lambda *_: None)
            pipeline.recompute_all(conn)
        pipeline.invalidate()
        return {"imported": n}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@app.post("/api/recompute")
def recompute() -> dict:
    _recompute(full=True)
    return {"ok": True}


# ---------------------------------------------------------------- built web app
# After `npm run build`, serve the app from here too: one process, one port (used by `npm run serve`).
# Mounted last so every /api route above takes precedence.
_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _DIST.is_dir():
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=_DIST, html=True), name="web")
