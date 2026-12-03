"""Per-activity metrics computed from second-by-second (or irregularly sampled) streams.

Stream format (all lists the same length, entries may be None):
    t     seconds since start
    hr    bpm
    speed m/s
    alt   metres
    dist  cumulative metres
    cad   steps/min
"""
from __future__ import annotations

import math
from typing import Any

from .stats import mean, stdev

MEAN_MAX_DURATIONS = [30, 60, 120, 300, 600, 1200, 1800, 3600, 5400, 7200]
BEST_EFFORT_DISTANCES = [(400, "400 m"), (1000, "1 km"), (1609.34, "1 mile"), (5000, "5 km"),
                         (10000, "10 km"), (21097.5, "Half marathon"), (42195, "Marathon")]
WARMUP_S = 600
MAX_GAP_S = 30  # gaps longer than this are treated as pauses


def _ffill(xs: list) -> list:
    out, last = [], None
    for v in xs:
        if v is not None:
            last = v
        out.append(last)
    return out


def prepare(stream: dict[str, list]) -> dict[str, list] | None:
    t_raw = stream.get("t") or []
    n = len(t_raw)
    if n < 10:
        return None
    idx = [i for i in range(n) if t_raw[i] is not None]
    t = [float(t_raw[i]) for i in idx]

    def col(key):
        c = stream.get(key) or [None] * n
        return [c[i] if i < len(c) else None for i in idx]

    hr, speed, alt, dist, cad = col("hr"), col("speed"), col("alt"), col("dist"), col("cad")
    m = len(t)
    # distance <-> speed reconstruction
    if all(d is None for d in dist):
        dist, acc = [], 0.0
        for i in range(m):
            dt = t[i] - t[i - 1] if i else 0
            s = speed[i] or 0.0
            acc += s * (dt if dt <= MAX_GAP_S else 0)
            dist.append(acc)
    else:
        dist = _ffill(dist)
        dist = [d if d is not None else 0.0 for d in dist]
        # enforce monotone
        for i in range(1, m):
            if dist[i] < dist[i - 1]:
                dist[i] = dist[i - 1]
    if all(s is None for s in speed):
        speed = [0.0]
        for i in range(1, m):
            dt = t[i] - t[i - 1]
            speed.append((dist[i] - dist[i - 1]) / dt if 0 < dt <= MAX_GAP_S else 0.0)
    speed = [s if s is not None else 0.0 for s in speed]
    dt = [0.0] + [t[i] - t[i - 1] for i in range(1, m)]
    dt = [d if 0 < d <= MAX_GAP_S else 0.0 for d in dt]
    has_alt = sum(1 for a in alt if a is not None) > m * 0.5
    alt = _ffill(alt) if has_alt else [None] * m
    return {"t": t, "hr": hr, "speed": speed, "alt": alt, "dist": dist, "cad": cad, "dt": dt, "has_alt": has_alt}


def _smooth_alt(alt: list, t: list, window: float = 30.0) -> list:
    out, j, acc, cnt = [], 0, 0.0, 0
    vals = [a if a is not None else 0.0 for a in alt]
    # trailing time-window mean, then shift is negligible for grade over ~25 m
    for i in range(len(vals)):
        acc += vals[i]
        cnt += 1
        while t[i] - t[j] > window:
            acc -= vals[j]
            cnt -= 1
            j += 1
        out.append(acc / cnt)
    return out


def minetti_factor(g: float) -> float:
    """Energy-cost ratio relative to flat running (Minetti 2002), damped downhill."""
    g = max(-0.15, min(0.25, g))
    c = 155.4 * g ** 5 - 30.4 * g ** 4 - 43.3 * g ** 3 + 46.3 * g ** 2 + 19.5 * g + 3.6
    return max(0.8, c / 3.6)


def grade_adjusted_speed(p: dict) -> list[float]:
    if not p["has_alt"]:
        return p["speed"][:]
    alt = _smooth_alt(p["alt"], p["t"])
    dist, speed = p["dist"], p["speed"]
    out, k = [], 0
    for i in range(len(speed)):
        while k < i and dist[i] - dist[k + 1] >= 25:
            k += 1
        dd = dist[i] - dist[k]
        g = (alt[i] - alt[k]) / dd if dd >= 15 else 0.0
        out.append(speed[i] * minetti_factor(g))
    return out


