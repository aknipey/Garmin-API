"""Recompute derived metrics for every activity, classify run types, and load a dataset for analysis."""
from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from .. import db, settings as settings_mod
from . import activity as act_mod
from .stats import median

RUN_TYPES = ["easy", "long", "tempo", "intervals", "hills", "cross", "recovery", "race"]
RUN_TYPE_LABELS = {
    "easy": "Easy", "long": "Long run", "tempo": "Tempo / threshold", "intervals": "Intervals",
    "hills": "Hills", "cross": "Cross-training", "recovery": "Recovery", "race": "Race",
}
RACE_WORDS = ("race", "parkrun", "marathon", " 5k", " 10k", "half", "tt ", "time trial")


RACE_DISTANCES_KM = (5.0, 10.0, 21.0975, 42.195)


def classify(m: dict[str, Any], name: str, median_dur: float, ref_speed: float | None, max_hr: float,
             elev_noise: float = 0.0) -> str:
    """Combine heart-rate intensity, pace relative to *your* usual pace, structure and terrain.

    ref_speed is your typical (median) running speed over the previous ~4 months; pace_ratio > 1
    means faster than usual. Pace catches hard efforts that a lagging wrist HR under-reads."""
    if not m.get("running"):
        return "cross"
    dur = m.get("moving_s") or m.get("duration_s") or 0
    dist_km = (m.get("distance_m") or 0) / 1000
    nm = f" {(name or '').lower()} "
    if any(w in nm for w in RACE_WORDS) and "easy" not in nm:
        return "race"
    if dur < 300 or dist_km < 0.8:
        return "recovery" if dist_km < 0.8 else "easy"  # too short to judge (warm-ups, GPS blips)
    cv = m.get("speed_cv") or 0
    # GPS-only watches (no barometer) roughly double the climb; subtract the per-km noise floor
    elev_per_km = max(0.0, (m.get("elev_gain") or 0) / dist_km - elev_noise) if dist_km > 0.5 else 0
    speed = (m.get("distance_m") or 0) / dur if dur else 0
    pace_ratio = speed / ref_speed if ref_speed else 1.0
    m["pace_ratio"] = round(pace_ratio, 3)
    hr_pct = (m.get("avg_hr") or 0) / max_hr if max_hr else 0

    c = m.get("cls_time") or [0, 0, 0]
    tot = sum(c)
    if tot > 0:
        low, mod, hi = c[0] / tot, c[1] / tot, c[2] / tot
    elif hr_pct:  # summary only: infer from average HR
        low, mod, hi = (0, 0, 1.0) if hr_pct >= 0.88 else (0, 1.0, 0) if hr_pct >= 0.80 else (1.0, 0, 0)
    else:
        low, mod, hi = 1.0, 0.0, 0.0

    near_race = any(abs(dist_km - r) / r <= 0.03 for r in RACE_DISTANCES_KM)
    all_out = hi >= 0.55 or hr_pct >= 0.86 or pace_ratio >= 1.18
    # raw speed CV is inflated on undulating courses, so allow more variability for race distances
    if near_race and all_out and cv < 0.18:
        return "race"
    if hi >= 0.65 and dur >= 900 and cv < 0.09:
        return "race"
    if sustained_race(m, dur, pace_ratio):
        return "race"
    if dur >= max(4500, 1.4 * median_dur) and hi < 0.25 and pace_ratio < 1.08:
        return "long"
    if elev_per_km >= 12 and (mod + hi) >= 0.20:
        return "hills"
    if cv >= 0.17 and (hi + mod >= 0.10 or pace_ratio >= 1.0):
        return "intervals"
    if mod + hi >= 0.35 or pace_ratio >= 1.08 or hr_pct >= 0.82:
        return "tempo"
    if dur <= 2400 and low >= 0.9 and (pace_ratio <= 0.93 or hr_pct < 0.72):
        return "recovery"
    return "easy"


def sustained_hr_bar(dur_s: float) -> float:
    """HR floor (fraction of max) only an all-out effort holds for this long: ~88.5% for 20 min,
    falling ~3 points per doubling of duration (85.5% at 40 min, ~83.5% at 1 h, ~80% at 2 h)."""
    return 0.885 - 0.03 * math.log2(max(dur_s, 1200) / 1200)


def sustained_race(m: dict[str, Any], dur: float, pace_ratio: float = 1.0) -> bool:
    """Any-distance race detector (City2Surf, fun runs): HR pinned high for the whole run,
    no recovery dips, not structured like an interval session, and quicker than your usual pace
    allowing for distance (needs +2% at 20 min, ~4% slower than usual is fine at 1 h). The pace
    check keeps hot or hilly slogs, where HR is high but you weren't racing, out."""
    floor, share, cv = m.get("hr_floor"), m.get("hr_high_share"), m.get("speed_cv") or 0
    doublings = math.log2(max(dur, 1200) / 1200)
    return bool(floor and share and dur >= 1080 and share >= 0.85 and cv < 0.25
                and floor >= sustained_hr_bar(dur) and pace_ratio >= 1.02 - 0.04 * doublings)


