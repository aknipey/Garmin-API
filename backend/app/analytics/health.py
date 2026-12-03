"""Health markers: where your Garmin numbers sit against published cohort studies.

Every figure here comes from a peer-reviewed paper (cited inline and returned to the UI). These are
population associations, observational, mostly from non-athlete cohorts. They describe the risk of
people *like* you in those cohorts, not a personal prediction, and the hazard ratios overlap (fit
people walk more and have lower resting HR), so they must never be multiplied together.
"""
from __future__ import annotations

import math
from datetime import date, datetime, timedelta
from typing import Any

from .pipeline import Dataset
from .stats import mean, median

# ---------------------------------------------------------------- sources
SOURCES: dict[str, dict[str, str]] = {
    "loe2013": {
        "cite": "Loe et al. 2013, PLoS ONE 8:e64319",
        "title": "Aerobic capacity reference data in 3816 healthy men and women 20–90 years (HUNT3)",
        "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC3654926/",
    },
    "nes2014": {
        "cite": "Nes et al. 2014, Med Sci Sports Exerc 46:1159",
        "title": "A simple nonexercise model of cardiorespiratory fitness predicts long-term mortality (HUNT, 24-yr follow-up)",
        "url": "https://pubmed.ncbi.nlm.nih.gov/24576863/",
    },
    "kodama2009": {
        "cite": "Kodama et al. 2009, JAMA 301:2024",
        "title": "Cardiorespiratory fitness as a quantitative predictor of all-cause mortality: meta-analysis of 33 studies, 102,980 people",
        "url": "https://pubmed.ncbi.nlm.nih.gov/19454641/",
    },
    "mandsager2018": {
        "cite": "Mandsager et al. 2018, JAMA Netw Open 1:e183605",
        "title": "Association of cardiorespiratory fitness with long-term mortality among adults undergoing exercise treadmill testing (122,007 patients)",
        "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC6324439/",
    },
    "tari2019": {
        "cite": "Tari et al. 2019, Lancet Public Health 4:e565",
        "title": "Temporal changes in cardiorespiratory fitness and risk of dementia incidence and mortality (HUNT)",
        "url": "https://pubmed.ncbi.nlm.nih.gov/31677775/",
    },
    "garmin_vo2_2025": {
        "cite": "Eur J Appl Physiol 2025 (Forerunner 245 vs lab VO2max)",
        "title": "Watch underestimated VO2max by ~6–7 ml/kg/min in highly trained athletes; closer in less-trained",
        "url": "https://link.springer.com/article/10.1007/s00421-025-05923-x",
    },
    "zhang2016": {
        "cite": "Zhang et al. 2016, CMAJ 188:E53",
        "title": "Resting heart rate and all-cause and cardiovascular mortality in the general population: meta-analysis",
        "url": "https://pubmed.ncbi.nlm.nih.gov/26598376/",
    },
    "paluch2022": {
        "cite": "Paluch et al. 2022, Lancet Public Health 7:e219",
        "title": "Daily steps and all-cause mortality: a meta-analysis of 15 international cohorts (47,471 adults)",
        "url": "https://pubmed.ncbi.nlm.nih.gov/35247352/",
    },
    "wen2011": {
        "cite": "Wen et al. 2011, Lancet 378:1244",
        "title": "Minimum amount of physical activity for reduced mortality and extended life expectancy (416,175 adults)",
        "url": "https://pubmed.ncbi.nlm.nih.gov/21846575/",
    },
    "who2020": {
        "cite": "WHO 2020 guidelines on physical activity and sedentary behaviour",
        "title": "Adults: 150–300 min moderate or 75–150 min vigorous aerobic activity a week",
        "url": "https://www.who.int/publications/i/item/9789240015128",
    },
    "ekelund2020": {
        "cite": "Ekelund et al. 2020, Br J Sports Med 54:1499",
        "title": "Joint associations of accelerometer-measured physical activity and sedentary time with mortality (9 cohorts)",
        "url": "https://bjsm.bmj.com/content/54/24/1499",
    },
    "cappuccio2010": {
        "cite": "Cappuccio et al. 2010, Sleep 33:585",
        "title": "Sleep duration and all-cause mortality: meta-analysis of 16 studies, 1.38 million people",
        "url": "https://pubmed.ncbi.nlm.nih.gov/20469800/",
    },
    "milewski2014": {
        "cite": "Milewski et al. 2014, J Pediatr Orthop 34:129",
        "title": "Chronic lack of sleep is associated with increased sports injuries in adolescent athletes",
        "url": "https://pubmed.ncbi.nlm.nih.gov/25028798/",
    },
    "windred2024": {
        "cite": "Windred et al. 2024, Sleep 47:zsad253",
        "title": "Sleep regularity is a stronger predictor of mortality risk than sleep duration (UK Biobank, 60,977 people)",
        "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC10782501/",
    },
    "phillips2017": {
        "cite": "Phillips et al. 2017, Sci Rep 7:3216",
        "title": "Irregular sleep/wake patterns are associated with poorer academic performance (defines the Sleep Regularity Index)",
        "url": "https://www.nature.com/articles/s41598-017-03171-4",
    },
    "mishra2020": {
        "cite": "Mishra et al. 2020, Nat Biomed Eng 4:1208",
        "title": "Pre-symptomatic detection of COVID-19 from smartwatch data (63% flagged before symptoms via resting-HR elevation)",
        "url": "https://www.nature.com/articles/s41551-020-00640-6",
    },
    "quer2021": {
        "cite": "Quer et al. 2021, Nat Med 27:73",
        "title": "Wearable sensor data and self-reported symptoms for COVID-19 detection (resting HR, sleep, activity)",
        "url": "https://www.nature.com/articles/s41591-020-1123-x",
    },
}

