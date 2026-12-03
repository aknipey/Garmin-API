"""Garmin Connect **Personal API** sync (pull-based; no webhook, no OAuth app).

Auth: POST {BASE}/personalapitoken-service/personal-api/personal-api-key/token with
`Authorization: ApiKey <key>` returns a JWT bearer token (valid 24 h, no refresh token;
just exchange the key again). Endpoints follow Garmin's official client:
https://github.com/garmin/connect-personal-api-python

Garmin's Swagger docs hold the response schemas; the parsers here are deliberately tolerant
(recursive key lookup) and every raw response is kept in `raw_events` so it can be re-parsed
(`python -m app.cli reparse`) if a field name differs. `python -m app.cli probe` prints the
*shape* of each endpoint's response (keys and types, no values) to help adapt parsers.
"""
from __future__ import annotations

import base64
import io
import json
import os
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Iterable

from .. import db

BASE = os.environ.get("GARMIN_PERSONAL_API_BASE_URL", "https://personal.connectapi.garmin.com").rstrip("/")
TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token"
CHUNK_DAYS = 28
REQUEST_GAP_S = 0.25


def _load_env() -> None:
    env = Path(__file__).resolve().parents[2] / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_env()


def api_key() -> str | None:
    k = (os.environ.get("GARMIN_PERSONAL_API_KEY") or "").strip()
    return k if k and "your-" not in k else None


def configured() -> bool:
    return api_key() is not None


class GarminError(RuntimeError):
    def __init__(self, msg: str, status: int | None = None):
        super().__init__(msg)
        self.status = status


# ---------------------------------------------------------------- HTTP
def _http(method: str, path: str, *, headers: dict[str, str], params: dict | None = None, timeout: int = 60) -> tuple[bytes, str]:
    url = f"{BASE}{path}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, method=method, headers=headers)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read(), resp.headers.get("Content-Type", "")
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")[:300]
            if e.code == 429 or e.code >= 500:
                if attempt < 3:
                    time.sleep(15 * (attempt + 1))
                    continue
            raise GarminError(f"{method} {path} → HTTP {e.code}: {body}", e.code) from e
        except urllib.error.URLError as e:
            if attempt < 3:
                time.sleep(3)
                continue
            raise GarminError(f"{method} {path} failed: {e.reason}") from e
    raise GarminError(f"{method} {path} failed after retries")


def _jwt_exp(token: str) -> float:
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        return float(json.loads(base64.urlsafe_b64decode(payload))["exp"])
    except Exception:
        return time.time() + 20 * 3600


def bearer(conn, force: bool = False) -> str:
    cached = db.kv_get(conn, "garmin_bearer")
    if cached and not force and cached["exp"] - time.time() > 3600:
        return cached["token"]
    key = api_key()
    if not key:
        raise GarminError("Set GARMIN_PERSONAL_API_KEY in backend/.env and restart the backend.")
    raw, _ = _http("POST", TOKEN_PATH, headers={"Accept": "*/*", "Authorization": f"ApiKey {key}"})
    token = raw.decode().strip().strip('"')
    if token.startswith("{"):
        token = json.loads(token).get("access_token", "")
    if token.count(".") != 2:
        raise GarminError("Token exchange returned an unexpected response; check the API key.")
    db.kv_set(conn, "garmin_bearer", {"token": token, "exp": _jwt_exp(token)})
    return token


class Client:
    def __init__(self, conn):
        self.conn = conn
        self.token = bearer(conn)
        self._last = 0.0

    def _wait(self):
        gap = time.time() - self._last
        if gap < REQUEST_GAP_S:
            time.sleep(REQUEST_GAP_S - gap)
        self._last = time.time()

    def get(self, path: str, params: dict | None = None, accept: str = "application/json") -> Any:
        self._wait()
        hdr = {"Accept": accept, "Authorization": f"Bearer {self.token}"}
        try:
            raw, ctype = _http("GET", path, headers=hdr, params=params)
        except GarminError as e:
            if e.status == 401:  # revoked / expired early
                self.token = bearer(self.conn, force=True)
                hdr["Authorization"] = f"Bearer {self.token}"
                raw, ctype = _http("GET", path, headers=hdr, params=params)
            else:
                raise
        if accept != "application/json":
            return raw
        return json.loads(raw) if raw.strip() else None


