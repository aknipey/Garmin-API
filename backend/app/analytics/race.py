"""Race-time prediction: several independent models, each back-tested on *your* past races and
blended by how well it actually predicted them.

Evidence base:
- Daniels & Gilbert (1979) oxygen-cost / time-to-exhaustion equations -> VDOT, a pace-equivalence
  score that lets a 5 km on one day be compared with a 5 km (or 10 km) on another.
- Riegel (1981): t2 = t1 * (d2/d1)^1.06 for cross-distance equivalence.
- Critical speed (Hill 1993; Jones & Vanhatalo 2017): distance = CS * t + D'. Smyth & Muniz-Pumares
  (2020) showed CS from everyday training data predicts race performance.
- Garmin VO2max (Firstbeat) is an estimate from HR vs pace. It is calibrated here against your own
  race results rather than taken at face value.
- Tanda (2011): marathon pace from weekly km and mean training pace, a volume-aware cross-check.
- Hill cost: Daniels' rule of thumb (each 1% of uphill costs ~12-15 s/mile, downhill returns
  ~8 s/mile) gives ~0.34 s per metre climbed on a loop course at ~3:50/km.
- Taper: Bosquet et al. (2007) meta-analysis. A 2-week taper that cuts volume 41-60% while
  keeping intensity improves performance by ~2% on average.
"""
from __future__ import annotations

import math
from bisect import bisect_left
from datetime import date, timedelta
from typing import Any

from .fitness import Series, metric_series
from .pipeline import Dataset
from .stats import mean, median, ols, quantile, stdev
from .training import pmc

RACE_DISTANCES = [(5000.0, "5 km"), (10000.0, "10 km"), (21097.5, "Half marathon"), (42195.0, "Marathon")]
NEAR = 0.03
HILL_S_PER_M = 0.34      # net seconds per metre of climb (loop course) at a reference pace of 230 s/km
HILL_REF_PACE = 230.0
TAPER_GAIN = 0.02        # Bosquet 2007 mean effect
FITNESS_TAU = 42.0       # days; same time constant as the Banister fitness (CTL) curve
MODEL_LABELS = {
    "recent": "Recent races",
    "vo2": "Garmin VO2max, calibrated to you",
    "aerobic": "Fitness markers model",
    "cs": "Critical speed",
}
MODEL_INFO = {
    "recent": "Your maximal efforts from the last 120 days, converted to a flat-course VDOT and weighted by recency (42-day half-life-like decay).",
    "vo2": "Garmin's VO2max tends to sit above race-derived VDOT. The ratio between the two at your past races is used to translate today's VO2max into a race prediction.",
    "aerobic": "Ridge regression trained on your own races: aerobic pace at fixed HR, resting HR, fitness (CTL), weekly km and runs per week, each measured in the weeks before the race.",
    "cs": "Critical speed and D′ fitted to your best 2–20 minute efforts in the last 90 days (hill-adjusted).",
}


# ------------------------------------------------------------------------------- Daniels VDOT
def vdot(dist_m: float, t_s: float) -> float | None:
    if not dist_m or not t_s or t_s <= 0:
        return None
    tm = t_s / 60
    v = dist_m / tm  # m/min
    vo2 = -4.60 + 0.182258 * v + 0.000104 * v * v
    pct = 0.8 + 0.1894393 * math.exp(-0.012778 * tm) + 0.2989558 * math.exp(-0.1932605 * tm)
    return vo2 / pct


def time_for(vd: float, dist_m: float) -> float:
    lo, hi = dist_m / 10.0, dist_m / 1.0  # 10 m/s .. 1 m/s
    for _ in range(60):
        mid = (lo + hi) / 2
        if vdot(dist_m, mid) > vd:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def speed_at_vo2(vo2: float) -> float:
    """m/s at which the oxygen cost equals vo2 (ml/kg/min)."""
    a, b, c = 0.000104, 0.182258, -4.60 - vo2
    v = (-b + math.sqrt(b * b - 4 * a * c)) / (2 * a)
    return v / 60