# Loe 2013, Table 2: VO2max (ml/kg/min) mean ± SD by age group, HUNT3 healthy adults.
# Anchored at each group's midpoint; "+70" anchored at 75.
_VO2_NORMS = {
    "male": [(25, 54.4, 8.4), (35, 49.1, 7.5), (45, 47.2, 7.7), (55, 42.6, 7.4), (65, 39.2, 6.7), (75, 35.3, 6.5)],
    "female": [(25, 43.0, 7.7), (35, 40.0, 6.8), (45, 38.4, 6.9), (55, 34.4, 5.7), (65, 31.1, 5.1), (75, 28.3, 5.2)],
}
MET = 3.5  # ml/kg/min


def _norm_at(sex: str, age: float) -> tuple[float, float]:
    pts = _VO2_NORMS.get(sex, _VO2_NORMS["male"])
    if age <= pts[0][0]:
        return pts[0][1], pts[0][2]
    for (a0, m0, s0), (a1, m1, s1) in zip(pts, pts[1:]):
        if age <= a1:
            t = (age - a0) / (a1 - a0)
            return m0 + t * (m1 - m0), s0 + t * (s1 - s0)
    return pts[-1][1], pts[-1][2]


def _fitness_age(sex: str, vo2: float) -> tuple[float, str]:
    """Age at which the HUNT3 population mean equals your VO2max. Bounded to the data (20s–70s)."""
    pts = _VO2_NORMS.get(sex, _VO2_NORMS["male"])
    if vo2 >= pts[0][1]:
        return 25.0, "below"   # fitter than the average 20–29-year-old: the norms can't say how much younger
    if vo2 <= pts[-1][1]:
        return 75.0, "above"
    for (a0, m0, _), (a1, m1, _) in zip(pts, pts[1:]):
        if m1 <= vo2 <= m0:
            return a0 + (m0 - vo2) / (m0 - m1) * (a1 - a0), "within"
    return 75.0, "above"


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def _phi(z: float) -> float:
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def _src(*keys: str) -> list[dict[str, str]]:
    return [{"key": k, **SOURCES[k]} for k in keys]


def _vals(ds: Dataset, key: str, end: date, days: int, ok=lambda v: v is not None) -> list[float]:
    out = []
    for k in range(days):
        v = ds.daily.get((end - timedelta(days=k)).isoformat(), {}).get(key)
        if ok(v):
            out.append(v)
    return out


def _monthly(ds: Dataset, key: str, ok=lambda v: v is not None, agg=median, min_n: int = 5) -> list[dict[str, Any]]:
    by: dict[str, list[float]] = {}
    for d, row in ds.daily.items():
        v = row.get(key)
        if ok(v):
            by.setdefault(d[:7], []).append(v)
    return [{"month": m, "value": round(agg(v), 2)} for m, v in sorted(by.items()) if len(v) >= min_n]


# ---------------------------------------------------------------- markers
def _latest_vo2(ds: Dataset) -> tuple[float | None, str | None]:
    for d in sorted(ds.daily, reverse=True):
        v = ds.daily[d].get("vo2max")
        if v:
            return float(v), d
    for a in reversed(ds.runs):
        if a.get("vo2max"):
            return float(a["vo2max"]), a["date"]
    return None, None


