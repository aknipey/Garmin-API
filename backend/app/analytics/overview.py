"""Overview dashboard + year-over-year history."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from .pipeline import Dataset
from .stats import mean
from .training import pmc, weekly
from . import health, race, recovery


def _form_label(tsb: float | None, ctl: float | None) -> str:
    if tsb is None or not ctl:
        return "No data"
    rel = tsb / ctl
    if rel > 0.25:
        return "Very fresh: fitness may be fading"
    if rel > 0.05:
        return "Fresh: good for racing"
    if rel > -0.10:
        return "Neutral"
    if rel > -0.30:
        return "Productive training"
    return "Heavy fatigue: watch recovery"


def calendar(ds: Dataset, end: date, days: int = 371) -> list[dict[str, Any]]:
    km: dict[str, float] = defaultdict(float)
    load: dict[str, float] = defaultdict(float)
    types: dict[str, list] = defaultdict(list)
    for a in ds.activities:
        km[a["date"]] += (a.get("distance_m") or 0) / 1000 if a.get("running") else 0
        load[a["date"]] += a.get("trimp") or 0
        types[a["date"]].append(a.get("run_type"))
    out = []
    start = end - timedelta(days=days - 1)
    start -= timedelta(days=start.weekday())
    d = start
    while d <= end:
        k = d.isoformat()
        out.append({"date": k, "km": round(km.get(k, 0), 2), "load": round(load.get(k, 0)), "types": types.get(k, [])})
        d += timedelta(days=1)
    return out


def _vo2(ds: Dataset, end: date) -> dict[str, Any]:
    """Latest Garmin VO2max and the change vs ~90 days earlier."""
    pts = sorted((d, r["vo2max"]) for d, r in ds.daily.items() if r.get("vo2max"))
    if not pts:
        return {"value": None, "delta": None}
    cut = (end - timedelta(days=90)).isoformat()
    older = [v for d, v in pts if d <= cut]
    return {"value": pts[-1][1], "delta": round(pts[-1][1] - older[-1], 1) if older else None}


def _sleep(ds: Dataset, end: date) -> dict[str, Any]:
    hrs = []
    for k in range(7):
        s = ds.daily.get((end - timedelta(days=k)).isoformat(), {}).get("sleep_s")
        if s and s > 3 * 3600:
            hrs.append(s / 3600)
    return {"avg": round(mean(hrs), 1) if hrs else None, "nights": len(hrs)}


def overview(ds: Dataset) -> dict[str, Any]:
    rng = ds.date_range()
    if not rng:
        return {"empty": True}
    end = rng[1]
    p = pmc(ds)
    wk = weekly(ds)
    cur = p[-1] if p else {}
    this_week = wk[-1] if wk else None
    prev4 = wk[-5:-1]
    rec = recovery.recovery_summary(ds)
    rhr_recent = [r["rhr"] for r in rec["rhr"][-7:]]
    rhr_base = [r["rhr"] for r in rec["rhr"][-67:-7]]
    hl = {m["key"]: m for m in health.health_summary(ds).get("markers", [])}
    ill, act = hl.get("illness", {}), hl.get("activity", {})
    r5 = None
    rs = race.race_summary(ds)
    if not rs.get("empty"):
        five = next((d for d in rs["distances"] if d["distance"] == 5000.0), None)
        if five:
            r5 = {"time": five["time"], "lo": five["lo"], "hi": five["hi"],
                  "history": [{"date": h["date"], "time": h["time"]} for h in rs.get("history", [])[-26:]]}
    recent = []
    for a in reversed(ds.activities[-8:]):
        recent.append({k: a.get(k) for k in ("id", "date", "start_time", "name", "sport", "run_type", "distance_m",
                                              "moving_s", "duration_s", "avg_hr", "trimp", "band_speed")})
    return {
        "empty": False,
        "range": [rng[0].isoformat(), end.isoformat()],
        "counts": {"activities": len(ds.activities), "runs": len(ds.runs), "days": len(ds.daily)},
        "week": {
            "km": this_week["km"] if this_week else 0,
            "runs": this_week["runs"] if this_week else 0,
            "avg4_km": round(mean([w["km"] for w in prev4]) or 0, 1),
            "spark": [{"week": w["week"], "km": w["km"]} for w in wk[-12:]],
        },
        "form": {"ctl": cur.get("ctl"), "atl": cur.get("atl"), "tsb": cur.get("tsb"), "acwr": cur.get("acwr"),
                 "label": _form_label(cur.get("tsb"), cur.get("ctl")),
                 "spark": [{"date": x["date"], "tsb": x["tsb"]} for x in p[-60:]]},
        "race5k": r5,
        "vo2": _vo2(ds, end),
        "rhr": {"recent": mean(rhr_recent), "baseline": mean(rhr_base),
                "spark": [{"date": r["date"], "rhr": r["rhr"]} for r in rec["rhr"][-60:]]},
        "illness": {"status": ill.get("status"), "dev": ill.get("value"), "threshold": ill.get("threshold")},
        "sleep": _sleep(ds, end),
        "intensity": {"week": act.get("value"), "status": act.get("status")},
        "status": rec["status"],
        "recent": recent,
    }


def history(ds: Dataset) -> dict[str, Any]:
    by_year: dict[int, dict[int, float]] = defaultdict(lambda: defaultdict(float))
    monthly: dict[str, float] = defaultdict(float)
    for a in ds.runs:
        d = date.fromisoformat(a["date"])
        km = (a.get("distance_m") or 0) / 1000
        by_year[d.year][d.timetuple().tm_yday] += km
        monthly[f"{d.year}-{d.month:02d}"] += km
    years = []
    for y in sorted(by_year):
        acc, pts = 0.0, []
        last_day = 366 if y % 4 == 0 else 365
        rng = ds.date_range()
        if rng and rng[1].year == y:
            last_day = rng[1].timetuple().tm_yday
        for doy in range(1, last_day + 1):
            acc += by_year[y].get(doy, 0)
            if doy % 7 == 0 or doy == last_day:
                pts.append({"doy": doy, "km": round(acc, 1)})
        years.append({"year": y, "total": round(acc, 1), "points": pts})
    return {"years": years, "monthly": [{"month": k, "km": round(v, 1)} for k, v in sorted(monthly.items())]}