def training_paces(vd: float) -> dict[str, Any]:
    """Daniels-style training intensities as speeds (m/s)."""
    return {
        "easy": [speed_at_vo2(0.65 * vd), speed_at_vo2(0.74 * vd)],
        "marathon": 42195 / time_for(vd, 42195),
        "threshold": speed_at_vo2(0.88 * vd),
        "interval": speed_at_vo2(0.975 * vd),
        "repetition": 1609.34 / time_for(vd, 1609.34),
        "race5k": 5000 / time_for(vd, 5000),
    }


def hill_cost(true_climb_m: float, pace_s_km: float) -> float:
    return max(0.0, true_climb_m) * HILL_S_PER_M * pace_s_km / HILL_REF_PACE


# ------------------------------------------------------------------------------- efforts
def _near(dist_m: float) -> tuple[float, str] | None:
    for d, lbl in RACE_DISTANCES:
        if abs(dist_m - d) / d <= NEAR:
            return d, lbl
    return None


RACE_WORDS = ("race", "parkrun", "city2surf", "city to surf", "fun run", "time trial", " tt", "5k", "10k", "half", "marathon")


def efforts(ds: Dataset) -> list[dict[str, Any]]:
    """Candidate race efforts, each converted to a flat-course VDOT.

    - whole runs at a standard race distance, or any run labelled a race (e.g. City2Surf's 14 km)
    - 5/10 km segments inside longer runs (kept for context, never treated as maximal)

    An effort counts as *maximal* (used to train and test the models) when it was labelled a race, or
    when the average HR was >= 85% of max AND it is within 1.5 VDOT of your best effort in the
    surrounding +-45 days. That filters out parkruns jogged as a tempo or with friends."""
    s = ds.settings
    max_hr, noise = s["max_hr"], s.get("elev_noise") or 0.0
    out = []
    for a in ds.runs:
        dist, dur = a.get("distance_m") or 0, a.get("duration_s") or 0
        if dist < 2900 or dur < 600:
            continue
        km = dist / 1000
        raw_pk = (a.get("elev_gain") or 0) / km
        true_pk = max(0.0, raw_pk - noise)
        hrp = (a.get("avg_hr") or 0) / max_hr if max_hr else 0
        rt = a.get("run_type")
        nm = f" {(a.get('name') or '').lower()} "
        labelled = bool(a.get("run_type_manual") and rt == "race") or any(w in nm for w in RACE_WORDS)
        cands = []
        nr = _near(dist)
        if nr:
            cands.append((nr[0], nr[1], dur, "whole"))
        else:
            if (labelled or (rt == "race" and hrp >= 0.86)) and dur >= 720:
                cands.append((dist, f"{km:.1f} km", dur, "whole"))
            for d, lbl in RACE_DISTANCES[:2]:
                t = (a.get("best_efforts") or {}).get(lbl)
                if t and dist > d * (1 + NEAR):
                    cands.append((d, lbl, t, "segment"))
        for d, lbl, t, kind in cands:
            climb = true_pk * d / 1000
            cost = hill_cost(climb, t / (d / 1000))
            flat = t - cost
            vd = vdot(d, flat)
            if vd is None or not (25 <= vd <= 80):
                continue  # GPS glitches, walks
            out.append({
                "id": a["id"], "date": a["date"], "name": a.get("name"), "label": lbl, "distance": d,
                "kind": kind, "time": round(t), "flat_time": round(flat), "hill_cost": round(cost),
                "climb_true": round(climb), "climb_raw": round(raw_pk * d / 1000),
                "avg_hr": a.get("avg_hr"), "hr_pct": round(hrp, 3) if hrp else None,
                "vdot": round(vd, 2), "run_type": rt, "labelled": labelled,
                "_hard": kind == "whole" and (labelled or hrp >= 0.85),
            })
    out.sort(key=lambda e: e["date"])
    hard = [e for e in out if e["_hard"]]
    for e in out:
        if not e.pop("_hard"):
            e["maximal"] = False
            continue
        d0 = date.fromisoformat(e["date"])
        near = [x["vdot"] for x in hard if abs((date.fromisoformat(x["date"]) - d0).days) <= 45]
        e["maximal"] = e["labelled"] or e["vdot"] >= max(near) - 1.5
    return out