def fitness_marker(ds: Dataset, age: float | None, sex: str) -> dict[str, Any]:
    vo2, when = _latest_vo2(ds)
    series = _monthly(ds, "vo2max", ok=lambda v: bool(v), agg=max, min_n=1)
    out: dict[str, Any] = {
        "key": "fitness", "title": "Cardiorespiratory fitness", "metric": "Garmin VO2max",
        "value": vo2, "unit": "ml/kg/min", "as_of": when, "series": series,
        "sources": _src("loe2013", "kodama2009", "mandsager2018", "nes2014", "tari2019", "garmin_vo2_2025"),
        "evidence": "strong",
        "caveat": ("Garmin estimates VO2max from pace and heart rate, not gas analysis. A 2025 lab study found "
                   "a Forerunner 245 read ~6–7 ml/kg/min low in highly trained athletes, so if anything your "
                   "true value may be higher. Track the trend, not the exact number."),
    }
    if vo2 is None:
        out["status"] = "unknown"
        out["headline"] = "No VO2max reading yet. Garmin needs a few outdoor runs with heart rate."
        return out
    out["findings"] = [
        "Each 1-MET (3.5 ml/kg/min) higher fitness was linked to 13% lower all-cause mortality and 15% lower "
        "cardiovascular events across 33 cohorts (Kodama 2009), with ~7.9 METs (27.7 ml/kg/min) the minimum for "
        "meaningful protection.",
        "In 122,007 treadmill-tested adults, the fittest 2.3% (\"elite\") had one-fifth the mortality of the "
        "least fit 25% (HR 0.20), and no upper limit of benefit was found (Mandsager 2018).",
        "Staying fit or getting fitter between two HUNT surveys ~11 years apart was linked to lower dementia "
        "risk: HR 0.84 per MET gained (Tari 2019).",
    ]
    out["norms"] = [{"age": a, "mean": m, "sd": s} for a, m, s in _VO2_NORMS.get(sex, _VO2_NORMS["male"])]
    # change over the available history (first year vs last 6 months) -> Tari per-MET association
    if len(series) >= 12:
        first = median([p["value"] for p in series[:6]])
        last = median([p["value"] for p in series[-6:]])
        if first and last:
            d_met = (last - first) / MET
            out["change"] = {
                "from_month": series[0]["month"], "first": round(first, 1), "last": round(last, 1),
                "delta": round(last - first, 1), "delta_met": round(d_met, 2),
            }
    if age is None:
        out["status"] = "info"
        out["needs_age"] = True
        out["headline"] = f"{vo2 / MET:.1f} METs · add your birth year for age norms"
        return out
    mu, sd = _norm_at(sex, age)
    pct = _phi((vo2 - mu) / sd) * 100
    fa, bound = _fitness_age(sex, vo2)
    cat = ("Elite" if pct >= 97.7 else "High" if pct >= 75 else "Above average" if pct >= 50
           else "Below average" if pct >= 25 else "Low")
    # Kodama: 13% lower mortality per MET; vs the average person your age and sex.
    # Capped at ±4 METs: beyond that we'd be extrapolating past most cohorts' range.
    d_met = max(-4.0, min(4.0, (vo2 - mu) / MET))
    rr = 0.87 ** d_met
    out.update({
        "status": "good" if pct >= 50 else "ok" if pct >= 25 else "warn",
        "age_mean": round(mu, 1), "age_sd": round(sd, 1), "percentile": round(pct),
        "category": cat, "fitness_age": round(fa), "fitness_age_bound": bound,
        "rr_vs_avg": round(rr, 2), "met_vs_avg": round((vo2 - mu) / MET, 1),
        "headline": f"{cat} for your age · {_ordinal(round(pct))} percentile",
        "fitness_age_label": ("under 25" if bound == "below" else "over 75" if bound == "above" else str(round(fa))),
    })
    return out


