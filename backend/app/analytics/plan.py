"""Training-plan generator for a 5 km goal alongside team sport.

Structure and rationale (see EVIDENCE for sources):
- Two quality run sessions a week, with team sport counted as a third high-intensity day.
  Hard days are separated by easy days or rest where the fixed team days allow.
- VO2max intervals (4x4 min at 90-95% HRmax, 1000 m reps) are the core: they improve VO2max in
  runners (Helgerud 2007) *and* in footballers, where they also raised match distance covered
  (Helgerud 2001).
- Threshold work (Daniels T pace / cruise intervals) builds the speed you can hold for ~20 min.
- Race-specific reps at goal pace in the last third (specificity principle).
- Volume rises at most ~10% a week with an easier week every 4th, to avoid load spikes
  (Gabbett 2016).
- Final 1-2 weeks: taper, cutting volume ~40-60% while keeping intensity (Bosquet 2007).
- Paces come from your current VDOT, stepped up by at most 1 VDOT every 4 weeks (Daniels'
  guidance), and capped at goal pace.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from . import race
from .pipeline import Dataset
from .stats import mean

EASY_KM = {"base": (5.0, 7.0), "build": (5.0, 8.0), "sharpen": (6.0, 9.0), "taper": (4.0, 5.0), "deload": (4.0, 5.0)}
DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

DEFAULT_CONFIG: dict[str, Any] = {
    "start": None,             # ISO Monday; None -> next Monday
    "weeks": 16,
    "target_s": 1080,          # 18:00 5 km
    "runs_per_week": 4,
    "team_days": {"0": "Futsal", "6": "Football"},
    "peak_km": 35,
    "reference": ["2022-02-21", "2022-04-09"],
}

EVIDENCE = [
    {"key": "helgerud2007", "cite": "Helgerud et al. (2007) Med Sci Sports Exerc",
     "finding": "In moderately trained men, 4×4 min at 90–95% HRmax raised VO2max by roughly 5–7% in 8 weeks, more than long slow running or threshold running at the same total work."},
    {"key": "helgerud2001", "cite": "Helgerud et al. (2001) Med Sci Sports Exerc",
     "finding": "In soccer players, twice-weekly 4×4 min intervals raised VO2max about 11% and lifted distance covered in matches about 20%, with more sprints and involvements with the ball."},
    {"key": "daniels", "cite": "Daniels & Gilbert (1979); Daniels' Running Formula",
     "finding": "VDOT links race times to training paces. Raise training paces by at most about 1 VDOT every 3–6 weeks, or when a race shows you're fitter."},
    {"key": "bosquet2007", "cite": "Bosquet et al. (2007) Med Sci Sports Exerc, meta-analysis",
     "finding": "The best taper ran about 2 weeks, cut volume 41–60%, and kept intensity and frequency. It gave about a 2% performance gain."},
    {"key": "gabbett2016", "cite": "Gabbett (2016) Br J Sports Med",
     "finding": "Sharp spikes in workload relative to recent training are linked to more injuries. Build steadily and keep chronic load up."},
    {"key": "seiler", "cite": "Seiler (2010); Stöggl & Sperlich (2014)",
     "finding": "Well-trained endurance athletes do most sessions easy and about 2 hard. Mixing in high intensity works better than threshold-only training."},
    {"key": "vanderhorst2015", "cite": "van der Horst et al. (2015) Am J Sports Med",
     "finding": "A Nordic hamstring programme roughly halved hamstring injuries in amateur footballers."},
    {"key": "blagrove2018", "cite": "Blagrove et al. (2018) Sports Med, systematic review",
     "finding": "Strength and plyometric training 2–3× a week improves running economy and middle-distance performance."},
    {"key": "billat2001", "cite": "Billat (2001) Sports Med",
     "finding": "Intermittent 30-30 s running at vVO2max holds you near VO2max for longer than continuous running at the same speed."},
]

# --------------------------------------------------------------------------- session library
# rep: (count, metres or None, seconds or None, pace key, recovery text, recovery seconds)
Q1 = {  # midweek VO2max / speed (the intervals you like)
    "base": [
        {"title": "Hill reps", "reps": (8, None, 60, "interval", "jog back down", 90), "note": "Hard but controlled up a 4–6% hill. Builds power and economy with less pounding.", "ev": "blagrove2018"},
        {"title": "30-30s", "reps": (2 * 8, None, 30, "interval", "30 s float, 3 min between sets", 30), "note": "Two sets of 8 × 30 s fast / 30 s float. A gentle way back into VO2max work.", "ev": "billat2001"},
        {"title": "Short intervals", "reps": (10, None, 60, "interval", "1 min easy", 60), "note": "Smooth and fast. Stop if the last reps slow by more than 3–4 s/km.", "ev": "helgerud2007"},
    ],
    "build": [
        {"title": "4 × 4 min", "reps": (4, None, 240, "interval", "3 min jog", 180), "note": "Norwegian 4×4 at 90–95% max HR. The best-evidenced session for both 5k and football fitness.", "ev": "helgerud2001"},
        {"title": "5 × 1000 m", "reps": (5, 1000, None, "interval", "2:30 jog", 150), "note": "At I pace. Keep every rep within 3 s of the others.", "ev": "helgerud2007"},
        {"title": "6 × 800 m", "reps": (6, 800, None, "interval", "2 min jog", 120), "note": "At I pace, slightly quicker than 1000s.", "ev": "helgerud2007"},
        {"title": "5 × 3 min", "reps": (5, None, 180, "interval", "2 min jog", 120), "note": "At I pace, 92–95% max HR by the end of each rep.", "ev": "helgerud2007"},
    ],
    "sharpen": [
        {"title": "5 × 1 km @ goal", "reps": (5, 1000, None, "goal", "90 s jog", 90), "note": "Exactly goal 5k pace. This is what sub-18 feels like.", "ev": "daniels"},
        {"title": "10 × 400 m", "reps": (10, 400, None, "repetition", "200 m jog", 75), "note": "R pace: quick, relaxed, full form. Speed reserve above race pace.", "ev": "daniels"},
        {"title": "3 × 1600 m", "reps": (3, 1600, None, "goal", "2:30 jog", 150), "note": "At goal pace. Long reps for race-specific endurance.", "ev": "daniels"},
    ],
    "taper": [
        {"title": "Race sharpener", "reps": (3, 1000, None, "goal", "2 min jog", 120), "note": "3 × 1 km at goal pace, then 4 × 200 m quick. Volume down, intensity kept.", "ev": "bosquet2007"},
    ],
}

Q2 = {  # Saturday: threshold / parkrun
    "base": [
        {"title": "Parkrun tempo", "continuous": (5000, "threshold"), "note": "Run parkrun at T pace, comfortably hard. Not a race.", "ev": "daniels"},
        {"title": "Cruise intervals", "reps": (4, 1600, None, "threshold", "1 min jog", 60), "note": "4 × 1.6 km at T pace. If parkrun, do it on the course.", "ev": "daniels"},
    ],
    "build": [
        {"title": "3 × 10 min @ T", "reps": (3, None, 600, "threshold", "2 min jog", 120), "note": "Threshold blocks. Even effort, not even pace, on the hills.", "ev": "daniels"},
        {"title": "Parkrun progression", "continuous": (5000, "threshold"), "note": "First 2 km at T, the last 3 km at goal pace or as fast as feels controlled.", "ev": "daniels"},
        {"title": "20 min tempo", "reps": (1, None, 1200, "threshold", "", 0), "note": "Continuous at T pace.", "ev": "daniels"},
    ],
    "sharpen": [
        {"title": "Parkrun: race-pace 3k", "continuous": (5000, "goal"), "note": "Run 3 km at goal pace, then ease off for the last 2 km. Builds confidence at pace.", "ev": "daniels"},
        {"title": "Cruise @ T + strides", "reps": (5, 1000, None, "threshold", "1 min jog", 60), "note": "5 × 1 km at T, then 4 × 150 m fast strides.", "ev": "daniels"},
    ],
}

CHECK = {"title": "Parkrun time trial", "continuous": (5000, "race5k"), "note": "All-out 5k on the flattest course you can get to. Pacelab recalibrates your paces from it.", "ev": "daniels"}
RACE = {"title": "Race day — 5 km", "continuous": (5000, "goal"), "note": "Warm up 15 min with 4 strides. Go out at goal pace, not faster, and hold it through 3 km. Then race.", "ev": "bosquet2007"}


def _phase(w: int, n: int) -> str:
    taper = 2 if n >= 10 else 1
    if w >= n - taper:
        return "taper"
    usable = n - taper
    if w < round(usable * 0.3):
        return "base"
    if w < round(usable * 0.7):
        return "build"
    return "sharpen"


def _pace_for(key: str, paces: dict, goal_speed: float) -> float:
    if key == "goal":
        return goal_speed
    if key == "easy":
        return (paces["easy"][0] + paces["easy"][1]) / 2
    return paces[key]


def _quality(sess: dict, paces: dict, goal_speed: float, max_hr: float) -> dict[str, Any]:
    e_speed = (paces["easy"][0] + paces["easy"][1]) / 2
    wu = 2 * 600 * e_speed  # 10 min warm-up + 10 min cool-down
    targets = []
    if "continuous" in sess:
        dist, pk = sess["continuous"]
        sp = _pace_for(pk, paces, goal_speed)
        work = dist
        structure = f"{dist / 1000:.0f} km @ {pk}"
        work_s = dist / sp
        targets.append({"key": pk, "speed": sp})
        rec = 0.0
    else:
        n, m, secs, pk, rtxt, rsec = sess["reps"]
        sp = _pace_for(pk, paces, goal_speed)
        rep_m = m if m else secs * sp
        work = n * rep_m
        work_s = n * (m / sp if m else secs)
        rec = max(0, n - 1) * rsec * e_speed * 0.85
        structure = f"{n} × {(f'{m:.0f} m' if m else (f'{secs // 60} min' if secs >= 60 else f'{secs} s'))}" + (f", {rtxt}" if rtxt else "")
        targets.append({"key": pk, "speed": sp, "rep_m": m, "rep_s": secs, "rep_time": (m / sp) if m else None})
    hr = None
    if any(t["key"] in ("interval", "goal", "race5k", "repetition") for t in targets):
        hr = [round(0.90 * max_hr), round(0.95 * max_hr)]
    elif any(t["key"] == "threshold" for t in targets):
        hr = [round(0.85 * max_hr), round(0.90 * max_hr)]
    if sess["title"].startswith("Hill"):
        targets = []  # run hills by effort and HR, not pace
    return {"title": sess["title"], "structure": structure, "note": sess["note"], "evidence": sess.get("ev"),
            "km": round((wu + work + rec) / 1000, 1), "work_km": round(work / 1000, 1),
            "work_min": round(work_s / 60, 1), "targets": targets, "hr": hr}


def _ref_block(ds: Dataset, a: str, b: str, summary: dict | None) -> dict[str, Any]:
    runs = [x for x in ds.runs if a <= x["date"] <= b]
    weeks = max(1.0, ((date.fromisoformat(b) - date.fromisoformat(a)).days + 1) / 7)
    if not runs:
        return {"from": a, "to": b, "runs": 0}
    km = sum((x.get("distance_m") or 0) for x in runs) / 1000
    mins = sum((x.get("duration_s") or 0) for x in runs) / 60
    types: dict[str, int] = {}
    for x in runs:
        types[x.get("run_type") or "easy"] = types.get(x.get("run_type") or "easy", 0) + 1
    z = [0.0] * 5
    for x in runs:
        for i, v in enumerate(x.get("zones") or []):
            z[i] += v
    zt = sum(z) or 1
    dow = [0] * 7
    for x in runs:
        dow[date.fromisoformat(x["date"]).weekday()] += 1
    best = None
    if summary and not summary.get("empty"):
        inb = [e for e in summary["efforts"] if a <= e["date"] <= b and e["maximal"] and e["distance"] == 5000]
        if inb:
            best = min(inb, key=lambda e: e["flat_time"])
    return {
        "from": a, "to": b, "weeks": round(weeks, 1), "runs": len(runs),
        "runs_per_week": len(runs) / weeks, "km_per_week": km / weeks, "min_per_week": mins / weeks,
        "avg_run_km": km / len(runs), "avg_run_min": mins / len(runs), "types": types,
        "intensity": {"low": (z[0] + z[1]) / zt, "mod": z[2] / zt, "high": (z[3] + z[4]) / zt},
        "days": dow, "best5k": best,
        "longest_km": max((x.get("distance_m") or 0) for x in runs) / 1000,
    }


def build_plan(ds: Dataset, cfg_in: dict | None) -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    cfg.update({k: v for k, v in (cfg_in or {}).items() if v is not None and k in DEFAULT_CONFIG})
    summary = race.race_summary(ds)
    if summary.get("empty"):
        return {"empty": True, "config": cfg}
    rng = ds.date_range()
    today = date.today()
    if cfg["start"]:
        start = date.fromisoformat(cfg["start"])
        start -= timedelta(days=start.weekday())
    else:
        start = today + timedelta(days=(7 - today.weekday()) % 7 or 7)
    n = max(4, min(24, int(cfg["weeks"])))
    target = float(cfg["target_s"])
    goal_v = race.vdot(5000, target)
    v0 = summary["vdot"]
    max_hr = ds.settings["max_hr"]
    goal_speed = 5000 / target
    team = {int(k): v for k, v in (cfg.get("team_days") or {}).items() if v}
    rpw = max(2, min(6, int(cfg["runs_per_week"])))

    # recent volume (last 4 weeks) -> starting volume
    cut = (rng[1] - timedelta(days=28)).isoformat()
    recent_km = sum((x.get("distance_m") or 0) for x in ds.runs if x["date"] > cut) / 1000 / 4
    ref = _ref_block(ds, cfg["reference"][0], cfg["reference"][1], summary)

    # day layout: quality on Wed (2 days after Mon team sport) and Sat; easy runs fill free days
    free = [d for d in range(7) if d not in team]
    q_days = [d for d in (2, 5) if d in free][:2]
    if len(q_days) < 2:
        q_days = (q_days + [d for d in free if d not in q_days])[:2]
    easy_pref = [d for d in (3, 6, 1, 4, 0, 2, 5) if d in free and d not in q_days]
    easy_days = sorted(easy_pref[: max(0, rpw - len(q_days))])

    # actual activities after start (for ticking off)
    acts_by_day: dict[str, list[dict]] = {}
    for a in ds.activities:
        if a["date"] >= start.isoformat():
            acts_by_day.setdefault(a["date"], []).append(a)

    weeks_out = []
    counters = {"q1": {}, "q2": {}}
    phase_start: dict[str, int] = {}
    for w in range(n):
        ph = _phase(w, n)
        phase_start.setdefault(ph, w)
        deload = (w % 4 == 3) and ph not in ("taper",)
        race_week = w == n - 1
        pace_v = min(goal_v, v0 + (w // 4) * 1.0)
        paces = race.training_paces(pace_v)
        e_speed = (paces["easy"][0] + paces["easy"][1]) / 2

        sessions: dict[int, dict] = {}
        lib1 = Q1[ph]
        i1 = counters["q1"].get(ph, 0)
        counters["q1"][ph] = i1 + 1
        q1 = _quality(lib1[i1 % len(lib1)], paces, goal_speed, max_hr)
        q1["kind"] = "quality"
        if race_week:
            q2 = _quality(RACE, paces, goal_speed, max_hr)
            q2["kind"] = "race"
        elif deload:
            q2 = _quality(CHECK, paces, goal_speed, max_hr)
            q2["kind"] = "check"
        else:
            lib2 = Q2.get(ph) or Q2["sharpen"]
            i2 = counters["q2"].get(ph, 0)
            counters["q2"][ph] = i2 + 1
            q2 = _quality(lib2[i2 % len(lib2)], paces, goal_speed, max_hr)
            q2["kind"] = "quality"
        if len(q_days) >= 1:
            sessions[q_days[0]] = q1
        if len(q_days) >= 2:
            sessions[q_days[1]] = q2

        # Easy-run lengths by phase. The longer one grows 0.5 km a week within a phase.
        # Weeks 1-2 (re-entry from ~1 run a week) and race week drop the run after team sport,
        # which keeps the first jump in running load modest (Gabbett 2016).
        short, long_ = EASY_KM["deload" if deload else ph]
        long_ += min(2.0, 0.5 * (w - phase_start[ph])) if not deload and ph != "taper" else 0
        if w == 2:  # first 4-run week: step up gently
            short, long_ = 4.0, 6.0
        if ph == "taper":
            short, long_ = (3.0, 4.0)
        wk_easy = list(easy_days)
        if (w < 2 or race_week) and len(wk_easy) >= 2:
            drop = next((d for d in wk_easy if (d - 1) % 7 in team), wk_easy[0])
            wk_easy.remove(drop)
        q_km = sum(x["km"] for x in sessions.values())
        long_d = 6 if 6 in wk_easy else 3 if 3 in wk_easy else (wk_easy[-1] if wk_easy else None)
        lens = {d: (long_ if (d == long_d and len(wk_easy) >= 2) else short) for d in wk_easy}
        cap = float(cfg["peak_km"])
        if weeks_out:  # no more than +12% on your biggest week so far
            cap = min(cap, 1.12 * max(x["km"] for x in weeks_out))
        over = q_km + sum(lens.values()) - cap
        if over > 0 and lens:  # respect the volume cap
            k = max(0.0, 1 - over / sum(lens.values()))
            lens = {d: max(3.0, v * k) for d, v in lens.items()}
        for d in wk_easy:
            km = lens[d]
            long_day = d == long_d and len(wk_easy) >= 2
            mins = km * 1000 / e_speed / 60
            after_team = (d - 1) % 7 in team
            strides = (not after_team) and ph != "taper"
            hill_sprints = (ph in ("base", "build")) and d == long_d and not after_team
            title = "Easy aerobic run" if not long_day else "Longer easy run"
            note = "Conversational. Nose-breathing pace."
            if after_team:
                note = "Recovery from team sport. Keep it truly easy, or swap for rest if your legs are heavy."
            if hill_sprints:
                note += " Finish with 6 × 8–10 s hill sprints, full recovery. Football speed with minimal fatigue."
            elif strides:
                note += " Finish with 6 × 20 s strides."
            sessions[d] = {"kind": "easy", "title": title, "structure": f"{mins:.0f} min easy", "note": note,
                           "km": round(km, 1), "targets": [{"key": "easy", "speed": e_speed, "range": paces["easy"]}],
                           "hr": [round(0.65 * max_hr), round(0.78 * max_hr)], "evidence": "seiler",
                           "strength": ph != "taper"}
        for d, name in team.items():
            sessions[d] = {"kind": "team", "title": name, "structure": "Team session",
                           "note": "Counts as a high-intensity day: lots of repeated sprints. Keep the next day easy." if d != 6 else
                                   "Counts as a hard day. If you're not playing, run 45–60 min easy instead.",
                           "km": 0, "targets": [], "hr": None, "evidence": "helgerud2001"}

        days = []
        for d in range(7):
            day = start + timedelta(days=7 * w + d)
            s = sessions.get(d) or {"kind": "rest", "title": "Rest", "structure": "", "note": "Full rest or mobility. Adaptation happens here.", "km": 0, "targets": [], "hr": None}
            done = [x for x in acts_by_day.get(day.isoformat(), []) if x.get("running")]
            entry = {"date": day.isoformat(), "dow": DAY_NAMES[d], **s}
            if done:
                x = done[0]
                entry["done"] = {"id": x["id"], "km": round((x.get("distance_m") or 0) / 1000, 1),
                                 "pace": (x.get("duration_s") or 0) / max(1e-6, (x.get("distance_m") or 0) / 1000),
                                 "avg_hr": x.get("avg_hr"), "run_type": x.get("run_type")}
            entry["status"] = "done" if done else ("missed" if day < today and s["kind"] in ("easy", "quality", "check", "race") else "upcoming")
            days.append(entry)
        weeks_out.append({
            "week": w + 1, "start": (start + timedelta(days=7 * w)).isoformat(), "phase": ph, "deload": deload,
            "km": round(sum(dd["km"] for dd in days), 1), "pace_vdot": round(pace_v, 2),
            "paces": paces, "days": days,
        })

    # projection: personal typical rate of VDOT improvement when you were improving
    rate = summary["improvement_rate"].get("typical") or 0.2
    proj_v = min(v0 + rate * (n - 1), v0 + 0.6 * (n - 1))
    proj_t = race.time_for(proj_v, 5000) * (1 - race.TAPER_GAIN)
    gap = race.goal_gap(summary, target)

    return {
        "empty": False,
        "config": {**cfg, "start": start.isoformat(), "weeks": n},
        "current": {"vdot": v0, "time5k": race.time_for(v0, 5000), "paces": race.training_paces(v0)},
        "goal": {"vdot": goal_v, "time": target, "pace": target / 5, **gap},
        "projection": {"vdot": proj_v, "time": proj_t, "rate": rate},
        "reference": ref,
        "now": _ref_block(ds, (rng[1] - timedelta(days=55)).isoformat(), rng[1].isoformat(), None),
        "recent_km": recent_km,
        "weeks": weeks_out,
        "layout": {"quality_days": q_days, "easy_days": easy_days, "team_days": team},
        "evidence": EVIDENCE,
        "strength": {
            "title": "15-min strength (after 2 easy runs a week)",
            "items": ["Nordic hamstring curls 2 × 5–8", "Copenhagen plank 2 × 20–30 s each side",
                      "Single-leg calf raises 3 × 12", "Bulgarian split squat 3 × 8", "Pogo hops 3 × 20"],
            "why": "Nordics roughly halve hamstring injuries in footballers, and strength and plyometrics improve running economy.",
            "evidence": ["vanderhorst2015", "blagrove2018"],
        },
    }