# ------------------------------------------------------------------------------- features
class Features:
    """Fitness markers as of a date, measured strictly before it."""

    def __init__(self, ds: Dataset):
        self.vo2 = metric_series(ds, "vo2max")
        self.aer = metric_series(ds, "aerobic")
        self.rhr = Series([(date.fromisoformat(k), float(v["resting_hr"])) for k, v in ds.daily.items() if v.get("resting_hr")])
        self.ctl = {r["date"]: r["ctl"] for r in pmc(ds)}
        runs = [(date.fromisoformat(a["date"]), (a.get("distance_m") or 0) / 1000, a.get("duration_s") or 0) for a in ds.runs]
        runs.sort()
        self.run_dates = [r[0] for r in runs]
        self.run_km = [r[1] for r in runs]
        self.run_s = [r[2] for r in runs]

    def _runs_between(self, a: date, b: date) -> range:
        return range(bisect_left(self.run_dates, a), bisect_left(self.run_dates, b))

    def at(self, d: date) -> dict[str, float | None]:
        prev = d - timedelta(days=1)
        idx = self._runs_between(d - timedelta(days=42), d)
        km = sum(self.run_km[i] for i in idx)
        return {
            "vo2": self.vo2.level(prev, 28, 1),
            "aerobic": self.aer.level(prev, 56, 2),
            "rhr": self.rhr.level(prev, 28, 7),
            "ctl": self.ctl.get(prev.isoformat()),
            "km_week": km / 6,
            "runs_week": len(idx) / 6,
        }

    def volume(self, d: date, weeks: int = 8) -> tuple[float, float | None]:
        """Mean weekly km and mean training pace (s/km) over the weeks before d (Tanda inputs)."""
        idx = self._runs_between(d - timedelta(days=7 * weeks), d)
        km = sum(self.run_km[i] for i in idx)
        secs = sum(self.run_s[i] for i in idx)
        return km / weeks, (secs / km if km > 0 else None)


FEATURE_LABELS = {
    "aerobic": "Aerobic pace at fixed HR",
    "rhr": "Resting heart rate",
    "ctl": "Fitness (CTL)",
    "km_week": "Weekly running km",
    "runs_week": "Runs per week",
}


# ------------------------------------------------------------------------------- models
def m_recent(D: date, eff: list[dict]) -> float | None:
    pts = [(e["vdot"], (D - date.fromisoformat(e["date"])).days) for e in eff
           if e["maximal"] and 0 < (D - date.fromisoformat(e["date"])).days <= 120]
    if not pts:
        return None
    w = [math.exp(-age / FITNESS_TAU) for _, age in pts]
    return sum(v * wi for (v, _), wi in zip(pts, w)) / sum(w)


def m_vo2(D: date, eff: list[dict], F: Features) -> float | None:
    now = F.vo2.level(D - timedelta(days=1), 28, 1)
    if not now:
        return None
    ratios = []
    for e in eff:
        if not e["maximal"]:
            continue
        v = F.vo2.level(date.fromisoformat(e["date"]), 28, 1)
        if v:
            ratios.append(e["vdot"] / v)
    if len(ratios) < 3:
        return None
    return median(ratios[-12:]) * now


def _fit_reg(rows: list[tuple[dict, float]], keys: list[str], lam: float = 3.0):
    X = [[r[0][k] for k in keys] for r in rows]
    y = [r[1] for r in rows]
    mu = [mean([x[j] for x in X]) for j in range(len(keys))]
    sd = [stdev([x[j] for x in X]) or 1.0 for j in range(len(keys))]
    ym = mean(y)
    Z = [[(x[j] - mu[j]) / sd[j] for j in range(len(keys))] for x in X]
    beta = ols(Z, [v - ym for v in y], lam=lam)
    if beta is None:
        return None
    return {"keys": keys, "mu": mu, "sd": sd, "ym": ym, "beta": beta, "n": len(y)}


def _reg_predict(fit, f: dict) -> float | None:
    if fit is None or any(f.get(k) is None for k in fit["keys"]):
        return None
    return fit["ym"] + sum(b * (f[k] - m) / s for b, k, m, s in zip(fit["beta"], fit["keys"], fit["mu"], fit["sd"]))


def _reg_rows(eff: list[dict], F: Features, keys: list[str], cache: dict) -> list[tuple[dict, float]]:
    rows = []
    for e in eff:
        if not e["maximal"]:
            continue
        f = cache.get(e["date"])
        if f is None:
            f = cache[e["date"]] = F.at(date.fromisoformat(e["date"]))
        if all(f.get(k) is not None for k in keys):
            rows.append((f, e["vdot"]))
    return rows


