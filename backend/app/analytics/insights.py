"""'What works for you': which training is associated with subsequent fitness gains.

Two lenses over the entire history:

* Per week (or per block of weeks): training features of the block vs the % change in the
  fitness marker from just before the block to `lag` weeks after it. Partial correlations
  control for total training time and starting fitness (regression to the mean), and
  moving-block bootstrap CIs respect week-to-week autocorrelation.
* Per run: for every run, fitness in the window after it vs the 4 weeks before it. Compared
  by run type (effect vs all other runs) and against continuous run features, controlling
  for surrounding training volume and starting fitness.

This is observational. It finds associations in *your* data, not proven causes.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from .fitness import METRICS, Series, metric_series
from .pipeline import RUN_TYPE_LABELS, RUN_TYPES, Dataset
from .stats import (
    block_bootstrap_ci, bootstrap_mean_diff, cohens_d, mean, partial_corr, p_value, pearson,
    residualize, ridge_standardized, spearman, terciles,
)
from .training import weekly

WEEK_FEATURES: list[tuple[str, str, str]] = (
    [(f"type:{t}", f"{RUN_TYPE_LABELS[t]} minutes", "type") for t in RUN_TYPES]
    + [
        ("low_min", "Low-intensity minutes (Z1-2)", "intensity"),
        ("mod_min", "Moderate minutes (Z3)", "intensity"),
        ("high_min", "High-intensity minutes (Z4-5)", "intensity"),
        ("high_share", "High-intensity share", "intensity"),
        ("km", "Running distance (km)", "volume"),
        ("run_minutes", "Running time (min)", "volume"),
        ("runs", "Runs per week", "volume"),
        ("long_run_min", "Longest run (min)", "volume"),
        ("trimp", "Training load (TRIMP)", "volume"),
    ]
)

RUN_FEATURES: list[tuple[str, str]] = [
    ("duration_min", "Run duration (min)"),
    ("distance_km", "Run distance (km)"),
    ("high_share", "Time in Z4-5 (share)"),
    ("mod_share", "Time in Z3 (share)"),
    ("hr_pct", "Average HR (% of max)"),
    ("elev_per_km", "Climbing (m per km)"),
    ("trimp", "Run load (TRIMP)"),
    ("speed_cv", "Pace variability"),
]


def _strength(r: float | None) -> str:
    if r is None:
        return "n/a"
    a = abs(r)
    return "negligible" if a < 0.1 else "weak" if a < 0.3 else "moderate" if a < 0.5 else "strong"


def _level_fn(metric: str):
    if metric == "vo2max":
        return lambda s, d: s.level(d, 14, 1)
    return lambda s, d: s.level(d, 28, 2)


def _feature_value(wk: dict, key: str) -> float:
    if key.startswith("type:"):
        return wk["type_min"].get(key[5:], 0.0)
    if key == "high_share":
        tot = wk["low_min"] + wk["mod_min"] + wk["high_min"]
        return wk["high_min"] / tot if tot > 0 else None  # undefined in a week with no HR-zoned training
    return float(wk.get(key) or 0.0)


MIN_WORN_DAYS = 4


def _worn_days(ds: Dataset) -> dict[str, int]:
    """Days per week (keyed by Monday) on which the watch logged daily data. A week with no activities
    only counts as a real rest week if the watch was worn; otherwise it's missing data."""
    out: dict[str, int] = {}
    for d, row in ds.daily.items():
        if row.get("steps") or row.get("resting_hr"):
            dt = date.fromisoformat(d)
            wk = (dt - timedelta(days=dt.weekday())).isoformat()
            out[wk] = out.get(wk, 0) + 1
    return out


