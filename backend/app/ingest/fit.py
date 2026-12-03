"""Import .fit activity files (e.g. Garmin account data export: DI_CONNECT/DI-Connect-Uploaded-Files/*.zip)."""
from __future__ import annotations

import hashlib
import io
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Iterator

from .. import db

SEMICIRCLE = 180 / 2 ** 31


def _wanted(name: str) -> bool:
    low = name.lower()
    return low.endswith(".fit") or (low.endswith(".json") and "maxmetdata" in low)


def _iter_fit_blobs(path: Path) -> Iterator[tuple[str, bytes]]:
    """Yields .fit files and the export's MaxMetData JSON (VO2max history), recursing into zips."""
    if path.is_dir():
        for p in sorted(path.rglob("*")):
            if p.suffix.lower() == ".zip" or _wanted(p.name):
                yield from _iter_fit_blobs(p)
    elif path.suffix.lower() == ".zip":
        yield from _iter_zip(zipfile.ZipFile(path))
    elif _wanted(path.name):
        yield path.name, path.read_bytes()


def _iter_zip(z: zipfile.ZipFile) -> Iterator[tuple[str, bytes]]:
    for name in z.namelist():
        if _wanted(name):
            yield name, z.read(name)
        elif name.lower().endswith(".zip"):
            yield from _iter_zip(zipfile.ZipFile(io.BytesIO(z.read(name))))


def parse_maxmet_json(blob: bytes) -> list[tuple[str, float]]:
    """Garmin export DI-Connect-Metrics/MetricsMaxMetData_*.json -> [(date, vo2max)]."""
    data = json.loads(blob)
    rows = data if isinstance(data, list) else data.get("maxMetData") or data.get("data") or []
    out = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        d = r.get("calendarDate")
        v = r.get("vo2MaxValue", r.get("vo2Max"))
        sport = str(r.get("sport") or "RUNNING").upper()
        if isinstance(d, dict):  # some exports nest {"date": "..."}
            d = d.get("date")
        if d and v and sport in ("RUNNING", "GENERIC", "") and 15 <= float(v) <= 95:
            out.append((str(d)[:10], float(v)))
    return out


def _fit_vo2max(ff) -> float | None:
    """VO2max lives in undocumented message 140, field 7 (value * 3.5 / 65536) on Garmin watches."""
    try:
        for msg in ff.get_messages(140):
            for f in msg.fields:
                if f.def_num == 7 and isinstance(f.raw_value, (int, float)) and f.raw_value:
                    v = f.raw_value * 3.5 / 65536
                    if 15 <= v <= 95:
                        return round(v, 1)
    except Exception:
        return None
    return None


def parse_fit(blob: bytes) -> tuple[dict, dict] | None:
    from fitparse import FitFile  # optional dependency

    ff = FitFile(io.BytesIO(blob))
    session = None
    for msg in ff.get_messages("session"):
        session = {f.name: f.value for f in msg}
        break
    if not session:
        return None
    offset = 0
    for msg in ff.get_messages("activity"):
        vals = {f.name: f.value for f in msg}
        if vals.get("local_timestamp") and vals.get("timestamp"):
            offset = (vals["local_timestamp"] - vals["timestamp"]).total_seconds()
        break
    recs = []
    for msg in ff.get_messages("record"):
        v = {f.name: f.value for f in msg}
        if v.get("timestamp"):
            recs.append(v)
    start_utc = session.get("start_time") or (recs[0]["timestamp"] if recs else None)
    if not start_utc:
        return None
    start_local = datetime.fromtimestamp(start_utc.replace(tzinfo=timezone.utc).timestamp() + offset, tz=timezone.utc).replace(tzinfo=None)
    t0 = start_utc
    stream = {
        "t": [(r["timestamp"] - t0).total_seconds() for r in recs],
        "hr": [r.get("heart_rate") for r in recs],
        "speed": [r.get("enhanced_speed", r.get("speed")) for r in recs],
        "alt": [r.get("enhanced_altitude", r.get("altitude")) for r in recs],
        "dist": [r.get("distance") for r in recs],
        "cad": [(r["cadence"] * 2 if r.get("cadence") and r["cadence"] < 130 else r.get("cadence")) for r in recs],
    }
    sport = str(session.get("sport") or "other").lower()
    sub = str(session.get("sub_sport") or "").lower()
    if sport == "running" and sub in ("trail", "treadmill"):
        sport = f"{sub}_running"
    digest = hashlib.sha1(f"{start_utc.isoformat()}{sport}".encode()).hexdigest()[:12]
    act = {
        "id": f"fit-{digest}",
        "source": "fit",
        "start_time": start_local.isoformat(timespec="seconds"),
        "date": start_local.date().isoformat(),
        "sport": sport,
        "name": None,
        "duration_s": session.get("total_timer_time") or session.get("total_elapsed_time"),
        "distance_m": session.get("total_distance"),
        "avg_hr": session.get("avg_heart_rate"),
        "max_hr": session.get("max_heart_rate"),
        "avg_speed": session.get("enhanced_avg_speed", session.get("avg_speed")),
        "elev_gain": session.get("total_ascent"),
        "avg_cadence": (session.get("avg_running_cadence") or session.get("avg_cadence") or 0) * (2 if sport.endswith("running") else 1) or None,
        "calories": session.get("total_calories"),
        "vo2max": _fit_vo2max(ff) if sport.endswith("running") else None,
    }
    return act, (stream if len(recs) >= 10 else None)


def import_path(conn, path: str, log: Callable = print) -> int:
    n = 0
    vo2_days = 0
    for name, blob in _iter_fit_blobs(Path(path).expanduser()):
        if name.lower().endswith(".json"):
            try:
                for d, v in parse_maxmet_json(blob):
                    db.upsert_daily(conn, {"date": d, "vo2max": v})
                    vo2_days += 1
            except (ValueError, AttributeError) as e:
                log(f"skip {name}: {e}")
            continue
        try:
            res = parse_fit(blob)
        except Exception as e:  # corrupt / non-activity FIT files are common in exports
            log(f"skip {name}: {e}")
            continue
        if res:
            db.merge_activity(conn, *res)
            n += 1
            if n % 100 == 0:
                log(f"{n} activities…")
    if vo2_days:
        log(f"{vo2_days} VO2max readings")
        db.bump_version(conn)
    if n:
        db.kv_set(conn, "source", db.kv_get(conn, "source") or "fit")
        db.kv_set(conn, "last_sync", datetime.now().isoformat(timespec="seconds"))
    return n