def m_aerobic(D: date, eff: list[dict], F: Features, cache: dict, keys: list[str]):
    rows = _reg_rows(eff, F, keys, cache)
    if len(rows) < max(10, 2 * len(keys)):
        return None, None
    fit = _fit_reg(rows, keys)
    fD = cache.get(D.isoformat()) or F.at(D)
    return _reg_predict(fit, fD), fit


def _flat_factor(a: dict, noise: float) -> float:
    dist, dur = a.get("distance_m") or 0, a.get("duration_s") or 0
    if dist < 1000 or dur <= 0:
        return 1.0
    km = dist / 1000
    true = max(0.0, (a.get("elev_gain") or 0) / km - noise) * km
    cost = hill_cost(true, dur / km)
    return dur / max(dur - cost, dur * 0.8)


def m_cs(D: date, ds: Dataset, noise: float) -> dict | None:
    lo = (D - timedelta(days=90)).isoformat()
    hi = D.isoformat()
    best: dict[int, float] = {}
    for a in ds.runs:
        if not (lo <= a["date"] < hi):
            continue
        f = _flat_factor(a, noise)
        for k, v in (a.get("mean_max") or {}).items():
            k = int(k)
            if k in (120, 300, 600, 1200) and v * f > best.get(k, 0):
                best[k] = v * f
    if len(best) < 3:
        return None
    ts = sorted(best)
    xs, ys = ts, [best[t] * t for t in ts]
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx <= 0:
        return None
    cs = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    dp = my - cs * mx
    pred_y = [cs * x + dp for x in xs]
    ss_res = sum((a - b) ** 2 for a, b in zip(ys, pred_y))
    ss_tot = sum((a - my) ** 2 for a in ys) or 1
    if cs <= 2 or dp < 0 or dp > 600:
        return None
    t5 = (5000 - dp) / cs
    return {"cs": cs, "d_prime": dp, "r2": 1 - ss_res / ss_tot, "vdot": vdot(5000, t5), "points": len(best)}


# ------------------------------------------------------------------------------- engine
def _all_models(D: date, eff_before: list[dict], ds: Dataset, F: Features, cache: dict, keys: list[str]) -> dict[str, float]:
    noise = ds.settings.get("elev_noise") or 0.0
    out = {}
    v = m_recent(D, eff_before)
    if v:
        out["recent"] = v
    v = m_vo2(D, eff_before, F)
    if v:
        out["vo2"] = v
    v, _ = m_aerobic(D, eff_before, F, cache, keys)
    if v:
        out["aerobic"] = v
    c = m_cs(D, ds, noise)
    if c and c["vdot"]:
        out["cs"] = c["vdot"]
    return out


def _feature_keys(F: Features, eff: list[dict], cache: dict) -> list[str]:
    """Use the markers that exist for most of your races (e.g. resting HR history may be shorter)."""
    keys = []
    maxi = [e for e in eff if e["maximal"]]
    for k in FEATURE_LABELS:
        have = 0
        for e in maxi:
            f = cache.get(e["date"])
            if f is None:
                f = cache[e["date"]] = F.at(date.fromisoformat(e["date"]))
            have += f.get(k) is not None
        if maxi and have >= 0.7 * len(maxi):
            keys.append(k)
    return keys


def _blend(preds: dict[str, float], weights: dict[str, float]) -> float | None:
    ws = {k: weights.get(k, 0) for k in preds if weights.get(k, 0) > 0}
    if not ws:
        return preds.get("recent") or (mean(list(preds.values())) if preds else None)
    return sum(preds[k] * w for k, w in ws.items()) / sum(ws.values())


_cache: dict[str, Any] = {"key": None, "out": None}


def race_summary(ds: Dataset) -> dict[str, Any]:
    key = (id(ds), ds.settings.get("elev_noise"))
    if _cache["key"] == key:
        return _cache["out"]
    out = _compute(ds)
    _cache.update(key=key, out=out)
    return out