# ---------------------------------------------------------------- tolerant parsing helpers
def find(obj: Any, *keys: str, depth: int = 4) -> Any:
    """First non-null value for any of `keys`, searching nested dicts breadth-first."""
    frontier = [obj]
    for _ in range(depth):
        nxt = []
        for o in frontier:
            if isinstance(o, dict):
                for k in keys:
                    if o.get(k) is not None:
                        return o[k]
                nxt.extend(v for v in o.values() if isinstance(v, (dict, list)))
            elif isinstance(o, list):
                nxt.extend(v for v in o if isinstance(v, (dict, list)))
        frontier = nxt
    return None


def records(resp: Any) -> list[dict]:
    """Normalise list / {key: [...]} / single-dict responses to a list of dicts."""
    if isinstance(resp, list):
        return [r for r in resp if isinstance(r, dict)]
    if isinstance(resp, dict):
        for v in resp.values():
            if isinstance(v, list) and v and isinstance(v[0], dict):
                return v
        return [resp]
    return []


def _date_of(rec: dict) -> str | None:
    d = find(rec, "calendarDate", "date", "summaryDate", depth=2)
    if isinstance(d, dict):
        d = d.get("date")
    return str(d)[:10] if d else None


def _local_from_ms(ms: Any) -> str | None:
    """Garmin '*TimestampLocal' values are epoch ms already shifted to local time."""
    if not isinstance(ms, (int, float)):
        return None
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).replace(tzinfo=None).isoformat(timespec="minutes")


def _sport(type_key: str | None) -> str:
    t = (type_key or "other").lower()
    if "run" in t:
        return t if t.endswith("running") else "running"
    if "cycl" in t or "bik" in t:
        return "cycling"
    if "walk" in t or "hik" in t:
        return "walking"
    if "swim" in t:
        return "swimming"
    return t


def _store_raw(conn, kind: str, payload: Any) -> None:
    conn.execute("INSERT INTO raw_events(received_at, summary_type, payload, error) VALUES(?,?,?,NULL)",
                 (datetime.now().isoformat(timespec="seconds"), kind, json.dumps(payload)))


# ---------------------------------------------------------------- parsers (one per data set)
def parse_activity(conn, a: dict) -> str | None:
    aid = a.get("activityId")
    start = a.get("startTimeLocal")
    if not aid or not start:
        return None
    start = str(start).replace(" ", "T")[:19]
    type_key = (a.get("activityType") or {}).get("typeKey") if isinstance(a.get("activityType"), dict) else a.get("activityType")
    dur = a.get("movingDuration") or a.get("duration") or a.get("elapsedDuration")
    act = {
        "id": f"g-{aid}", "source": "garmin", "start_time": start, "date": start[:10],
        "sport": _sport(type_key), "name": a.get("activityName"),
        "duration_s": dur, "distance_m": a.get("distance"),
        "avg_hr": a.get("averageHR"), "max_hr": a.get("maxHR"),
        "avg_speed": a.get("averageSpeed"), "elev_gain": a.get("elevationGain"),
        "avg_cadence": a.get("averageRunningCadenceInStepsPerMinute"),
        "calories": a.get("calories"), "vo2max": a.get("vO2MaxValue"),
    }
    db.merge_activity(conn, act, None)
    return act["id"]


def _num(v: Any) -> float | None:
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _path(rec: dict, *path: str) -> Any:
    for k in path:
        if not isinstance(rec, dict):
            return None
        rec = rec.get(k)
    return rec


def parse_daily_summary(conn, rec: dict) -> None:
    """v2 daily summary: values are nested (heartRate.restingValue, stress.avgLevel, ...)."""
    d = _date_of(rec)
    if not d:
        return
    stress = _num(_path(rec, "stress", "avgLevel")) or _num(find(rec, "averageStressLevel", "avgStressLevel"))
    db.upsert_daily(conn, {
        "date": d,
        "resting_hr": _num(_path(rec, "heartRate", "restingValue")) or _num(find(rec, "restingHeartRate", "restingHeartRateValue")),
        "avg_stress": stress if stress is not None and stress >= 0 else None,
        "bb_max": _num(_path(rec, "bodyBattery", "maxValue")) or _num(find(rec, "bodyBatteryHighestValue")),
        "bb_min": _num(_path(rec, "bodyBattery", "minValue")) or _num(find(rec, "bodyBatteryLowestValue")),
        "steps": _num(_path(rec, "movement", "steps", "value")) or _num(find(rec, "totalSteps")),
        # 0 is a real value here, so no `or` fallbacks
        "im_moderate": _num(_path(rec, "intensityMinutes", "moderate")),
        "im_vigorous": _num(_path(rec, "intensityMinutes", "vigorous")),
    })


