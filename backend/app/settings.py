"""User physiology settings. Stored in the kv table; sensible defaults auto-estimated from data."""
from __future__ import annotations

from typing import Any

DEFAULTS: dict[str, Any] = {
    "max_hr": None,            # None -> estimated from history
    "resting_hr": None,        # None -> estimated from daily data
    "sex": "male",             # TRIMP weighting and health-marker norms: male | female
    "birth_year": None,        # for age-normed health markers (fitness age, step targets)
    "zone_method": "max",      # max (% of max HR, Garmin default) | hrr (% of heart-rate reserve)
    "zone_bounds": [0.60, 0.70, 0.80, 0.90],  # lower bounds of Z2..Z5
    "band_lo": None,           # fixed-HR band for "aerobic pace"; None -> 70-78% max HR
    "band_hi": None,
    "elev_noise": None,        # m/km of phantom climb from GPS altitude; None -> estimated from flattest runs
}


def load(conn) -> dict[str, Any]:
    from .db import kv_get

    s = dict(DEFAULTS)
    s.update(kv_get(conn, "settings", {}) or {})
    return s


def save(conn, patch: dict[str, Any]) -> dict[str, Any]:
    from .db import kv_get, kv_set

    current = kv_get(conn, "settings", {}) or {}
    for k, v in patch.items():
        if k in DEFAULTS:
            current[k] = v
    kv_set(conn, "settings", current)
    return load(conn)


def resolve(conn, s: dict[str, Any]) -> dict[str, Any]:
    """Fill auto values (max HR, resting HR, HR band) from the data."""
    r = dict(s)
    if not r.get("max_hr"):
        rows = [x[0] for x in conn.execute(
            "SELECT max_hr FROM activities WHERE max_hr IS NOT NULL AND sport='running'")]
        if rows:
            rows.sort()
            # 95th percentile of per-run maxima: wrist sensors throw occasional spikes, so the
            # single highest reading overestimates. Setting the real value is still better.
            r["max_hr"] = round(rows[min(len(rows) - 1, int(len(rows) * 0.95))])
        else:
            r["max_hr"] = 190
        r["max_hr_auto"] = True
    if not r.get("resting_hr"):
        rows = [x[0] for x in conn.execute(
            "SELECT resting_hr FROM daily WHERE resting_hr IS NOT NULL ORDER BY date DESC LIMIT 90")]
        if rows:
            rows.sort()
            r["resting_hr"] = round(rows[len(rows) // 2])
        else:
            r["resting_hr"] = 55
        r["resting_hr_auto"] = True
    if not r.get("band_lo") or not r.get("band_hi"):
        r["band_lo"] = round(r["max_hr"] * 0.70)
        r["band_hi"] = round(r["max_hr"] * 0.78)
        r["band_auto"] = True
    if r.get("elev_noise") is None:
        rows = sorted(x[0] / (x[1] / 1000) for x in conn.execute(
            "SELECT elev_gain, distance_m FROM activities WHERE sport LIKE '%running' AND distance_m > 2500 "
            "AND elev_gain IS NOT NULL"))
        # The flattest tenth of runs still show phantom climb from GPS altitude noise. Treat ~3/4 of
        # that as noise (a real "flat" course still has a few metres per km).
        r["elev_noise"] = round(rows[len(rows) // 10] * 0.75, 1) if len(rows) >= 10 else 0.0
        r["elev_noise_auto"] = True
    return r


def zone_thresholds(s: dict[str, Any]) -> list[float]:
    """Absolute HR lower bounds for Z2..Z5."""
    mx, rest = s["max_hr"], s["resting_hr"]
    if s.get("zone_method") == "hrr":
        return [rest + b * (mx - rest) for b in s["zone_bounds"]]
    return [b * mx for b in s["zone_bounds"]]
