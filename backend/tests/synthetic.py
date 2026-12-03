"""Synthetic athlete so the dashboard works before connecting Garmin.

A hidden aerobic-fitness state evolves with training: long and easy running build it most, tempo
helps a bit, intensity-heavy weeks without easy volume help less, and overload / poor sleep hurt.
Streams are generated from a simple physiological model so the real analytics pipeline is
exercised end to end (zones, grade-adjusted pace, decoupling, best efforts...).
"""
from __future__ import annotations

import math
import random
from datetime import date, datetime, timedelta

from app import db

MAX_HR, PHYS_REST = 192, 48
DT = 5  # seconds between samples


def _terrain(rng: random.Random, hilliness: float):
    comps = [(rng.uniform(300, 2500), rng.uniform(0, 6.28), rng.uniform(0.3, 1.0)) for _ in range(3)]
    base = rng.uniform(20, 200)

    def alt(d):
        return base + hilliness * sum(a * math.sin(2 * math.pi * d / w + ph) for w, ph, a in comps)
    return alt


def _grade_factor(g):
    g = max(-0.15, min(0.25, g))
    c = 155.4 * g ** 5 - 30.4 * g ** 4 - 43.3 * g ** 3 + 46.3 * g ** 2 + 19.5 * g + 3.6
    return max(0.8, c / 3.6)


def _segments(kind: str, vmax: float, rng: random.Random, long_min: float):
    """List of (seconds, relative effort speed)."""
    e = rng.uniform(0.57, 0.61)
    if kind == "recovery":
        return [(rng.uniform(22, 34) * 60, 0.53)]
    if kind == "easy":
        return [(rng.uniform(35, 60) * 60, e)]
    if kind == "long":
        return [(long_min * 60, e - 0.015)]
    if kind == "tempo":
        return [(12 * 60, e), (rng.choice([20, 25, 30]) * 60, 0.735), (10 * 60, e)]
    if kind == "intervals":
        reps, on = rng.choice([(5, 180), (6, 240), (8, 120), (4, 300)])
        seg = [(14 * 60, e)]
        for _ in range(reps):
            seg += [(on, 0.84), (on * 0.7, 0.50)]
        return seg + [(8 * 60, e)]
    if kind == "hills":
        seg = [(15 * 60, e)]
        for _ in range(rng.randint(6, 10)):
            seg += [(75, 0.80), (110, 0.48)]
        return seg + [(10 * 60, e)]
    if kind.startswith("race"):
        dist = {"race5": 5000, "race10": 10000, "race21": 21097.5}[kind]
        frac = {"race5": 0.80, "race10": 0.765, "race21": 0.715}[kind]
        return [(8 * 60, 0.5), (dist / (vmax * frac), frac)]
    return [(40 * 60, e)]


def _simulate(kind, vmax, durability, day_hr_offset, rng, long_min, start_dt, hilliness):
    segs = _segments(kind, vmax, rng, long_min)
    alt_fn = _terrain(rng, hilliness)
    t = dist = 0.0
    hr = 85.0
    out = {"t": [], "hr": [], "speed": [], "alt": [], "dist": [], "cad": []}
    prev_alt = alt_fn(0)
    for dur, eff in segs:
        seg_t = 0.0
        while seg_t < dur:
            a = alt_fn(dist)
            g = (a - prev_alt) / max(1.0, vmax * eff * DT)
            prev_alt = a
            target_gap = vmax * eff * (1 + rng.gauss(0, 0.03))
            spd = max(0.8, target_gap / _grade_factor(g))
            elapsed_h = t / 3600
            drift = 0.07 * (1 - durability) * elapsed_h ** 1.3
            hrr = (target_gap / vmax) ** 0.9 + drift
            target_hr = PHYS_REST + hrr * (MAX_HR - PHYS_REST) + day_hr_offset
            hr += (target_hr - hr) * (1 - math.exp(-DT / 25))
            dist += spd * DT
            out["t"].append(round(t))
            out["hr"].append(round(min(MAX_HR + 2, hr + rng.gauss(0, 1.5))))
            out["speed"].append(round(spd, 3))
            out["alt"].append(round(a + rng.gauss(0, 0.4), 1))
            out["dist"].append(round(dist, 1))
            out["cad"].append(round(150 + 11 * spd + rng.gauss(0, 2)))
            t += DT
            seg_t += DT
    return out


