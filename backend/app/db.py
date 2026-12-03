"""SQLite storage. Plain stdlib so the analytics core has no heavy dependencies."""
from __future__ import annotations

import json
import os
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

DATA_DIR = Path(os.environ.get("PACELAB_DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
DB_PATH = Path(os.environ.get("PACELAB_DB", DATA_DIR / "pacelab.db"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS activities(
    id TEXT PRIMARY KEY,
    source TEXT,
    start_time TEXT,          -- local ISO datetime
    date TEXT,                -- local YYYY-MM-DD
    sport TEXT,               -- running | cycling | walking | other ...
    name TEXT,
    duration_s REAL,
    distance_m REAL,
    avg_hr REAL,
    max_hr REAL,
    avg_speed REAL,
    elev_gain REAL,
    avg_cadence REAL,
    calories REAL,
    vo2max REAL
);
CREATE INDEX IF NOT EXISTS idx_act_date ON activities(date);
CREATE TABLE IF NOT EXISTS streams(activity_id TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS metrics(activity_id TEXT PRIMARY KEY, run_type TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS daily(
    date TEXT PRIMARY KEY,
    resting_hr REAL,
    sleep_s REAL,
    sleep_start TEXT,         -- local ISO datetime
    sleep_end TEXT,
    sleep_score REAL,
    avg_stress REAL,
    bb_max REAL,
    bb_min REAL,
    steps REAL,
    vo2max REAL,
    im_moderate REAL,         -- Garmin intensity minutes
    im_vigorous REAL
);
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS raw_events(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at TEXT, summary_type TEXT, payload TEXT, error TEXT
);
"""

ACTIVITY_COLS = [
    "id", "source", "start_time", "date", "sport", "name", "duration_s", "distance_m",
    "avg_hr", "max_hr", "avg_speed", "elev_gain", "avg_cadence", "calories", "vo2max",
]
DAILY_COLS = [
    "date", "resting_hr", "sleep_s", "sleep_start", "sleep_end", "sleep_score",
    "avg_stress", "bb_max", "bb_min", "steps", "vo2max", "im_moderate", "im_vigorous",
]
_MIGRATIONS = {"daily": [("im_moderate", "REAL"), ("im_vigorous", "REAL")]}

_lock = threading.RLock()


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    for table, cols in _MIGRATIONS.items():
        have = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
        for name, typ in cols:
            if name not in have:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {typ}")
    return conn


@contextmanager
def session() -> Iterator[sqlite3.Connection]:
    with _lock:
        conn = connect()
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()


def upsert_activity(conn: sqlite3.Connection, act: dict[str, Any], stream: dict | None) -> None:
    vals = [act.get(c) for c in ACTIVITY_COLS]
    conn.execute(
        f"INSERT OR REPLACE INTO activities({','.join(ACTIVITY_COLS)}) VALUES({','.join('?' * len(vals))})",
        vals,
    )
    conn.execute("DELETE FROM metrics WHERE activity_id=?", (act["id"],))
    if stream is not None:
        conn.execute(
            "INSERT OR REPLACE INTO streams(activity_id, data) VALUES(?, ?)",
            (act["id"], json.dumps(stream, separators=(",", ":"))),
        )


def upsert_daily(conn: sqlite3.Connection, row: dict[str, Any]) -> None:
    """Merge: only non-null fields overwrite what is stored."""
    existing = conn.execute("SELECT * FROM daily WHERE date=?", (row["date"],)).fetchone()
    merged = dict(existing) if existing else {c: None for c in DAILY_COLS}
    for c in DAILY_COLS:
        if row.get(c) is not None:
            merged[c] = row[c]
    conn.execute(
        f"INSERT OR REPLACE INTO daily({','.join(DAILY_COLS)}) VALUES({','.join('?' * len(DAILY_COLS))})",
        [merged[c] for c in DAILY_COLS],
    )


def kv_get(conn: sqlite3.Connection, key: str, default: Any = None) -> Any:
    row = conn.execute("SELECT value FROM kv WHERE key=?", (key,)).fetchone()
    return json.loads(row["value"]) if row else default


def kv_set(conn: sqlite3.Connection, key: str, value: Any) -> None:
    conn.execute("INSERT OR REPLACE INTO kv(key, value) VALUES(?, ?)", (key, json.dumps(value)))


def bump_version(conn: sqlite3.Connection) -> int:
    v = int(kv_get(conn, "data_version", 0)) + 1
    kv_set(conn, "data_version", v)
    return v


def merge_activity(conn: sqlite3.Connection, act: dict[str, Any], stream: dict | None) -> None:
    """Upsert keeping existing non-null fields that the new record lacks."""
    row = conn.execute("SELECT * FROM activities WHERE id=?", (act["id"],)).fetchone()
    if row:
        merged = dict(row)
        merged.update({k: v for k, v in act.items() if v is not None})
        act = merged
    upsert_activity(conn, act, stream)


def clear_all(conn: sqlite3.Connection) -> None:
    for t in ("activities", "streams", "metrics", "daily"):
        conn.execute(f"DELETE FROM {t}")