def rhr_marker(ds: Dataset, end: date) -> dict[str, Any]:
    vals = _vals(ds, "resting_hr", end, 90, ok=lambda v: bool(v) and v > 25)
    series = _monthly(ds, "resting_hr", ok=lambda v: bool(v) and v > 25)
    out: dict[str, Any] = {
        "key": "rhr", "title": "Resting heart rate", "metric": "90-day median", "unit": "bpm",
        "series": series, "evidence": "moderate",
        "sources": _src("zhang2016"),
        "findings": [
            "In a meta-analysis of 46 cohorts (1.25 million people for all-cause mortality), every 10 bpm higher resting heart rate was linked to 9% higher "
            "all-cause and 8% higher cardiovascular mortality (Zhang 2016).",
        ],
        "caveat": ("These cohorts are mostly untrained adults, where a high resting HR flags poor fitness or "
                   "disease. In an endurance athlete a low value mainly reflects training. More useful for you "
                   "is the trend: a sustained rise of 5+ bpm is worth noticing."),
    }
    if len(vals) < 10:
        out.update(status="unknown", value=None, headline="Not enough resting-HR days in the last 90.")
        return out
    v = median(vals)
    rr = 1.09 ** ((v - 70) / 10)
    out.update({
        "value": round(v), "rr_vs_ref": round(rr, 2), "ref": 70,
        "status": "good" if v < 60 else "ok" if v < 75 else "warn",
        "headline": f"{abs(1 - rr) * 100:.0f}% {'lower' if rr < 1 else 'higher'} risk than a typical 70 bpm adult",
    })
    if len(series) >= 13:
        yr = next((p["value"] for p in reversed(series[:-12])), None)
        if yr:
            out["year_change"] = round(series[-1]["value"] - yr, 1)
    return out


# Paluch 2022: quartile medians of steps/day and adjusted HR vs Q1.
_PALUCH = [(3553, 1.00), (5801, 0.60), (7842, 0.55), (10901, 0.47)]


def steps_marker(ds: Dataset, end: date, age: float | None) -> dict[str, Any]:
    vals = _vals(ds, "steps", end, 90, ok=lambda v: bool(v) and v >= 1000)  # <1000: watch probably not worn
    plateau = (6000, 8000) if (age or 0) >= 60 else (8000, 10000)
    out: dict[str, Any] = {
        "key": "steps", "title": "Daily steps", "metric": "90-day average", "unit": "steps/day",
        "series": _monthly(ds, "steps", ok=lambda v: bool(v) and v >= 1000, agg=mean),
        "evidence": "strong", "sources": _src("paluch2022"),
        "plateau": list(plateau),
        "quartiles": [{"median": m, "hr": h} for m, h in _PALUCH],
        "findings": [
            "In 47,471 adults followed for a median 7 years, the most active quarter (median 10,901 steps) had "
            "53% lower mortality than the least active (3,553); the 2nd and 3rd quarters had 40% and 45% lower "
            "(Paluch 2022).",
            f"Benefit levelled off at {plateau[0]:,}–{plateau[1]:,} steps a day for adults "
            f"{'60 and over' if (age or 0) >= 60 else 'under 60'}. Stepping faster added no independent benefit.",
        ],
        "caveat": "Running steps count, so your average is higher on run days. The cohorts were mostly 40+.",
    }
    if len(vals) < 20:
        out.update(status="unknown", value=None, headline="Not enough step data in the last 90 days.")
        return out
    v = mean(vals)
    # assign the quartile whose median is nearest (boundaries at midpoints between medians)
    q = min(range(4), key=lambda i: abs(math.log(v / _PALUCH[i][0])))
    share = sum(1 for x in vals if x >= plateau[0]) / len(vals)
    out.update({
        "value": round(v), "quartile": q + 1, "hr_vs_q1": _PALUCH[q][1], "days_at_plateau": round(share, 2),
        "status": "good" if v >= plateau[0] else "ok" if v >= 5800 else "warn",
        "headline": f"Quartile {q + 1} of 4 · {round(share * 100)}% of days reach {plateau[0]:,}",
    })
    return out


def _wen_reduction(min_per_day: float) -> float:
    """Wen 2011: ~15 min/day (92 min/week) -> 14% lower all-cause mortality vs inactive; each further
    15 min/day -> a further 4%, observed up to ~100 min/day."""
    if min_per_day < 15:
        return 14 * min_per_day / 15  # below the lowest group: interpolate towards 0, flagged in the UI
    return 14 + 4 * (min(min_per_day, 100) - 15) / 15