def generate(conn, end: date | None = None, weeks: int = 130, seed: int = 42) -> dict:
    rng = random.Random(seed)
    end = end or date.today()
    start = end - timedelta(weeks=weeks)
    start -= timedelta(days=start.weekday())
    db.clear_all(conn)

    A = 4.45            # vmax-like aerobic capacity, m/s
    durability = 0.25   # resistance to cardiac drift (built by long runs)
    stress_load = 0.0   # rolling fatigue
    rhr_extra = 0.0
    sick_until = None
    n_acts = 0
    # training block cycle drives realistic variety
    phases = ["base"] * 6 + ["build"] * 5 + ["peak"] * 2 + ["taper", "race", "off", "off"]
    week_idx = 0
    d = start
    week_plan: dict[int, str] = {}
    intensity_block = False
    prev_alcohol = False

    while d <= end:
        if d.weekday() == 0:
            phase = phases[week_idx % len(phases)]
            # occasionally an "intensity-heavy" block: lots of hard sessions, little easy running
            if d.weekday() == 0 and rng.random() < 0.08:
                intensity_block = not intensity_block
            week_plan = _plan_week(phase, rng, intensity_block)
            week_idx += 1
            long_min = {"base": 85, "build": 100, "peak": 115, "taper": 70, "race": 60, "off": 50}[phase] + rng.uniform(-10, 15)

        # illness episodes
        if sick_until is None and rng.random() < 0.004:
            sick_until = d + timedelta(days=rng.randint(4, 9))
        sick = sick_until is not None and d <= sick_until
        if sick_until is not None and d > sick_until:
            sick_until = None

        # lifestyle
        weekend = d.weekday() >= 4
        alcohol = weekend and rng.random() < 0.22
        bed = 22.6 + (0.9 if weekend else 0) + rng.gauss(0, 0.55) + (0.6 if alcohol else 0)
        sleep_h = max(4.5, min(9.6, 7.3 + rng.gauss(0, 0.7) - (0.5 if alcohol else 0) - (0.3 if weekend else 0)))
        poor_sleep = sleep_h < 6.5

        kind = None if sick else week_plan.get(d.weekday())
        day_hr_offset = (3 if poor_sleep else 0) + (4 if prev_alcohol else 0)
        # seasonal heat: summer runs feel harder
        day_hr_offset += 3.5 * max(0.0, math.cos((d.timetuple().tm_yday - 200) / 365 * 2 * math.pi))
        load_today = 0.0
        if kind:
            hilliness = {"hills": 32.0, "long": rng.choice([4, 10, 18])}.get(kind, rng.choice([2, 5, 9]))
            hour = rng.choice([6, 7, 7, 12, 17, 18, 19]) if d.weekday() < 5 else rng.choice([8, 9, 10])
            start_dt = datetime.combine(d, datetime.min.time()) + timedelta(hours=hour, minutes=rng.randint(0, 50))
            sport = "cycling" if kind == "cross" else "running"
            if sport == "cycling":
                dur = rng.uniform(45, 90) * 60
                stream = None
                avg_hr = 128 + rng.gauss(0, 6) + day_hr_offset
                act = {"sport": "cycling", "name": "Ride", "duration_s": dur, "distance_m": dur * rng.uniform(6.5, 7.8),
                       "avg_hr": avg_hr, "max_hr": avg_hr + 25, "elev_gain": rng.uniform(100, 500)}
                minutes = dur / 60
                load_today = minutes * 0.8
            else:
                stream = _simulate(kind, A, durability, day_hr_offset, rng, long_min, start_dt, hilliness)
                hrs = stream["hr"]
                dur = stream["t"][-1]
                alt = stream["alt"]
                gain = sum(max(0.0, alt[i] - alt[i - 1]) for i in range(1, len(alt)))
                name = {"race5": "Parkrun 5K race", "race10": "10K race", "race21": "Half marathon race"}.get(
                    kind, {"easy": "Easy run", "long": "Long run", "tempo": "Tempo", "intervals": "Track intervals",
                           "hills": "Hill repeats", "recovery": "Recovery jog"}.get(kind, "Run"))
                if rng.random() < 0.6 and not kind.startswith("race"):
                    name = rng.choice(["Morning Run", "Lunch Run", "Evening Run", "Run"])
                act = {"sport": "running", "name": name, "duration_s": dur, "distance_m": stream["dist"][-1],
                       "avg_hr": sum(hrs) / len(hrs), "max_hr": max(hrs), "elev_gain": round(gain),
                       "avg_cadence": sum(stream["cad"]) / len(stream["cad"])}
                minutes = dur / 60
                mean_hrr = (act["avg_hr"] - PHYS_REST) / (MAX_HR - PHYS_REST)
                load_today = minutes * mean_hrr * 0.64 * math.exp(1.92 * mean_hrr)
            n_acts += 1
            aid = f"demo-{n_acts:05d}"
            act.update({
                "id": aid, "source": "demo", "start_time": start_dt.isoformat(timespec="seconds"), "date": d.isoformat(),
                "avg_speed": act["distance_m"] / act["duration_s"], "calories": act["duration_s"] / 60 * 11,
            })
            db.upsert_activity(conn, act, stream)

            # --- hidden fitness response ---
            hrs_ = minutes / 60
            base_kind = "race" if kind.startswith("race") else kind
            gain_rate = {"long": 0.0065, "easy": 0.0042, "recovery": 0.0015, "tempo": 0.0035,
                         "intervals": 0.0016, "hills": 0.0028, "race": 0.0015, "cross": 0.0012}[base_kind]
            fatigue_penalty = 0.6 if stress_load > 70 else 1.0
            sleep_bonus = 0.75 if poor_sleep else 1.0
            A += gain_rate * hrs_ * fatigue_penalty * sleep_bonus
            if base_kind == "long":
                durability = min(0.85, durability + 0.012 * hrs_)

        # daily dynamics
        A -= 0.0026 * (A - 4.35)          # detraining toward floor
        durability -= 0.002 * (durability - 0.2)
        stress_load += (load_today - stress_load) / 7
        # morning RHR reflects yesterday's session, last night's sleep and drinks
        rhr = 62 - 9.5 * (A - 4.35) + rhr_extra + (2.5 if poor_sleep else 0) + (3.5 if prev_alcohol else 0) \
            + (6 if sick else 0) + rng.gauss(0, 1.1)
        rhr_extra *= 0.5
        if kind in ("intervals", "tempo", "hills") or (kind or "").startswith("race"):
            rhr_extra += 2.5
        if kind == "long":
            rhr_extra += 1.8
        prev_alcohol = alcohol
        stress = max(8, min(80, 27 + rng.gauss(0, 6) + (7 if poor_sleep else 0) + (9 if sick else 0) + (5 if alcohol else 0)))
        bb_max = max(20, min(100, 58 + 7 * (sleep_h - 6.5) - 0.3 * (stress - 27) - 0.08 * stress_load - (10 if sick else 0)
                             + rng.gauss(0, 4)))
        sleep_start = datetime.combine(d - timedelta(days=1), datetime.min.time()) + timedelta(hours=bed)
        sleep_end = sleep_start + timedelta(hours=sleep_h + rng.uniform(0.1, 0.4))
        vo2 = round(0.8 * A * 60 * 0.2 + 3.5 - (0.6 if day_hr_offset > 3 else 0) + rng.gauss(0, 0.25))
        db.upsert_daily(conn, {
            "date": d.isoformat(), "resting_hr": round(rhr), "sleep_s": round(sleep_h * 3600),
            "sleep_start": sleep_start.isoformat(timespec="minutes"), "sleep_end": sleep_end.isoformat(timespec="minutes"),
            "avg_stress": round(stress), "bb_max": round(bb_max), "bb_min": round(max(5, bb_max - 55 - rng.uniform(0, 15))),
            "steps": round(rng.uniform(6000, 14000) + (8000 if kind else 0)),
            "vo2max": vo2 if kind and not kind.startswith("cross") else None,
        })
        d += timedelta(days=1)

    db.kv_set(conn, "source", "demo")
    db.kv_set(conn, "settings", {"max_hr": MAX_HR})
    db.kv_set(conn, "last_sync", datetime.now().isoformat(timespec="seconds"))
    return {"activities": n_acts, "start": start.isoformat(), "end": end.isoformat()}