def _mean_max(t: list, dist: list) -> dict[int, float]:
    out = {}
    n = len(t)
    total = t[-1] - t[0] if n else 0
    for d in MEAN_MAX_DURATIONS:
        if total < d:
            continue
        best, j = 0.0, 0
        for i in range(n):
            while j < i and t[i] - t[j + 1] >= d:
                j += 1
            span = t[i] - t[j]
            if span >= d:
                v = (dist[i] - dist[j]) / span
                if v > best:
                    best = v
        if best > 0:
            out[d] = round(best, 4)
    return out


def _best_efforts(t: list, dist: list) -> dict[str, float]:
    out = {}
    n = len(t)
    if not n:
        return out
    for meters, label in BEST_EFFORT_DISTANCES:
        if dist[-1] < meters:
            continue
        best, j = math.inf, 0
        for i in range(n):
            if dist[i] - dist[0] < meters:
                continue
            while j + 1 < i and dist[i] - dist[j + 1] >= meters:
                j += 1
            span = t[i] - t[j]
            if 0 < span < best:
                best = span
        if best < math.inf:
            out[label] = round(best, 1)
    return out


def compute(act: dict[str, Any], stream: dict | None, s: dict[str, Any], zone_lo: list[float]) -> dict[str, Any]:
    """Returns a JSON-serialisable metrics dict for one activity."""
    running = (act.get("sport") or "").endswith("running") or act.get("sport") == "running"
    m: dict[str, Any] = {
        "running": running,
        "duration_s": act.get("duration_s"),
        "distance_m": act.get("distance_m"),
        "avg_hr": act.get("avg_hr"),
        "max_hr": act.get("max_hr"),
        "elev_gain": act.get("elev_gain"),
    }
    max_hr, rest = s["max_hr"], s["resting_hr"]
    sex_k, sex_b = (0.64, 1.92) if s.get("sex") != "female" else (0.86, 1.67)

    p = prepare(stream) if stream else None
    if p is None:
        # summary-only fallback
        dur = act.get("duration_s") or 0
        ahr = act.get("avg_hr")
        zones = [0.0] * 5
        trimp = None
        if ahr:
            zi = sum(1 for z in zone_lo if ahr >= z)
            zones[zi] = dur
            hrr = max(0.0, min(1.0, (ahr - rest) / (max_hr - rest)))
            trimp = dur / 60 * hrr * sex_k * math.exp(sex_b * hrr)
        cls = [0.0, 0.0, 0.0]
        if ahr:
            cls[0 if ahr < 0.80 * max_hr else 1 if ahr < 0.88 * max_hr else 2] = dur
        m.update(zones=zones, cls_time=cls, trimp=trimp, moving_s=dur, speed_cv=None)
        return m

    t, hr, dt, speed = p["t"], p["hr"], p["dt"], p["speed"]
    gap = grade_adjusted_speed(p)
    moving = [dt[i] if speed[i] > 0.5 else 0.0 for i in range(len(t))]
    moving_s = sum(moving)

    zones = [0.0] * 5
    cls = [0.0, 0.0, 0.0]  # classification intensity: <80%, 80-88%, >=88% of max HR
    trimp = 0.0
    hr_samples = 0
    for i in range(len(t)):
        h = hr[i]
        if h is None or dt[i] == 0:
            continue
        hr_samples += 1
        zi = sum(1 for z in zone_lo if h >= z)
        zones[zi] += dt[i]
        cls[0 if h < 0.80 * max_hr else 1 if h < 0.88 * max_hr else 2] += dt[i]
        hrr = max(0.0, min(1.0, (h - rest) / (max_hr - rest)))
        trimp += dt[i] / 60 * hrr * sex_k * math.exp(sex_b * hrr)
    has_hr = hr_samples > len(t) * 0.5

    # How high and how *consistently* high HR stayed: 1-min means after the first 5 min (last minute
    # dropped). A race holds HR near the ceiling the whole way; intervals dip in every recovery.
    if has_hr:
        mins: dict[int, list[float]] = {}
        for i in range(len(t)):
            if hr[i] and t[i] >= 300:
                mins.setdefault(int(t[i] // 60), []).append(hr[i])
        mv = sorted(sum(v) / len(v) for k, v in mins.items() if k != max(mins))
        if len(mv) >= 10:
            m["hr_floor"] = round(mv[len(mv) // 10] / max_hr, 3)          # 10th percentile minute
            m["hr_high_share"] = round(sum(1 for x in mv if x >= 0.85 * max_hr) / len(mv), 3)

    m.update(
        zones=[round(z) for z in zones],
        cls_time=[round(c) for c in cls],
        trimp=round(trimp, 1) if has_hr else None,
        moving_s=round(moving_s),
    )

    # Speed variability in 30 s buckets after warm-up (interval detector)
    buckets: dict[int, list[float]] = {}
    for i in range(len(t)):
        if t[i] >= WARMUP_S and speed[i] > 0.5:
            buckets.setdefault(int(t[i] // 30), []).append(gap[i])
    bvals = [sum(v) / len(v) for v in buckets.values() if v]
    m["speed_cv"] = round((stdev(bvals) or 0) / (mean(bvals) or 1), 3) if len(bvals) >= 6 else None

    if running and has_hr:
        lo, hi = s["band_lo"], s["band_hi"]
        num = den = 0.0
        for i in range(len(t)):
            h = hr[i]
            if t[i] >= WARMUP_S and h is not None and lo <= h <= hi and speed[i] > 1.2:
                num += gap[i] * dt[i]
                den += dt[i]
        if den >= 300:
            m["band_speed"] = round(num / den, 4)
            m["band_seconds"] = round(den)

        # Aerobic decoupling (Pa:HR) on steady runs >= 45 min
        steady = [i for i in range(len(t)) if t[i] >= WARMUP_S and hr[i] and speed[i] > 1.2 and dt[i] > 0]
        if moving_s >= 2700 and len(steady) > 40:
            tmid = (t[steady[0]] + t[steady[-1]]) / 2

            def ef(ix):
                w = sum(dt[i] for i in ix)
                if w <= 0:
                    return None
                return (sum(gap[i] * dt[i] for i in ix) / w) / (sum(hr[i] * dt[i] for i in ix) / w)

            e1 = ef([i for i in steady if t[i] < tmid])
            e2 = ef([i for i in steady if t[i] >= tmid])
            if e1 and e2:
                m["decoupling"] = round((e1 - e2) / e1 * 100, 2)
        if steady:
            w = sum(dt[i] for i in steady)
            m["ef"] = round((sum(gap[i] * dt[i] for i in steady) / w * 60) / (sum(hr[i] * dt[i] for i in steady) / w), 4)

    if running:
        m["mean_max"] = {str(k): v for k, v in _mean_max(t, p["dist"]).items()}
        m["best_efforts"] = _best_efforts(t, p["dist"])
    return m


def downsample(stream: dict, target: int = 600) -> dict:
    """For charts: decimate a stream to ~target points."""
    p = prepare(stream)
    if p is None:
        return {"points": []}
    gap = grade_adjusted_speed(p)
    n = len(p["t"])
    step = max(1, n // target)
    pts = []
    for i in range(0, n, step):
        sl = range(i, min(n, i + step))
        sp = [p["speed"][k] for k in sl]
        hrs = [p["hr"][k] for k in sl if p["hr"][k] is not None]
        alts = [p["alt"][k] for k in sl if p["alt"][k] is not None]
        cads = [p["cad"][k] for k in sl if p["cad"][k] is not None]
        pts.append({
            "t": round(p["t"][i]),
            "dist": round(p["dist"][i], 1),
            "speed": round(sum(sp) / len(sp), 3),
            "gap": round(sum(gap[k] for k in sl) / len(sl), 3),
            "hr": round(sum(hrs) / len(hrs)) if hrs else None,
            "alt": round(sum(alts) / len(alts), 1) if alts else None,
            "cad": round(sum(cads) / len(cads)) if cads else None,
        })
    return {"points": pts}