def activity_marker(ds: Dataset, end: date) -> dict[str, Any]:
    days = 28
    mod, vig, n = 0.0, 0.0, 0
    for k in range(days):
        row = ds.daily.get((end - timedelta(days=k)).isoformat(), {})
        if row.get("im_moderate") is not None or row.get("im_vigorous") is not None:
            mod += row.get("im_moderate") or 0
            vig += row.get("im_vigorous") or 0
            n += 1
    weekly = []
    by: dict[str, list[float]] = {}
    for d, row in ds.daily.items():
        if row.get("im_moderate") is None and row.get("im_vigorous") is None:
            continue
        dt = date.fromisoformat(d)
        wk = (dt - timedelta(days=dt.weekday())).isoformat()
        by.setdefault(wk, []).append((row.get("im_moderate") or 0) + 2 * (row.get("im_vigorous") or 0))
    weekly = [{"week": w, "value": sum(v)} for w, v in sorted(by.items())][-52:]
    out: dict[str, Any] = {
        "key": "activity", "title": "Intensity minutes", "metric": "last 4 weeks",
        "unit": "min/week", "evidence": "strong", "series": weekly,
        "sources": _src("who2020", "wen2011", "ekelund2020"),
        "findings": [
            "WHO recommends 150–300 min of moderate or 75–150 min of vigorous activity a week (vigorous counts double, "
            "the same rule Garmin uses).",
            "In 416,175 adults, just 15 min a day (92 min a week) was linked to 14% lower mortality and ~3 years "
            "longer life expectancy than being inactive; each further 15 min a day cut risk by another 4% (Wen 2011).",
            "30–40 min a day of moderate-to-vigorous activity largely offset the extra mortality of long sitting "
            "time in accelerometer cohorts (Ekelund 2020).",
        ],
        "caveat": ("Garmin only counts bouts of 10+ minutes at moderate intensity or above, and the cohorts "
                   "used self-report (Wen) or hip accelerometers (Ekelund), so the scales are not identical."),
    }
    if n < 14:
        out.update(status="unknown", value=None, headline="Not enough intensity-minute data in the last 4 weeks.")
        return out
    wk_mod, wk_vig = mod / n * 7, vig / n * 7
    equiv = wk_mod + 2 * wk_vig
    per_day = (wk_mod + wk_vig) / 7
    red = _wen_reduction(per_day)
    out.update({
        "value": round(equiv), "moderate": round(wk_mod), "vigorous": round(wk_vig),
        "per_day": round(per_day), "wen_reduction": round(red), "wen_capped": per_day > 100,
        "status": "good" if equiv >= 150 else "ok" if equiv >= 92 else "warn",
        "headline": f"{'Above' if equiv >= 300 else 'Within' if equiv >= 150 else 'Below'} the WHO 150–300 range",
    })
    return out


def _parse(iso: str | None) -> datetime | None:
    if not iso:
        return None
    try:
        return datetime.fromisoformat(iso)
    except ValueError:
        return None


def sleep_marker(ds: Dataset, end: date) -> dict[str, Any]:
    vals = [v / 3600 for v in _vals(ds, "sleep_s", end, 90, ok=lambda v: bool(v) and v > 3 * 3600)]
    out: dict[str, Any] = {
        "key": "sleep", "title": "Sleep duration", "metric": "90-night median", "unit": "h",
        "series": _monthly(ds, "sleep_s", ok=lambda v: bool(v) and v > 3 * 3600),
        "evidence": "moderate", "sources": _src("cappuccio2010", "milewski2014"),
        "findings": [
            "Pooling 1.38 million people, short sleepers had 12% higher mortality and long sleepers 30% higher than "
            "people sleeping about 7–8 h (Cappuccio 2010). Long sleep is partly a marker of existing illness.",
            "Adolescent athletes sleeping under 8 h were about 1.7× as likely to be injured (Milewski 2014): a small "
            "study in teenagers, but one of few linking sleep to sports injury.",
        ],
        "caveat": "Self-reported sleep in the cohorts, wrist-estimated here. Garmin reports time asleep, not time in bed.",
    }
    for p in out["series"]:
        p["value"] = round(p["value"] / 3600, 2)
    if len(vals) < 20:
        out.update(status="unknown", value=None, headline="Not enough sleep data in the last 90 nights.")
        return out
    v = median(vals)
    short = sum(1 for x in vals if x < 7) / len(vals)
    eight = sum(1 for x in vals if x >= 8) / len(vals)
    out.update({
        "value": round(v, 1), "share_short": round(short, 2), "share_8h": round(eight, 2),
        "status": "good" if 7 <= v <= 9 else "ok" if 6.5 <= v < 7 or 9 < v <= 9.5 else "warn",
        "headline": f"{round(short * 100)}% of nights under 7 h · {round(eight * 100)}% at 8 h+",
    })
    return out