def _plan_week(phase: str, rng: random.Random, intensity_block: bool) -> dict[int, str]:
    """weekday -> session kind."""
    plan: dict[int, str] = {}
    if phase == "off":
        for wd in rng.sample(range(7), rng.randint(1, 3)):
            plan[wd] = rng.choice(["easy", "recovery", "cross"])
        return plan
    if phase == "race":
        plan = {1: "easy", 3: "tempo" if rng.random() < 0.5 else "easy", 5: "recovery",
                6: rng.choice(["race5", "race10", "race10", "race21"])}
        return plan
    if phase == "taper":
        return {1: "easy", 2: "intervals", 4: "easy", 6: "long"}
    # base/build/peak
    n_easy = {"base": rng.randint(3, 5), "build": rng.randint(2, 4), "peak": rng.randint(2, 3)}[phase]
    hard = {"base": rng.choice([0, 0, 1]), "build": rng.randint(1, 2), "peak": 2}[phase]
    if intensity_block:
        n_easy = max(0, n_easy - 2)
        hard += 1
    sessions = ["long"] if rng.random() < 0.88 else []
    for _ in range(hard):
        sessions.append(rng.choice(["tempo", "intervals", "intervals", "hills", "tempo"]))
    sessions += ["easy"] * n_easy
    if rng.random() < 0.35:
        sessions.append("recovery")
    if rng.random() < 0.25:
        sessions.append("cross")
    days = [6, 1, 3, 4, 2, 5, 0]
    order = sessions[:7]
    if "long" in order:
        order.remove("long")
        plan[6] = "long"
        days = days[1:]
    for wd, s in zip(days, order):
        plan[wd] = s
    return plan


if __name__ == "__main__":
    # Dev fixture only. WIPES the target DB: PACELAB_DB=/tmp/dev.db python -m tests.synthetic
    from app.analytics import pipeline
    with db.session() as conn:
        print(generate(conn))
        pipeline.recompute_all(conn, full=True)