def weekly_analysis(ds: Dataset, ser: Series, metric: str, lag: int, block: int) -> dict[str, Any]:
    weeks = weekly(ds)
    level = _level_fn(metric)
    worn = _worn_days(ds)
    rows = []
    for i in range(block - 1, len(weeks)):
        blk = weeks[i - block + 1: i + 1]
        # Weeks without runs are kept (rest, illness, football-only weeks are informative), but an
        # empty week where the watch also logged nothing is unknown, not zero.
        if any(w["minutes"] <= 0 and worn.get(w["week"], 0) < MIN_WORN_DAYS for w in blk):
            continue
        start = date.fromisoformat(blk[0]["week"])
        end = date.fromisoformat(blk[-1]["week"]) + timedelta(days=6)
        pre = level(ser, start - timedelta(days=1))
        post = level(ser, end + timedelta(days=7 * lag))
        if pre is None or post is None or pre <= 0:
            continue
        row = {"week": blk[0]["week"], "end": end.isoformat(), "pre": pre, "post": post,
               "change": (post - pre) / pre * 100, "minutes": mean([w["minutes"] for w in blk]),
               "no_run_weeks": sum(1 for w in blk if w["runs"] == 0)}
        for key, _, _ in WEEK_FEATURES:
            vals = [v for v in (_feature_value(w, key) for w in blk) if v is not None]
            row[key] = mean(vals) if vals else None
        rows.append(row)

    y = [r["change"] for r in rows]
    pre = [r["pre"] for r in rows]
    tot = [r["minutes"] for r in rows]
    feats = []
    for key, label, group in WEEK_FEATURES:
        idx = [i for i, r in enumerate(rows) if r[key] is not None]
        x = [rows[i][key] for i in idx]
        if len(x) < 8 or len(set(x)) < 4:
            continue
        yk, prek, totk = [y[i] for i in idx], [pre[i] for i in idx], [tot[i] for i in idx]
        controls = [prek] + ([totk] if group in ("type", "intensity") and key != "high_share" else [])
        r = pearson(x, yk)
        pr = partial_corr(x, yk, controls)
        # bootstrap the partial correlation on pre-residualised data
        rx, ry = residualize(x, controls), residualize(yk, controls)
        ci = block_bootstrap_ci(rx, ry, pearson, block=max(4, lag + block))
        feats.append({
            "key": key, "label": label, "group": group, "n": len(x),
            "r": r, "rho": spearman(x, yk), "partial": pr, "ci": ci,
            "p": p_value(pr, len(x)),
            "robust": bool(ci and (ci[0] > 0 or ci[1] < 0)),
            "strength": _strength(pr),
            "terciles": terciles(x, yk),
            "mean_x": mean(x),
        })
    feats.sort(key=lambda f: -abs(f["partial"] or 0))

    type_cols = {f"type:{t}": [r[f"type:{t}"] for r in rows] for t in RUN_TYPES}
    type_cols["pre"] = pre
    model = ridge_standardized(type_cols, y) if rows else None
    if model:
        model["coefficients"] = [
            {"key": k, "label": RUN_TYPE_LABELS.get(k[5:], "Starting fitness (control)") if k != "pre" else "Starting fitness (control)",
             "beta": v, "control": k == "pre"}
            for k, v in sorted(model["coefficients"].items(), key=lambda kv: -kv[1])
        ]
    return {"rows": rows, "features": feats, "model": model, "mean_change": mean(y), "n": len(rows),
            "n_no_runs": sum(1 for r in rows if r["no_run_weeks"] == block),
            "n_rest": sum(1 for r in rows if r["minutes"] <= 0)}