# Windred 2024, Table 1/2: SRI quintile upper bounds and all-cause mortality HR vs the least
# regular quintile (minimal model: age, sex, ethnicity / full model: + activity, SES, smoking, ...).
_SRI_Q = [(71.65, 1.00, 1.00), (78.56, 0.72, 0.80), (83.16, 0.62, 0.75), (87.31, 0.54, 0.72), (100.0, 0.52, 0.70)]


def _day_states(ds: Dataset, d: date) -> list[int] | None:
    """Minute-by-minute asleep(1)/awake(0) for calendar day d, from the main-sleep windows of the
    night ending on d and the night ending on d+1. None if either night is missing."""
    wins = []
    for k in (d, d + timedelta(days=1)):
        row = ds.daily.get(k.isoformat(), {})
        s, e = _parse(row.get("sleep_start")), _parse(row.get("sleep_end"))
        if not s or not e or e <= s:
            return None
        wins.append((s, e))
    day0 = datetime(d.year, d.month, d.day)
    st = [0] * 1440
    for s, e in wins:
        a = max(0, int((s - day0).total_seconds() // 60))
        b = min(1440, int((e - day0).total_seconds() // 60))
        for i in range(a, b):
            st[i] = 1
    return st


def sri_series(ds: Dataset) -> list[tuple[date, float]]:
    """Per consecutive-day pair, the share of minutes in the same state 24 h apart."""
    if not ds.daily:
        return []
    days = sorted(date.fromisoformat(d) for d in ds.daily)
    out = []
    prev_d, prev = None, None
    for d in (days[0] + timedelta(days=i) for i in range((days[-1] - days[0]).days)):
        cur = _day_states(ds, d)
        if cur is not None and prev is not None and prev_d == d - timedelta(days=1):
            out.append((d, sum(1 for a, b in zip(prev, cur) if a == b) / 1440))
        prev_d, prev = d, cur
    return out


def _sri(concord: list[float]) -> float:
    # Phillips 2017: SRI = -100 + 200 × P(same state 24 h apart); 100 = perfectly regular, 0 = random
    return -100 + 200 * (sum(concord) / len(concord))


def regularity_marker(ds: Dataset, end: date) -> dict[str, Any]:
    pairs = sri_series(ds)
    out: dict[str, Any] = {
        "key": "regularity", "title": "Sleep regularity", "metric": "Sleep Regularity Index, last 28 days",
        "unit": "SRI", "evidence": "moderate", "sources": _src("windred2024", "phillips2017"),
        "quintiles": [{"upper": u, "hr_min": a, "hr_full": b} for u, a, b in _SRI_Q],
        "findings": [
            "In 60,977 UK Biobank participants, people in the most regular 80% of sleepers had 20–48% lower all-cause "
            "mortality than the least regular fifth, and regularity predicted mortality better than sleep duration "
            "did (Windred 2024). Cohort median SRI: 81.",
        ],
        "caveat": ("The SRI here uses Garmin's main sleep window each night, so it misses naps and night wakings that "
                   "Windred's accelerometer method counts. That probably reads a few points more regular than the "
                   "cohort scale. Compare yourself over time first."),
    }
    cut = end - timedelta(days=28)
    recent = [c for d, c in pairs if d > cut]
    # monthly SRI for the trend
    by: dict[str, list[float]] = {}
    for d, c in pairs:
        by.setdefault(d.isoformat()[:7], []).append(c)
    out["series"] = [{"month": m, "value": round(_sri(v), 1)} for m, v in sorted(by.items()) if len(v) >= 10]
    if len(recent) < 10:
        out.update(status="unknown", value=None, headline="Needs 10+ pairs of consecutive tracked nights in the last 4 weeks.")
        return out
    v = _sri(recent)
    q = next(i for i, (u, _, _) in enumerate(_SRI_Q) if v <= u)
    out.update({
        "value": round(v, 1), "quintile": q + 1, "hr_min": _SRI_Q[q][1], "hr_full": _SRI_Q[q][2], "pairs": len(recent),
        "status": "good" if q >= 2 else "ok" if q == 1 else "warn",
        "headline": (f"Quintile {q + 1} of 5" + (" · least regular group" if q == 0 else
                     f" · {round((1 - _SRI_Q[q][2]) * 100)}–{round((1 - _SRI_Q[q][1]) * 100)}% lower mortality than least regular")),
    })
    return out


def illness_check(ds: Dataset, end: date) -> dict[str, Any] | None:
    """The illness test for one day: the latest 3 resting-HR readings (within 5 days) against your
    personal baseline and spread from the 4 weeks before them."""
    from .recovery import rhr_reference, slept

    recent = []
    for k in range(5):
        d = end - timedelta(days=k)
        row = ds.daily.get(d.isoformat(), {})
        if row.get("resting_hr"):
            recent.append((d, row["resting_hr"], slept(row)))
    recent = recent[:3]
    if not recent or recent[0][0] != end:
        return None
    ref = rhr_reference(ds, recent[-1][0], 28)
    if ref is None:
        return None
    b, spread = ref
    dev = mean([v for _, v, _ in recent]) - b
    thr = 2 * spread / math.sqrt(len(recent))   # ~97.5th percentile of a normal 3-day average
    thr_ok = spread / math.sqrt(len(recent))
    spike = recent[0][1] - b >= 3 * spread       # one very high day also counts
    return {
        "recent": recent, "base": b, "spread": spread, "dev": dev, "thr": thr, "thr_ok": thr_ok,
        "status": "warn" if dev >= thr or spike else "ok" if dev >= thr_ok else "good",
        "untracked": sum(1 for _, _, sl in recent if not sl),
    }


HARD_TYPES = ("race", "intervals", "tempo", "hills")


def illness_history(ds: Dataset, end: date, days: int = 730) -> dict[str, Any]:
    """Run the illness check on every past day and keep the sustained episodes.

    Resting HR also jumps for a day or two after a late night, alcohol or a race, with high stress
    and a drained Body Battery just like illness. What separates illness is duration, so an
    episode needs 3+ individually elevated days (each 1.5+ spreads above baseline), at least 2 of
    them on tracked nights. Shorter blips are counted separately, not called illness.

    Likely:   that, plus Body Battery or stress abnormal on 2+ of those days
    Possible: elevated long enough, but only one tracked night or little corroboration"""
    from .recovery import slept

    start = end - timedelta(days=days - 1)
    hard_days = {a["date"] for a in ds.activities if a.get("run_type") in HARD_TYPES}

    def typical(key: str, before: date) -> float | None:
        vals = [ds.daily.get((before - timedelta(days=k)).isoformat(), {}).get(key) for k in range(1, 29)]
        vals = [v for v in vals if v is not None]
        return median(vals) if len(vals) >= 10 else None

    series, flagged = [], []
    d = start
    while d <= end:
        chk = illness_check(ds, d)
        row = ds.daily.get(d.isoformat(), {})
        if chk:
            series.append({"date": d.isoformat(), "rhr": row.get("resting_hr"), "base": round(chk["base"], 1),
                           "alert": round(chk["base"] + chk["thr"], 1), "slept": slept(row)})
            if chk["status"] == "warn":
                flagged.append((d, chk))
        d += timedelta(days=1)

    groups: list[list[tuple[date, dict]]] = []
    for d, chk in flagged:
        if groups and (d - groups[-1][-1][0]).days <= 3:
            groups[-1].append((d, chk))
        else:
            groups.append([(d, chk)])

    episodes, blips = [], 0
    for g in groups:
        base, spread = g[0][1]["base"], g[0][1]["spread"]
        span = [g[0][0] - timedelta(days=2) + timedelta(days=i) for i in range((g[-1][0] - g[0][0]).days + 3)]
        bb_t, st_t = typical("bb_max", span[0]), typical("avg_stress", span[0])
        elevated, abnormal = [], 0
        for x in span:
            r = ds.daily.get(x.isoformat(), {})
            if r.get("resting_hr") and r["resting_hr"] - base >= 1.5 * spread:
                elevated.append((x, r))
                if (bb_t is not None and r.get("bb_max") is not None and bb_t - r["bb_max"] >= 25) or \
                   (st_t is not None and r.get("avg_stress") is not None and r["avg_stress"] - st_t >= 15):
                    abnormal += 1
        tracked = sum(1 for _, r in elevated if slept(r))
        if len(elevated) < 3 or tracked < 2:
            blips += 1
            continue
        first, last = elevated[0][0], elevated[-1][0]
        peak = max(r["resting_hr"] for _, r in elevated)
        episodes.append({
            "start": first.isoformat(), "end": last.isoformat(), "days": (last - first).days + 1,
            "elevated_days": len(elevated), "tracked_days": tracked, "abnormal_days": abnormal,
            "peak_rhr": peak, "peak_dev": round(peak - base, 1), "base": round(base, 1),
            "confidence": "likely" if abnormal >= 2 and tracked >= 2 else "possible",
            "after_hard": any((first - timedelta(days=k)).isoformat() in hard_days for k in range(0, 3)),
        })
    episodes.reverse()
    return {"series": series, "episodes": episodes, "days": days, "blips": blips,
            "counts": {c: sum(1 for e in episodes if e["confidence"] == c) for c in ("likely", "possible")}}


def illness_marker(ds: Dataset, end: date) -> dict[str, Any]:
    """Resting HR vs your own baseline: the signal smartwatch illness-detection studies used.

    The alert threshold is personal. Baseline and day-to-day spread come from your tracked nights
    in the 4 weeks before the window (robust median/MAD), and the 3-day average is tested against
    that spread. Averaging 3 days shrinks the noise by about √3, so a smaller rise counts for
    someone whose resting HR is steady."""
    from .recovery import rhr_reference, slept

    last = []
    for k in range(5):
        d = end - timedelta(days=k)
        row = ds.daily.get(d.isoformat(), {})
        if row.get("resting_hr"):
            last.append((d, row["resting_hr"], slept(row)))
    out: dict[str, Any] = {
        "key": "illness", "title": "Illness early warning", "metric": "Resting HR vs your personal baseline",
        "unit": "bpm", "evidence": "emerging", "sources": _src("mishra2020", "quer2021"),
        "findings": [
            "A sustained jump in resting HR above a person's own baseline flagged 63% of COVID-19 cases before "
            "symptoms appeared, often days ahead (Mishra 2020). The threshold there was personal, set from each "
            "wearer's own variability, not a fixed number of beats.",
            "Adding resting HR, sleep and activity changes to symptoms improved detection over symptoms alone "
            "(Quer 2021, 30,529 participants).",
        ],
        "caveat": ("Alcohol, heat, poor sleep and hard training raise resting HR too, and these signals don't tell "
                   "one infection from another. On nights the watch doesn't track sleep, Garmin estimates resting "
                   "HR from daytime readings, which runs a few bpm high, so those days are marked."),
    }
    first = date.fromisoformat(min(ds.daily)) if ds.daily else end
    out["history"] = illness_history(ds, end, (end - first).days + 1)
    chk = illness_check(ds, end)
    if chk is None:
        out.update(status="unknown", value=None, headline="Needs 2+ weeks of resting HR.")
        return out
    recent, b, spread, dev = chk["recent"], chk["base"], chk["spread"], chk["dev"]
    thr_warn, thr_ok, status, untracked = chk["thr"], chk["thr_ok"], chk["status"], chk["untracked"]
    out.update({
        "value": round(dev, 1), "baseline": round(b, 1), "sd": round(spread, 1),
        "threshold": round(thr_warn, 1), "threshold_ok": round(thr_ok, 1), "days": len(recent),
        "status": status,
        "recent": [{"date": d.isoformat(), "rhr": v, "slept": sl} for d, v, sl in reversed(last)],
        "headline": (f"{dev:+.1f} bpm over {len(recent)} days · alert at +{thr_warn:.1f}"
                     + (f" · {untracked} untracked" if untracked else "")),
    })
    return out


NOT_USED = [
    {"metric": "Stress score & Body Battery",
     "why": ("Proprietary Firstbeat scores from heart-rate variability. Garmin cites a 2014 company white paper; we "
             "found no peer-reviewed study linking them to health outcomes, so they're used only as recovery "
             "signals, not health predictors.")},
    {"metric": "HRV status, training readiness, pulse ox",
     "why": "Not recorded by the Forerunner 45."},
    {"metric": "Personal Activity Intelligence (PAI)",
     "why": ("HUNT studies tie a weekly PAI of 100+ to lower cardiovascular and all-cause mortality, but the scoring "
             "algorithm isn't published, so it can't be reproduced faithfully from your heart-rate data.")},
]


def health_summary(ds: Dataset) -> dict[str, Any]:
    rng = ds.date_range()
    if not rng:
        return {"empty": True}
    end = rng[1]
    s = ds.settings
    sex = s.get("sex") or "male"
    by = s.get("birth_year")
    age = (end.year - int(by)) if by else None
    markers = [
        fitness_marker(ds, age, sex),
        activity_marker(ds, end),
        steps_marker(ds, end, age),
        rhr_marker(ds, end),
        sleep_marker(ds, end),
        regularity_marker(ds, end),
        illness_marker(ds, end),
    ]
    return {"as_of": end.isoformat(), "age": age, "sex": sex, "markers": markers, "not_used": NOT_USED}
