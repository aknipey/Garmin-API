"""Training load (Banister fitness/fatigue), weekly structure, intensity distribution."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from .pipeline import RUN_TYPES, Dataset

CTL_DAYS, ATL_DAYS = 42, 7


def week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())


def daterange(a: date, b: date):
    d = a
    while d <= b:
        yield d
        d += timedelta(days=1)


def daily_load(ds: Dataset) -> dict[date, float]:
    out: dict[date, float] = defaultdict(float)
    for a in ds.activities:
        if a.get("trimp"):
            out[date.fromisoformat(a["date"])] += a["trimp"]
    return out


def pmc(ds: Dataset, end: date | None = None) -> list[dict[str, Any]]:
    rng = ds.date_range()
    if not rng:
        return []
    start, last = rng
    end = max(end or last, last)
    load = daily_load(ds)
    ctl = atl = 0.0
    hist: list[float] = []
    out = []
    for d in daterange(start, end):
        l = load.get(d, 0.0)
        tsb = ctl - atl
        ctl += (l - ctl) / CTL_DAYS
        atl += (l - atl) / ATL_DAYS
        hist.append(l)
        a7 = sum(hist[-7:])
        c28 = sum(hist[-28:]) / 4
        out.append({
            "date": d.isoformat(), "load": round(l, 1), "ctl": round(ctl, 1), "atl": round(atl, 1),
            "tsb": round(tsb, 1), "acwr": round(a7 / c28, 2) if c28 > 5 and len(hist) >= 28 else None,
        })
    return out


def intensity_split(zones: list[float]) -> tuple[float, float, float]:
    z = zones or [0] * 5
    return z[0] + z[1], z[2], z[3] + z[4]


def weekly(ds: Dataset) -> list[dict[str, Any]]:
    rng = ds.date_range()
    if not rng:
        return []
    start, end = week_start(rng[0]), week_start(rng[1])
    weeks: dict[date, dict[str, Any]] = {}
    w = start
    while w <= end:
        weeks[w] = {
            "week": w.isoformat(), "km": 0.0, "minutes": 0.0, "run_minutes": 0.0, "runs": 0, "trimp": 0.0,
            "type_min": {t: 0.0 for t in RUN_TYPES}, "type_km": {t: 0.0 for t in RUN_TYPES},
            "low_min": 0.0, "mod_min": 0.0, "high_min": 0.0, "long_run_km": 0.0, "long_run_min": 0.0,
        }
        w += timedelta(days=7)
    for a in ds.activities:
        wk = weeks.get(week_start(date.fromisoformat(a["date"])))
        if wk is None:
            continue
        mins = (a.get("moving_s") or a.get("duration_s") or 0) / 60
        km = (a.get("distance_m") or 0) / 1000
        rt = a.get("run_type") or "easy"
        wk["minutes"] += mins
        wk["trimp"] += a.get("trimp") or 0
        wk["type_min"][rt] = wk["type_min"].get(rt, 0) + mins
        wk["type_km"][rt] = wk["type_km"].get(rt, 0) + km
        lo, mo, hi = intensity_split(a.get("zones"))
        wk["low_min"] += lo / 60
        wk["mod_min"] += mo / 60
        wk["high_min"] += hi / 60
        if a.get("running"):
            wk["km"] += km
            wk["run_minutes"] += mins
            wk["runs"] += 1
            if km > wk["long_run_km"]:
                wk["long_run_km"], wk["long_run_min"] = km, mins
    out = []
    for w in sorted(weeks):
        wk = weeks[w]
        wk["long_share"] = round(wk["long_run_km"] / wk["km"], 3) if wk["km"] > 0 else None
        for k in ("km", "minutes", "run_minutes", "trimp", "low_min", "mod_min", "high_min", "long_run_km", "long_run_min"):
            wk[k] = round(wk[k], 2)
        wk["type_min"] = {k: round(v, 1) for k, v in wk["type_min"].items()}
        wk["type_km"] = {k: round(v, 2) for k, v in wk["type_km"].items()}
        out.append(wk)
    # ramp rate: change in CTL over the week
    p = {r["date"]: r for r in pmc(ds)}
    prev = None
    for wk in out:
        end_d = (date.fromisoformat(wk["week"]) + timedelta(days=6)).isoformat()
        c = p.get(end_d, {}).get("ctl")
        if c is None and p:
            c = p[max(p)]["ctl"]
        wk["ctl"] = c
        wk["ramp"] = round(c - prev, 2) if (c is not None and prev is not None) else None
        prev = c
    return out


def training_summary(ds: Dataset) -> dict[str, Any]:
    wk = weekly(ds)
    p = pmc(ds)
    # run type table
    stats: dict[str, dict[str, Any]] = {}
    for a in ds.activities:
        rt = a.get("run_type") or "easy"
        st = stats.setdefault(rt, {"type": rt, "count": 0, "minutes": 0.0, "km": 0.0, "hr_sum": 0.0, "hr_n": 0})
        st["count"] += 1
        st["minutes"] += (a.get("moving_s") or a.get("duration_s") or 0) / 60
        st["km"] += (a.get("distance_m") or 0) / 1000
        if a.get("avg_hr"):
            st["hr_sum"] += a["avg_hr"]
            st["hr_n"] += 1
    total_min = sum(s["minutes"] for s in stats.values()) or 1
    types = []
    for rt in RUN_TYPES:
        if rt in stats:
            s = stats[rt]
            types.append({
                "type": rt, "count": s["count"], "km": round(s["km"], 1),
                "avg_min": round(s["minutes"] / s["count"], 1),
                "avg_hr": round(s["hr_sum"] / s["hr_n"]) if s["hr_n"] else None,
                "share": round(s["minutes"] / total_min, 3),
            })
    recent = wk[-4:]
    lo = sum(w["low_min"] for w in recent)
    mo = sum(w["mod_min"] for w in recent)
    hi = sum(w["high_min"] for w in recent)
    tot = lo + mo + hi or 1
    return {
        "weekly": wk,
        "pmc": p,
        "types": types,
        "intensity_4wk": {"low": round(lo / tot, 3), "mod": round(mo / tot, 3), "high": round(hi / tot, 3)},
    }