def parse_stress(conn, rec: dict) -> None:
    d = _date_of(rec)
    v = find(rec, "overallStressLevel", "averageStressLevel", "avgStressLevel")
    if d and isinstance(v, (int, float)) and v >= 0:
        db.upsert_daily(conn, {"date": d, "avg_stress": v})


def parse_body_battery(conn, rec: dict) -> None:
    d = _date_of(rec)
    if not d:
        return
    levels = []
    for row in rec.get("bodyBatteryValuesArray") or rec.get("bodyBatteryValues") or []:
        if isinstance(row, (list, tuple)):
            nums = [x for x in row[1:] if isinstance(x, (int, float)) and 0 <= x <= 100]
            if nums:
                levels.append(nums[-1] if len(row) > 2 else nums[0])
        elif isinstance(row, dict):
            v = find(row, "bodyBatteryLevel", "value", "level")
            if isinstance(v, (int, float)):
                levels.append(v)
    hi = find(rec, "bodyBatteryHighestValue", "highestBodyBattery") or (max(levels) if levels else None)
    lo = find(rec, "bodyBatteryLowestValue", "lowestBodyBattery") or (min(levels) if levels else None)
    if hi is not None:
        db.upsert_daily(conn, {"date": d, "bb_max": hi, "bb_min": lo})


def parse_sleep(conn, rec: dict) -> None:
    d = _date_of(rec)
    if not d:
        return
    secs = find(rec, "sleepTimeSeconds", "totalSleepSeconds", "sleepDurationInSeconds")
    if not secs:
        stages = [find(rec, k) for k in ("deepSleepSeconds", "lightSleepSeconds", "remSleepSeconds")]
        secs = sum(s for s in stages if isinstance(s, (int, float))) or None
    start = _local_from_ms(find(rec, "sleepStartTimestampLocal", "sleepStartLocal"))
    end = _local_from_ms(find(rec, "sleepEndTimestampLocal", "sleepEndLocal"))
    score = find(rec, "overallSleepScore", "sleepScore")
    if isinstance(score, dict):
        score = score.get("value")
    if score is None:
        sc = find(rec, "sleepScores")
        score = find(sc, "value") if isinstance(sc, dict) and isinstance(sc.get("overall"), dict) else None
    rhr = find(rec, "restingHeartRate")
    db.upsert_daily(conn, {"date": d, "sleep_s": secs, "sleep_start": start, "sleep_end": end,
                           "sleep_score": score if isinstance(score, (int, float)) else None,
                           "resting_hr": rhr if isinstance(rhr, (int, float)) else None})


def parse_vo2(conn, rec: dict) -> None:
    gen = rec.get("generic") if isinstance(rec.get("generic"), dict) else rec
    d = _date_of(gen) or _date_of(rec)
    v = find(gen, "vo2MaxPreciseValue", "vo2MaxValue", "vo2Max")
    if d and isinstance(v, (int, float)) and 15 <= v <= 95:
        db.upsert_daily(conn, {"date": d, "vo2max": round(float(v), 1)})


DAILY_SETS: list[tuple[str, str, Callable[[date, date], tuple[str, dict | None]], Callable]] = [
    ("daily_summaries", "Daily summaries", lambda a, b: ("/usersummary-service/v2/dailysummaries", {"startDate": a.isoformat(), "endDate": b.isoformat()}), parse_daily_summary),
    ("stress", "Stress", lambda a, b: (f"/usersummary-service/stats/stress/daily/{a.isoformat()}/{b.isoformat()}", None), parse_stress),
    ("body_battery", "Body Battery", lambda a, b: ("/wellness-service/wellness/bodyBattery/reports/daily", {"startDate": a.isoformat(), "endDate": b.isoformat()}), parse_body_battery),
    ("sleep", "Sleep", lambda a, b: ("/sleep-service/sleep/dailySleepSummariesByDate", {"startDate": a.isoformat(), "endDate": b.isoformat()}), parse_sleep),
    ("vo2max", "VO2max", lambda a, b: (f"/metrics-service/metrics/maxmet/daily/{a.isoformat()}/{b.isoformat()}", None), parse_vo2),
]
PARSERS: dict[str, Callable] = {k: p for k, _, _, p in DAILY_SETS} | {"activities": parse_activity}