def race_checks(m: dict[str, Any]) -> list[dict[str, Any]] | None:
    """The sustained-effort race test, criterion by criterion, for the activity page."""
    dur = m.get("moving_s") or m.get("duration_s") or 0
    if not m.get("running") or m.get("hr_floor") is None or dur < 600:
        return None
    pr = m.get("pace_ratio") or 1.0
    d = math.log2(max(dur, 1200) / 1200)
    cv = m.get("speed_cv") or 0
    return [
        {"key": "floor", "label": "HR floor (slowest 10% of minutes)", "value": m["hr_floor"], "need": round(sustained_hr_bar(dur), 3),
         "fmt": "pct_max", "ok": m["hr_floor"] >= sustained_hr_bar(dur)},
        {"key": "share", "label": "Minutes at 85%+ of max HR", "value": m["hr_high_share"], "need": 0.85, "fmt": "pct", "ok": m["hr_high_share"] >= 0.85},
        {"key": "pace", "label": "Pace vs your usual", "value": pr, "need": round(1.02 - 0.04 * d, 3), "fmt": "ratio", "ok": pr >= 1.02 - 0.04 * d},
        {"key": "steady", "label": "Pace variability (grade-adjusted)", "value": cv, "need": 0.25, "fmt": "cv", "ok": cv < 0.25, "below": True},
        {"key": "dur", "label": "Duration", "value": dur, "need": 1080, "fmt": "dur", "ok": dur >= 1080},
    ]


METRICS_VERSION = 2  # bump when activity.compute gains new fields


def _settings_key(s: dict[str, Any]) -> str:
    keys = ("max_hr", "resting_hr", "sex", "zone_method", "zone_bounds", "band_lo", "band_hi")  # elev_noise only affects classification
    return json.dumps([METRICS_VERSION] + [s.get(k) for k in keys])


def recompute_all(conn, full: bool = False) -> int:
    """Compute metrics for new/changed activities (all of them if settings changed or full=True),
    then re-classify everything in chronological order."""
    s = settings_mod.resolve(conn, settings_mod.load(conn))
    zone_lo = settings_mod.zone_thresholds(s)
    skey = _settings_key(s)
    acts = [dict(r) for r in conn.execute("SELECT * FROM activities ORDER BY start_time")]
    existing = {r["activity_id"]: r["data"] for r in conn.execute("SELECT activity_id, data FROM metrics")}
    overrides = db.kv_get(conn, "type_overrides", {}) or {}
    run_durs: list[tuple[str, float]] = []
    run_speeds: list[tuple[str, float]] = []
    all_speeds = [x["distance_m"] / x["duration_s"] for x in acts
                  if (x.get("sport") or "").endswith("running") and x.get("distance_m") and (x.get("duration_s") or 0) >= 900]
    overall_ref = median(all_speeds)
    for a in acts:
        m = None
        if not full and a["id"] in existing:
            cached = json.loads(existing[a["id"]])
            if cached.get("_skey") == skey:
                m = cached
        if m is None:
            row = conn.execute("SELECT data FROM streams WHERE activity_id=?", (a["id"],)).fetchone()
            stream = json.loads(row["data"]) if row else None
            m = act_mod.compute(a, stream, s, zone_lo)
            m["_skey"] = skey
        cutoff = (date.fromisoformat(a["date"]) - timedelta(days=56)).isoformat()
        recent = [d for (dd, d) in run_durs if dd >= cutoff]
        med = median(recent) or 2700
        spd_cut = (date.fromisoformat(a["date"]) - timedelta(days=120)).isoformat()
        recent_spd = [v for (dd, v) in run_speeds if dd >= spd_cut]
        ref = median(recent_spd) if len(recent_spd) >= 8 else overall_ref
        auto = classify(m, a.get("name") or "", med, ref, s["max_hr"], s.get("elev_noise") or 0.0)
        rt = overrides.get(a["id"], auto)
        m["run_type"], m["run_type_auto"], m["run_type_manual"] = rt, auto, a["id"] in overrides
        if m.get("running"):
            mv = m.get("moving_s") or a.get("duration_s") or 0
            run_durs.append((a["date"], mv))
            if mv >= 900 and a.get("distance_m"):
                run_speeds.append((a["date"], a["distance_m"] / mv))
        conn.execute("INSERT OR REPLACE INTO metrics(activity_id, run_type, data) VALUES(?,?,?)",
                     (a["id"], rt, json.dumps(m, separators=(",", ":"))))
    db.bump_version(conn)
    return len(acts)


@dataclass
class Dataset:
    settings: dict[str, Any]
    activities: list[dict[str, Any]] = field(default_factory=list)   # merged activity + metrics, sorted
    daily: dict[str, dict[str, Any]] = field(default_factory=dict)

    @property
    def runs(self) -> list[dict[str, Any]]:
        return [a for a in self.activities if a.get("running")]

    def date_range(self) -> tuple[date, date] | None:
        ds = [a["date"] for a in self.activities] + list(self.daily.keys())
        if not ds:
            return None
        return date.fromisoformat(min(ds)), date.fromisoformat(max(ds))


_cache: dict[str, Any] = {"version": None, "ds": None}


def load_dataset(conn) -> Dataset:
    version = db.kv_get(conn, "data_version", 0)
    if _cache["version"] == version and _cache["ds"] is not None:
        return _cache["ds"]
    s = settings_mod.resolve(conn, settings_mod.load(conn))
    acts = []
    for r in conn.execute(
        "SELECT a.*, m.run_type, m.data AS mdata FROM activities a LEFT JOIN metrics m ON m.activity_id=a.id ORDER BY a.start_time"
    ):
        a = dict(r)
        md = json.loads(a.pop("mdata") or "{}")
        md.update({k: v for k, v in a.items() if v is not None or k not in md})
        md["run_type"] = a.get("run_type") or md.get("run_type") or "easy"
        acts.append(md)
    daily = {r["date"]: dict(r) for r in conn.execute("SELECT * FROM daily ORDER BY date")}
    ds = Dataset(settings=s, activities=acts, daily=daily)
    _cache.update(version=version, ds=ds)
    return ds


def invalidate() -> None:
    _cache.update(version=None, ds=None)