def _compute(ds: Dataset) -> dict[str, Any]:
    eff = efforts(ds)
    rng = ds.date_range()
    if not eff or not rng:
        return {"empty": True}
    F = Features(ds)
    cache: dict[str, dict] = {}
    keys = _feature_keys(F, eff, cache)
    maxi = [e for e in eff if e["maximal"]]

    # ---- rolling-origin back-test: predict each maximal effort using only what came before it
    bt: list[dict] = []
    for e in maxi:
        D = date.fromisoformat(e["date"])
        before = [x for x in eff if x["date"] < e["date"]]
        preds = _all_models(D, before, ds, F, cache, keys)
        if preds:
            bt.append({"date": e["date"], "actual": e["vdot"], "preds": preds, "id": e["id"]})

    stats_by: dict[str, dict] = {}
    for k in MODEL_LABELS:
        errs = [b["preds"][k] - b["actual"] for b in bt if k in b["preds"]]
        if errs:
            rmse = math.sqrt(sum(x * x for x in errs) / len(errs))
            stats_by[k] = {"n": len(errs), "rmse": rmse, "bias": mean(errs), "mae": mean([abs(x) for x in errs])}
    # weight by mean absolute error: one heatwave race shouldn't decide which model you trust
    weights = {k: 1 / max(v["mae"], 0.5) ** 2 for k, v in stats_by.items() if v["n"] >= 6}

    ens_err = []
    for b in bt:
        p = _blend(b["preds"], weights)
        if p is not None:
            b["ensemble"] = p
            ens_err.append(p - b["actual"])
    ens_rmse = math.sqrt(sum(x * x for x in ens_err) / len(ens_err)) if len(ens_err) >= 4 else 2.0
    ens_mae = mean([abs(x) for x in ens_err]) if len(ens_err) >= 4 else 1.6
    # 80% range from the empirical error distribution when there is enough history; else normal approx.
    if len(ens_err) >= 20:
        q_lo, q_hi = quantile(ens_err, 0.1), quantile(ens_err, 0.9)
    else:
        q_lo, q_hi = -1.2816 * ens_mae * 1.25, 1.2816 * ens_mae * 1.25

    # ---- today
    today = rng[1] + timedelta(days=1)
    preds = _all_models(today, eff, ds, F, cache, keys)
    current = _blend(preds, weights)
    if current is None:
        return {"empty": True}
    _, fit = m_aerobic(today, eff, F, cache, keys)
    feats_now = F.at(today)

    # ---- factor contributions (relative to your average race-day markers)
    factors = []
    if fit:
        base_t = time_for(fit["ym"], 5000)
        for b, k, m, sd in zip(fit["beta"], fit["keys"], fit["mu"], fit["sd"]):
            v = feats_now.get(k)
            if v is None:
                continue
            contrib = b * (v - m) / sd
            factors.append({
                "key": k, "label": FEATURE_LABELS[k], "value": v, "typical": m, "beta": b,
                "vdot": contrib, "seconds": time_for(fit["ym"] + contrib, 5000) - base_t,
            })
        factors.sort(key=lambda f: abs(f["vdot"]), reverse=True)

    # ---- times at each distance
    # error = predicted - actual, so actual = predicted - error
    lo_v, hi_v = current - q_hi, current - q_lo
    km_wk, mean_pace = F.volume(today)
    dists = []
    for d, lbl in RACE_DISTANCES:
        row = {"label": lbl, "distance": d, "time": time_for(current, d),
               "lo": time_for(hi_v, d), "hi": time_for(lo_v, d)}
        if d >= 21097.5:
            row["volume_warning"] = km_wk < (40 if d > 30000 else 25)
        if d == 42195.0 and mean_pace:
            # Tanda 2011: Pm (s/km) = 17.1 + 140 exp(-0.0053 K) + 0.55 P
            pm = 17.1 + 140.0 * math.exp(-0.0053 * km_wk) + 0.55 * mean_pace
            row["tanda"] = pm * 42.195
        dists.append(row)

    # Riegel cross-check from the most recent maximal race
    last_race = maxi[-1] if maxi else None
    riegel = None
    if last_race:
        riegel = {d_lbl: last_race["flat_time"] * (d / last_race["distance"]) ** 1.06 for d, d_lbl in RACE_DISTANCES}

    # ---- prediction history (weekly) + how long improvements took you in the past
    history = []
    start = date.fromisoformat(eff[0]["date"]) + timedelta(days=28)
    d = start - timedelta(days=start.weekday())
    while d <= today:
        before = [x for x in eff if x["date"] < d.isoformat()]
        p = _all_models(d, before, ds, F, cache, keys)
        v = _blend(p, weights)
        if v:
            history.append({"date": d.isoformat(), "vdot": round(v, 2), "time": round(time_for(v, 5000))})
        d += timedelta(days=7)

    # trailing 4-week median: one stray model in a race-free stretch shouldn't spike the line
    raw = [h["vdot"] for h in history]
    for i, h in enumerate(history):
        v = median(raw[max(0, i - 3): i + 1])
        h["vdot"], h["time"] = round(v, 2), round(time_for(v, 5000))

    rates = []
    for i, a in enumerate(history):
        da = date.fromisoformat(a["date"])
        later = [h for h in history[i + 1:] if 42 <= (date.fromisoformat(h["date"]) - da).days <= 126]
        if later:
            b = max(later, key=lambda h: h["vdot"])
            gain = b["vdot"] - a["vdot"]
            if gain > 0.3:
                rates.append(gain / ((date.fromisoformat(b["date"]) - da).days / 7))
    rate_typ = quantile(rates, 0.5) if len(rates) >= 3 else None
    rate_best = quantile(rates, 0.9) if len(rates) >= 3 else None

    cs_now = m_cs(today, ds, ds.settings.get("elev_noise") or 0.0)

    return {
        "empty": False,
        "as_of": today.isoformat(),
        "vdot": current,
        "interval_vdot": [lo_v, hi_v],
        "ensemble_rmse": ens_rmse,
        "ensemble_mae": ens_mae,
        "backtest_n": len(ens_err),
        "models": [{"key": k, "label": MODEL_LABELS[k], "info": MODEL_INFO[k], "vdot": preds.get(k),
                    "time5k": time_for(preds[k], 5000) if k in preds else None,
                    "weight": (weights.get(k, 0) / sum(weights.values())) if weights and k in preds else 0,
                    **({"backtest": stats_by[k]} if k in stats_by else {})} for k in MODEL_LABELS],
        "distances": dists,
        "riegel_from": last_race,
        "riegel": riegel,
        "factors": factors,
        "features_now": feats_now,
        "feature_keys": keys,
        "regression_n": fit["n"] if fit else 0,
        "efforts": eff,
        "backtest": [{"date": b["date"], "actual": b["actual"], "ensemble": b.get("ensemble"), "id": b["id"]} for b in bt],
        "history": history,
        "improvement_rate": {"typical": rate_typ, "best": rate_best, "n": len(rates)},
        "paces": training_paces(current),
        "critical_speed": cs_now,
        "volume": {"km_week": km_wk, "mean_pace": mean_pace},
        "hill": {"s_per_m": HILL_S_PER_M, "ref_pace": HILL_REF_PACE, "noise": ds.settings.get("elev_noise")},
        "taper_gain": TAPER_GAIN,
    }


def goal_gap(summary: dict, target_s: float, dist_m: float = 5000.0) -> dict[str, Any]:
    cur_v = summary["vdot"]
    goal_v = vdot(dist_m, target_s)
    cur_t = time_for(cur_v, dist_m)
    rate = summary["improvement_rate"]
    gap = goal_v - cur_v
    weeks_typ = gap / rate["typical"] if rate.get("typical") and gap > 0 else None
    weeks_fast = gap / rate["best"] if rate.get("best") and gap > 0 else None
    # probability the goal is already within reach on a flat course today (normal approx.)
    sd = summary["ensemble_mae"] * 1.25
    z = (cur_v - goal_v) / sd if sd else 0
    p_now = 0.5 * (1 + math.erf(z / math.sqrt(2)))
    return {
        "target": target_s, "goal_vdot": goal_v, "gap_vdot": gap, "gap_s": cur_t - target_s,
        "gap_pct": (cur_t - target_s) / target_s, "goal_pace": target_s / (dist_m / 1000),
        "weeks_typical": weeks_typ, "weeks_fast": weeks_fast, "p_now": p_now,
        "with_taper": cur_t * (1 - TAPER_GAIN),
    }
