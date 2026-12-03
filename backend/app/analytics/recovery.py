"""Recovery analytics built from metrics a Forerunner 45 records: resting HR, sleep, stress, Body Battery."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

from .pipeline import RUN_TYPE_LABELS, Dataset
from .stats import block_bootstrap_ci, mean, median, pearson, stdev
from .training import daily_load

HARD_TYPES = ("intervals", "tempo", "race", "hills", "long")


def _hour(iso: str | None) -> float | None:
    if not iso:
        return None
    try:
        dt = datetime.fromisoformat(iso)
    except ValueError:
        return None
    return dt.hour + dt.minute / 60


def _bed_hour(iso: str | None) -> float | None:
    h = _hour(iso)
    if h is None:
        return None
    return h + 24 if h < 15 else h  # 01:30 -> 25.5 so bedtimes sort on one axis


def slept(row: dict) -> bool:
    """A night the watch tracked. Without one, Garmin's resting HR falls back to daytime readings,
    which run several bpm high and add noise, so baselines are built from tracked nights."""
    return (row.get("sleep_s") or 0) > 3 * 3600


def _rhr_history(ds: Dataset, d: date, days: int, min_n: int) -> list[float]:
    """Resting HR for the `days` before d (excluding d): tracked nights if there are enough, else all."""
    rows = [ds.daily.get((d - timedelta(days=k)).isoformat(), {}) for k in range(1, days + 1)]
    good = [r["resting_hr"] for r in rows if r.get("resting_hr") and slept(r)]
    return good if len(good) >= min_n else [r["resting_hr"] for r in rows if r.get("resting_hr")]


def _rhr_baseline(ds: Dataset, d: date, days: int = 14) -> float | None:
    vals = _rhr_history(ds, d, days, 5)
    return median(vals) if len(vals) >= 5 else None


RHR_SPREAD_FLOOR = 1.0  # bpm: Garmin reports whole beats


def rhr_reference(ds: Dataset, d: date, days: int = 28) -> tuple[float, float] | None:
    """Your personal normal before day d: median resting HR and a robust day-to-day spread
    (1.4826 x median absolute deviation, which matches the SD for normal data but isn't
    inflated by the odd late night). Thresholds scale with *your* variability, not a fixed bpm."""
    vals = _rhr_history(ds, d, days, 10)
    if len(vals) < 10:
        return None
    m = median(vals)
    mad = median([abs(v - m) for v in vals])
    return m, max(RHR_SPREAD_FLOOR, 1.4826 * mad)


def day_table(ds: Dataset) -> list[dict[str, Any]]:
    rng = ds.date_range()
    if not rng:
        return []
    load = daily_load(ds)
    acts_by_day: dict[str, list[dict]] = defaultdict(list)
    for a in ds.activities:
        acts_by_day[a["date"]].append(a)

    band_runs = sorted((date.fromisoformat(a["date"]), a["band_speed"]) for a in ds.runs if a.get("band_speed"))
    out = []
    d = rng[0]
    while d <= rng[1]:
        key, prev = d.isoformat(), (d - timedelta(days=1)).isoformat()
        dd, dp = ds.daily.get(key, {}), ds.daily.get(prev, {})
        prev_acts = acts_by_day.get(prev, [])
        late = False
        for a in prev_acts:
            try:
                end = datetime.fromisoformat(a["start_time"]) + timedelta(seconds=a.get("duration_s") or 0)
                late = late or end.hour >= 19
            except (ValueError, TypeError):
                pass
        row = {
            "date": key,
            "rhr": dd.get("resting_hr"),
            "sleep_h": (dd["sleep_s"] / 3600) if dd.get("sleep_s") else None,
            "bed": _bed_hour(dd.get("sleep_start")),
            "wake": _hour(dd.get("sleep_end")),
            "stress": dd.get("avg_stress"),
            "stress_prev": dp.get("avg_stress"),
            "bb_max": dd.get("bb_max"),
            "load_prev": load.get(d - timedelta(days=1), 0.0),
            "late_prev": 1.0 if late else 0.0,
            "hard_prev": 1.0 if any(a.get("run_type") in ("intervals", "tempo", "race", "hills") for a in prev_acts) else 0.0,
        }
        base = _rhr_baseline(ds, d)
        row["rhr_base"] = base
        row["rhr_dev"] = (row["rhr"] - base) if (row["rhr"] and base) else None
        q = None
        for a in acts_by_day.get(key, []):
            if a.get("band_speed"):
                hist = [v for (dt_, v) in band_runs if d - timedelta(days=28) <= dt_ < d]
                if len(hist) >= 3:
                    m = median(hist)
                    q = (a["band_speed"] - m) / m * 100
        row["run_quality"] = q
        out.append(row)
        d += timedelta(days=1)
    return out


FACTORS = [
    ("sleep_h", "Sleep duration (h)"),
    ("bed", "Bedtime (later →)"),
    ("stress_prev", "Previous day's stress"),
    ("load_prev", "Previous day's training load"),
    ("hard_prev", "Hard session the day before"),
    ("late_prev", "Workout after 7 pm the day before"),
    ("bb_max", "Morning Body Battery"),
]
OUTCOMES = [
    ("rhr_dev", "Resting HR vs baseline", "lower is better"),
    ("run_quality", "Run quality (aerobic pace vs 4-wk norm)", "higher is better"),
]


def correlations(rows: list[dict], ds: Dataset) -> list[dict[str, Any]]:
    factors = list(FACTORS)
    out = []
    for okey, olabel, sense in OUTCOMES:
        items = []
        for fkey, flabel in factors:
            xs, ys = [], []
            for r in rows:
                yv = r.get(okey)
                if yv is None:
                    continue
                xv = r.get(fkey)
                if xv is None:
                    continue
                xs.append(float(xv))
                ys.append(float(yv))
            if len(xs) < 12 or len(set(xs)) < 2:
                continue
            rr = pearson(xs, ys)
            if rr is None:
                continue
            ci = block_bootstrap_ci(xs, ys, pearson, block=7, iters=300)
            # effect in outcome units: difference between top and bottom quartile of the factor
            order = sorted(range(len(xs)), key=lambda i: xs[i])
            q = max(1, len(order) // 4)
            if len(set(xs)) == 2:
                hi_ = [ys[i] for i in range(len(xs)) if xs[i] == 1.0]
                lo_ = [ys[i] for i in range(len(xs)) if xs[i] == 0.0]
            else:
                lo_ = [ys[i] for i in order[:q]]
                hi_ = [ys[i] for i in order[-q:]]
            items.append({
                "key": fkey, "label": flabel, "r": rr, "ci": ci, "n": len(xs),
                "robust": bool(ci and (ci[0] > 0 or ci[1] < 0)),
                "effect": (mean(hi_) - mean(lo_)) if hi_ and lo_ else None,
            })
        items.sort(key=lambda i: -abs(i["r"]))
        out.append({"key": okey, "label": olabel, "sense": sense, "factors": items})
    return out


def recovery_time(ds: Dataset, rows: list[dict]) -> list[dict[str, Any]]:
    by_date = {r["date"]: r for r in rows}
    loads = sorted(a["trimp"] for a in ds.runs if a.get("trimp"))
    p80 = loads[int(len(loads) * 0.8)] if loads else 1e9
    res: dict[str, list[int]] = defaultdict(list)
    for a in ds.activities:
        rt = a.get("run_type")
        if rt not in HARD_TYPES and (a.get("trimp") or 0) < p80:
            continue
        d = date.fromisoformat(a["date"])
        base = _rhr_baseline(ds, d, 7)
        if base is None:
            continue
        days = None
        elevated = False
        for k in range(1, 8):
            r = by_date.get((d + timedelta(days=k)).isoformat())
            if not r or r["rhr"] is None:
                continue
            if r["rhr"] > base + 1:
                elevated = True
            else:
                days = k if elevated else 0
                break
        if days is None:
            days = 7 if elevated else 0
        res[rt or "easy"].append(days)
    out = []
    for rt, v in res.items():
        if len(v) >= 3:
            out.append({"type": rt, "label": RUN_TYPE_LABELS.get(rt, rt), "days": round(mean(v), 2),
                        "n": len(v), "pct_elevated": round(sum(1 for x in v if x > 0) / len(v), 2)})
    out.sort(key=lambda x: -x["days"])
    return out


def strain(ds: Dataset, rows: list[dict], days: int = 150) -> list[dict[str, Any]]:
    """Composite early-warning score: how unusual today's RHR, stress, sleep and Body Battery are
    relative to the trailing 30 days. > 1.5 suggests illness or overreaching is brewing."""
    out = []
    for i, r in enumerate(rows):
        if i < len(rows) - days:
            continue
        hist = rows[max(0, i - 30): i]

        def z(key, invert=False):
            v = r.get(key)
            if key == "rhr":
                ref = rhr_reference(ds, date.fromisoformat(r["date"]), 30)
                return None if v is None or ref is None else (v - ref[0]) / ref[1]
            hv = [h[key] for h in hist if h.get(key) is not None]
            if v is None or len(hv) < 10:
                return None
            sd = stdev(hv) or 1.0
            zz = (v - mean(hv)) / max(sd, 1e-6)
            return -zz if invert else zz

        comps = {"rhr": z("rhr"), "stress": z("stress"), "bb": z("bb_max", True), "sleep": z("sleep_h", True)}
        weights = {"rhr": 0.45, "stress": 0.2, "bb": 0.2, "sleep": 0.15}
        have = {k: v for k, v in comps.items() if v is not None}
        if "rhr" not in have:
            continue
        wsum = sum(weights[k] for k in have)
        score = sum(weights[k] * v for k, v in have.items()) / wsum
        out.append({"date": r["date"], "score": round(score, 2),
                    **{k: (round(v, 2) if v is not None else None) for k, v in comps.items()}})
    return out


def _status(score: float | None) -> dict[str, str]:
    if score is None:
        return {"level": "unknown", "label": "Not enough data"}
    if score >= 1.5:
        return {"level": "critical", "label": "Strained: consider an easy day"}
    if score >= 0.8:
        return {"level": "warning", "label": "Elevated: keep intensity in check"}
    return {"level": "good", "label": "Normal"}


def recovery_summary(ds: Dataset) -> dict[str, Any]:
    rows = day_table(ds)
    st = strain(ds, rows)
    recent = st[-3:]
    cur = mean([x["score"] for x in recent]) if recent else None
    sleep_rows = [r for r in rows if r["sleep_h"]][-60:]
    beds14 = [r["bed"] for r in sleep_rows[-14:] if r["bed"] is not None]
    wakes14 = [r["wake"] for r in sleep_rows[-14:] if r["wake"] is not None]
    rhr = [{"date": r["date"], "rhr": r["rhr"], "base": r["rhr_base"]} for r in rows if r["rhr"]]
    return {
        "status": {**_status(cur), "score": cur},
        "strain": st,
        "rhr": rhr[-365:],
        "sleep": [{"date": r["date"], "hours": round(r["sleep_h"], 2), "bed": r["bed"], "wake": r["wake"]} for r in sleep_rows],
        "regularity": {
            "bed_sd_min": round((stdev(beds14) or 0) * 60) if len(beds14) >= 5 else None,
            "wake_sd_min": round((stdev(wakes14) or 0) * 60) if len(wakes14) >= 5 else None,
            "avg_sleep_h": round(mean([r["sleep_h"] for r in sleep_rows[-14:]]) or 0, 2) if sleep_rows else None,
        },
        "correlations": correlations(rows, ds),
        "recovery_time": recovery_time(ds, rows),
    }