def ingest(conn, kind: str, resp: Any, store_raw: bool = True) -> int:
    if store_raw:
        _store_raw(conn, kind, resp)
    n = 0
    for rec in records(resp):
        try:
            PARSERS[kind](conn, rec)
            n += 1
        except Exception:
            pass
    return n


def reparse_all(conn) -> int:
    n = 0
    for r in conn.execute("SELECT summary_type, payload FROM raw_events ORDER BY id").fetchall():
        if r["summary_type"] in PARSERS:
            n += ingest(conn, r["summary_type"], json.loads(r["payload"]), store_raw=False)
    db.bump_version(conn)
    return n


# ---------------------------------------------------------------- sync job
_job_lock = threading.Lock()
_progress: dict[str, Any] = {"running": False}


def progress() -> dict[str, Any]:
    return dict(_progress)


def _chunks(start: date, end: date, days: int) -> Iterable[tuple[date, date]]:
    a = start
    while a <= end:
        b = min(end, a + timedelta(days=days - 1))
        yield a, b
        a = b + timedelta(days=1)


def _fetch_range(cl: Client, conn, kind: str, path_fn, start: date, end: date, log) -> int:
    """Fetch a date range in chunks; halve the chunk on HTTP 400 (range too long)."""
    n, size, a = 0, CHUNK_DAYS, start
    while a <= end:
        b = min(end, a + timedelta(days=size - 1))
        path, params = path_fn(a, b)
        try:
            resp = cl.get(path, params)
        except GarminError as e:
            if e.status == 400 and size > 1:
                size = max(1, size // 2)
                continue
            if e.status in (403, 404):
                log(f"{kind}: not available ({e.status}); skipping")
                return n
            raise
        n += ingest(conn, kind, resp)
        conn.commit()
        a = b + timedelta(days=1)
        _progress.update(detail=f"{kind} through {b.isoformat()}")
    return n


def sync(conn, full: bool = False, with_files: bool = True, log: Callable = print) -> dict[str, Any]:
    cl = Client(conn)
    last = db.kv_get(conn, "garmin_synced_through")
    since = None if (full or not last) else (date.fromisoformat(last) - timedelta(days=3))
    today = date.today()
    counts: dict[str, int] = {}

    # 1) activity list (newest first, paginated)
    _progress.update(phase="Activity list", done=0, total=None)
    ids, start = [], 0
    while True:
        params = {"start": start, "limit": 100}
        if since:
            params |= {"startDate": since.isoformat(), "endDate": today.isoformat()}
        page = cl.get("/activitylist-service/activities/search/activities", params)
        recs = records(page)
        if not recs:
            break
        _store_raw(conn, "activities", recs)
        for a in recs:
            aid = parse_activity(conn, a)
            if aid:
                ids.append(aid)
        conn.commit()
        start += len(recs)
        _progress.update(detail=f"{start} activities listed")
        if len(recs) < 100:
            break
    counts["activities"] = len(ids)

    # 2) original FIT files -> second-by-second streams
    if with_files:
        from . import fit as fit_mod

        no_file = set(db.kv_get(conn, "garmin_no_file", []) or [])
        need = [r["id"] for r in conn.execute(
            "SELECT a.id FROM activities a LEFT JOIN streams s ON s.activity_id=a.id "
            "WHERE a.source='garmin' AND s.activity_id IS NULL ORDER BY a.start_time DESC") if r["id"] not in no_file]
        _progress.update(phase="Activity files", done=0, total=len(need))
        got = 0
        for i, aid in enumerate(need):
            try:
                path = f"/download-service/files/activity/{aid[2:]}"
                try:
                    blob = cl.get(path, accept="application/zip, application/x-zip-compressed, application/octet-stream")
                except GarminError as e:
                    if e.status != 406:
                        raise
                    blob = cl.get(path, accept="*/*")
                fit_blob = blob
                if blob[:2] == b"PK":
                    with zipfile.ZipFile(io.BytesIO(blob)) as z:
                        name = next((n for n in z.namelist() if n.lower().endswith(".fit")), None)
                        fit_blob = z.read(name) if name else None
                parsed = fit_mod.parse_fit(fit_blob) if fit_blob else None
                if parsed:
                    f_act, stream = parsed
                    keep = {k: f_act.get(k) for k in ("vo2max", "elev_gain", "avg_cadence", "max_hr")}
                    db.merge_activity(conn, {"id": aid, **{k: v for k, v in keep.items() if v is not None}}, stream)
                    got += 1
            except GarminError as e:
                log(f"{aid}: {e}")
                if e.status in (401, 403):
                    break
                if e.status in (400, 404):  # no original file (e.g. manual entry): don't retry every sync
                    no_file.add(aid)
            except Exception as e:  # corrupt/unsupported file
                log(f"{aid}: {type(e).__name__}: {e}")
            if i % 10 == 0:
                conn.commit()
            _progress.update(done=i + 1)
        db.kv_set(conn, "garmin_no_file", sorted(no_file))
        conn.commit()
        counts["files"] = got

    # 3) daily health data
    first = conn.execute("SELECT MIN(date) FROM activities").fetchone()[0]
    d_start = since or (date.fromisoformat(first) if first else today - timedelta(days=365))
    for kind, label, path_fn, _ in DAILY_SETS:
        _progress.update(phase=label, done=None, total=None, detail=None)
        try:
            counts[kind] = _fetch_range(cl, conn, kind, path_fn, d_start, today, log)
        except GarminError as e:
            log(f"{label}: {e}")
            counts[kind + "_error"] = 1

    db.kv_set(conn, "garmin_synced_through", today.isoformat())
    db.kv_set(conn, "last_sync", datetime.now().isoformat(timespec="seconds"))
    db.kv_set(conn, "source", "garmin")
    db.bump_version(conn)
    return counts


def start_background_sync(full: bool, on_done: Callable[[], None]) -> bool:
    if not _job_lock.acquire(blocking=False):
        return False

    def run():
        _progress.clear()
        _progress.update(running=True, started=datetime.now().isoformat(timespec="seconds"), phase="Signing in", log=[])

        def log(msg):
            _progress["log"] = (_progress.get("log") or [])[-19:] + [str(msg)[:300]]

        try:
            with db.session() as conn:
                counts = sync(conn, full=full, log=log)
                db.kv_set(conn, "garmin_last_result", {"at": datetime.now().isoformat(timespec="seconds"), "counts": counts})
            _progress.update(phase="Analysing", detail=None, done=None, total=None)
            on_done()
            _progress.update(result=counts)
        except Exception as e:
            _progress.update(error=str(e))
            log(traceback.format_exc(limit=2))
        finally:
            _progress.update(running=False, finished=datetime.now().isoformat(timespec="seconds"))
            _job_lock.release()

    threading.Thread(target=run, daemon=True).start()
    return True


def status(conn) -> dict:
    bt = db.kv_get(conn, "garmin_bearer")
    return {
        "configured": configured(),
        "token_valid_until": datetime.fromtimestamp(bt["exp"]).isoformat(timespec="minutes") if bt else None,
        "synced_through": db.kv_get(conn, "garmin_synced_through"),
        "last_result": db.kv_get(conn, "garmin_last_result"),
        "job": progress(),
        "raw": [dict(r) for r in conn.execute("SELECT summary_type, COUNT(*) n FROM raw_events GROUP BY summary_type")],
    }


# ---------------------------------------------------------------- schema probe (no values)
def _shape(o: Any, depth: int = 0) -> Any:
    if depth > 4:
        return "…"
    if isinstance(o, dict):
        return {k: _shape(v, depth + 1) for k, v in list(o.items())[:60]}
    if isinstance(o, list):
        return [_shape(o[0], depth + 1), f"×{len(o)}"] if o else []
    return type(o).__name__


def probe(conn) -> dict[str, Any]:
    """Fetch one small sample of each data set and return only its structure (keys + types)."""
    cl = Client(conn)
    end = date.today() - timedelta(days=1)
    start = end - timedelta(days=2)
    out: dict[str, Any] = {}
    try:
        acts = cl.get("/activitylist-service/activities/search/activities", {"start": 0, "limit": 1})
        out["activities"] = _shape(acts)
    except GarminError as e:
        out["activities"] = str(e)
    for kind, _, path_fn, _ in DAILY_SETS:
        path, params = path_fn(start, end)
        try:
            out[kind] = _shape(cl.get(path, params))
        except GarminError as e:
            out[kind] = str(e)
    return out