def run_analysis(ds: Dataset, ser: Series, metric: str, lag: int) -> dict[str, Any]:
    level_min = 1 if metric == "vo2max" else 2
    max_hr = ds.settings["max_hr"]
    acts = ds.activities
    # running minutes per day for volume control
    by_day: dict[date, float] = {}
    for a in acts:
        d = date.fromisoformat(a["date"])
        by_day[d] = by_day.get(d, 0) + (a.get("moving_s") or a.get("duration_s") or 0) / 60

    rows = []
    for a in acts:
        d = date.fromisoformat(a["date"])
        before = ser.window(d - timedelta(days=28), d - timedelta(days=1))
        after = ser.window(d + timedelta(days=7), d + timedelta(days=7 + 7 * lag))
        if len(before) < level_min or len(after) < level_min:
            continue
        b = sorted(before)[len(before) // 2]
        af = sorted(after)[len(after) // 2]
        if b <= 0:
            continue
        z = a.get("zones") or [0] * 5
        zt = sum(z) or 0
        km = (a.get("distance_m") or 0) / 1000
        vol = sum(by_day.get(d + timedelta(days=k), 0) for k in range(-14, 15))
        rows.append({
            "id": a["id"], "date": a["date"], "type": a.get("run_type") or "easy", "name": a.get("name"),
            "change": (af - b) / b * 100, "pre": b, "volume": vol,
            "duration_min": (a.get("moving_s") or a.get("duration_s") or 0) / 60,
            "distance_km": km,
            "high_share": (z[3] + z[4]) / zt if zt else None,
            "mod_share": z[2] / zt if zt else None,
            "hr_pct": (a["avg_hr"] / max_hr) if a.get("avg_hr") else None,
            "elev_per_km": (a.get("elev_gain") or 0) / km if km > 0.5 else None,
            "trimp": a.get("trimp"),
            "speed_cv": a.get("speed_cv"),
        })
    if len(rows) < 10:
        return {"types": [], "features": [], "n": len(rows), "points": []}

    y = [r["change"] for r in rows]
    resid = residualize(y, [[r["pre"] for r in rows], [r["volume"] for r in rows]])
    for r, e in zip(rows, resid):
        r["adj"] = e

    types = []
    for t in RUN_TYPES:
        a_ = [r["adj"] for r in rows if r["type"] == t]
        b_ = [r["adj"] for r in rows if r["type"] != t]
        raw = [r["change"] for r in rows if r["type"] == t]
        if len(a_) < 5:
            continue
        eff = mean(a_) - mean(b_)
        ci = bootstrap_mean_diff(a_, b_)
        types.append({
            "type": t, "label": RUN_TYPE_LABELS[t], "n": len(a_), "effect": eff, "ci": ci,
            "d": cohens_d(a_, b_), "mean_change": mean(raw),
            "robust": bool(len(a_) >= 8 and ci and (ci[0] > 0 or ci[1] < 0)),
        })
    types.sort(key=lambda x: -x["effect"])

    feats = []
    runs_only = [r for r in rows if r["type"] != "cross"]
    for key, label in RUN_FEATURES:
        sub = [r for r in runs_only if r.get(key) is not None]
        if len(sub) < 10:
            continue
        x = [r[key] for r in sub]
        yy = [r["change"] for r in sub]
        controls = [[r["pre"] for r in sub], [r["volume"] for r in sub]]
        pr = partial_corr(x, yy, controls)
        rx, ry = residualize(x, controls), residualize(yy, controls)
        ci = block_bootstrap_ci(rx, ry, lambda a, b: pearson(a, b), block=10)
        feats.append({"key": key, "label": label, "n": len(sub), "r": pearson(x, yy), "partial": pr, "ci": ci,
                      "robust": bool(ci and (ci[0] > 0 or ci[1] < 0)), "strength": _strength(pr)})
    feats.sort(key=lambda f: -abs(f["partial"] or 0))
    points = [{k: r[k] for k in ("id", "date", "type", "change", "adj", "duration_min")} for r in rows]
    return {"types": types, "features": feats, "n": len(rows), "points": points, "mean_change": mean(y)}


def _findings(weekly_res: dict, run_res: dict, metric: str, lag: int) -> list[dict[str, Any]]:
    marker = "aerobic pace" if metric == "aerobic" else "VO2max"
    out = []
    for f in weekly_res["features"]:
        if not f["robust"] or f["partial"] is None or abs(f["partial"]) < 0.12:
            continue
        t = f.get("terciles") or []
        direction = "bigger" if f["partial"] > 0 else "smaller"
        detail = ""
        if len(t) == 3:
            detail = f" Your top-third weeks averaged {t[2]['mean']:+.1f}% vs {t[0]['mean']:+.1f}% in the bottom third."
        out.append({
            "kind": "weekly", "key": f["key"], "positive": f["partial"] > 0, "score": abs(f["partial"]),
            "title": f"More {f['label'].lower()} → {direction} {marker} gains",
            "text": f"Weeks with more {f['label'].lower()} were followed by {direction} improvements in {marker} "
                    f"{lag} weeks later (partial r = {f['partial']:+.2f}, {f['strength']}).{detail}",
        })
        if len(out) >= 3:
            break
    for t in run_res.get("types", []):
        if t["robust"]:
            word = "more" if t["effect"] > 0 else "less"
            out.append({
                "kind": "run", "key": t["type"], "positive": t["effect"] > 0, "score": abs(t["d"] or 0),
                "title": f"{t['label']} runs: {t['effect']:+.2f}% vs other runs",
                "text": f"In the weeks after a {t['label'].lower()} session your {marker} improved {abs(t['effect']):.2f} "
                        f"percentage points {word} than after other runs (n = {t['n']}, adjusted for volume and starting fitness).",
            })
    out.sort(key=lambda f: (not f["positive"], -f["score"]))
    return out[:5]


def analyse(ds: Dataset, metric: str = "aerobic", lag: int = 3, block: int = 1) -> dict[str, Any]:
    metric = metric if metric in METRICS else "aerobic"
    lag = max(1, min(12, lag))
    block = max(1, min(8, block))
    ser = metric_series(ds, metric)
    if len(ser) < 10:
        return {"metric": metric, "metric_label": METRICS[metric], "lag": lag, "block": block,
                "insufficient": True, "series_n": len(ser), "weekly": None, "per_run": None, "findings": []}
    w = weekly_analysis(ds, ser, metric, lag, block)
    r = run_analysis(ds, ser, metric, lag)
    return {
        "metric": metric, "metric_label": METRICS[metric], "lag": lag, "block": block,
        "insufficient": False, "series_n": len(ser),
        "weekly": w, "per_run": r, "findings": _findings(w, r, metric, lag),
    }
