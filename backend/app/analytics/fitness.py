"""Fitness markers: aerobic pace at fixed HR, VO2max, decoupling, pace-duration curve, best efforts."""
from __future__ import annotations

from bisect import bisect_left, bisect_right
from datetime import date, timedelta
from typing import Any

from .activity import BEST_EFFORT_DISTANCES, MEAN_MAX_DURATIONS
from .pipeline import Dataset
from .stats import linreg, median

METRICS = {
    "aerobic": "Aerobic pace at fixed HR",
    "vo2max": "Garmin VO2max estimate",
}


class Series:
    """Sorted (date, value) points with fast trailing-window medians."""

    def __init__(self, pts: list[tuple[date, float]]):
        pts = sorted(pts)
        self.dates = [p[0] for p in pts]
        self.vals = [p[1] for p in pts]

    def __len__(self):
        return len(self.dates)

    def window(self, a: date, b: date) -> list[float]:
        """Values with a <= date <= b."""
        return self.vals[bisect_left(self.dates, a): bisect_right(self.dates, b)]

    def level(self, d: date, days: int = 28, min_n: int = 2) -> float | None:
        v = self.window(d - timedelta(days=days - 1), d)
        return median(v) if len(v) >= min_n else None


def metric_series(ds: Dataset, metric: str) -> Series:
    if metric == "vo2max":
        # daily values (API userMetrics / export MaxMetData) win; per-activity FIT values fill gaps
        by_day = {a["date"]: a["vo2max"] for a in ds.runs if a.get("vo2max")}
        by_day.update({k: v["vo2max"] for k, v in ds.daily.items() if v.get("vo2max")})
        return Series([(date.fromisoformat(k), float(v)) for k, v in by_day.items()])
    return Series([(date.fromisoformat(a["date"]), a["band_speed"]) for a in ds.runs if a.get("band_speed")])


def aerobic(ds: Dataset) -> dict[str, Any]:
    ser = metric_series(ds, "aerobic")
    pts = [{"date": a["date"], "id": a["id"], "speed": a["band_speed"], "type": a.get("run_type"),
            "seconds": a.get("band_seconds")} for a in ds.runs if a.get("band_speed")]
    trend = []
    if len(ser):
        d, end = ser.dates[0], ser.dates[-1]
        while d <= end:
            lv = ser.level(d, 42, 3)
            if lv:
                trend.append({"date": d.isoformat(), "speed": round(lv, 4)})
            d += timedelta(days=7)
    now = ser.level(ser.dates[-1], 42, 3) if len(ser) else None
    ago = ser.level(ser.dates[-1] - timedelta(days=90), 42, 3) if len(ser) else None
    year = ser.level(ser.dates[-1] - timedelta(days=365), 42, 3) if len(ser) else None
    return {"points": pts, "trend": trend, "current": now, "d90": ago, "d365": year,
            "band": [ds.settings["band_lo"], ds.settings["band_hi"]]}


def vo2(ds: Dataset) -> list[dict[str, Any]]:
    ser = metric_series(ds, "vo2max")
    return [{"date": d.isoformat(), "vo2max": v} for d, v in zip(ser.dates, ser.vals)]


def decoupling(ds: Dataset) -> list[dict[str, Any]]:
    return [{"date": a["date"], "id": a["id"], "minutes": round((a.get("moving_s") or 0) / 60),
             "decoupling": a["decoupling"], "type": a.get("run_type")}
            for a in ds.runs if a.get("decoupling") is not None and a.get("run_type") in ("easy", "long", "recovery")]


def _curve(runs: list[dict]) -> dict[int, dict[str, Any]]:
    best: dict[int, dict[str, Any]] = {}
    for a in runs:
        for k, v in (a.get("mean_max") or {}).items():
            k = int(k)
            if k not in best or v > best[k]["speed"]:
                best[k] = {"speed": v, "date": a["date"], "id": a["id"]}
    return best


def pace_curve(ds: Dataset) -> dict[str, Any]:
    runs = ds.runs
    if not runs:
        return {"curve": [], "cs": None}
    last = date.fromisoformat(runs[-1]["date"])
    r90 = [a for a in runs if date.fromisoformat(a["date"]) > last - timedelta(days=90)]
    ly = [a for a in runs if last - timedelta(days=455) < date.fromisoformat(a["date"]) <= last - timedelta(days=365)]
    c_all, c90, cly = _curve(runs), _curve(r90), _curve(ly)
    rows = []
    for d in MEAN_MAX_DURATIONS:
        rows.append({
            "duration": d,
            "all": c_all.get(d, {}).get("speed"),
            "all_date": c_all.get(d, {}).get("date"),
            "d90": c90.get(d, {}).get("speed"),
            "last_year": cly.get(d, {}).get("speed"),
        })

    def cs_fit(c):
        pts = [(d, c[d]["speed"] * d) for d in (120, 300, 600, 1200) if d in c]
        if len(pts) < 3:
            return None
        fit = linreg([p[0] for p in pts], [p[1] for p in pts])
        if not fit:
            return None
        return {"cs": round(fit[0], 4), "d_prime": round(fit[1]), "r2": round(fit[2], 3)}

    return {"curve": rows, "cs": cs_fit(c90) or cs_fit(c_all), "cs_all": cs_fit(c_all)}


def best_efforts(ds: Dataset) -> list[dict[str, Any]]:
    runs = ds.runs
    if not runs:
        return []
    last = date.fromisoformat(runs[-1]["date"])
    out = []
    for _, label in BEST_EFFORT_DISTANCES:
        best = best90 = None
        for a in runs:
            v = (a.get("best_efforts") or {}).get(label)
            if v is None:
                continue
            if best is None or v < best["time"]:
                best = {"time": v, "date": a["date"], "id": a["id"]}
            if date.fromisoformat(a["date"]) > last - timedelta(days=90) and (best90 is None or v < best90["time"]):
                best90 = {"time": v, "date": a["date"], "id": a["id"]}
        if best:
            out.append({"label": label, "best": best, "best90": best90})
    return out


def fitness_summary(ds: Dataset) -> dict[str, Any]:
    return {
        "aerobic": aerobic(ds),
        "vo2max": vo2(ds),
        "decoupling": decoupling(ds),
        "pace_curve": pace_curve(ds),
        "best_efforts": best_efforts(ds),
    }
