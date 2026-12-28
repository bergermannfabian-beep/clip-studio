"""Kleine SQLite-Schicht. Jeder Datensatz ist ein JSON-Dokument."""
import json
import sqlite3
import threading
import time

from settings import DATA

_lock = threading.RLock()
_con = sqlite3.connect(DATA / "studio.db", check_same_thread=False)
_con.execute("PRAGMA journal_mode=WAL")
_con.executescript(
    """
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, created REAL, doc TEXT);
    CREATE TABLE IF NOT EXISTS clips(id TEXT PRIMARY KEY, project TEXT, doc TEXT);
    CREATE TABLE IF NOT EXISTS channels(id TEXT PRIMARY KEY, created REAL, doc TEXT);
    CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY, doc TEXT);
    CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, doc TEXT);
    CREATE INDEX IF NOT EXISTS clips_project ON clips(project);
    """
)


def insert_project(doc: dict) -> None:
    with _lock, _con:
        _con.execute("INSERT INTO projects VALUES(?,?,?)", (doc["id"], time.time(), json.dumps(doc)))


def insert_clip(doc: dict) -> None:
    with _lock, _con:
        _con.execute("INSERT INTO clips VALUES(?,?,?)", (doc["id"], doc["projectId"], json.dumps(doc)))


def insert_channel(doc: dict) -> None:
    with _lock, _con:
        _con.execute("INSERT INTO channels VALUES(?,?,?)", (doc["id"], time.time(), json.dumps(doc)))


def channels() -> list[dict]:
    with _lock:
        return [json.loads(r[0]) for r in _con.execute("SELECT doc FROM channels ORDER BY created DESC").fetchall()]


def delete_channel(key: str) -> None:
    with _lock, _con:
        _con.execute("DELETE FROM channels WHERE id=?", (key,))


def insert_post(doc: dict) -> None:
    with _lock, _con:
        _con.execute("INSERT INTO posts VALUES(?,?)", (doc["id"], json.dumps(doc)))


def posts() -> list[dict]:
    with _lock:
        return [json.loads(r[0]) for r in _con.execute("SELECT doc FROM posts").fetchall()]


def delete_post(key: str) -> None:
    with _lock, _con:
        _con.execute("DELETE FROM posts WHERE id=?", (key,))


def put_note(key: str, doc: dict) -> None:
    with _lock, _con:
        _con.execute("INSERT OR REPLACE INTO notes VALUES(?,?)", (key, json.dumps(doc)))


def get(table: str, key: str) -> dict | None:
    with _lock:
        row = _con.execute(f"SELECT doc FROM {table} WHERE id=?", (key,)).fetchone()
    return json.loads(row[0]) if row else None


def update(table: str, key: str, **changes) -> dict | None:
    with _lock, _con:
        doc = get(table, key)
        if doc is None:
            return None
        doc.update(changes)
        _con.execute(f"UPDATE {table} SET doc=? WHERE id=?", (json.dumps(doc), key))
        return doc


def projects() -> list[dict]:
    with _lock:
        rows = _con.execute("SELECT doc, created FROM projects ORDER BY created DESC").fetchall()
    return [{**json.loads(d), "created": c} for d, c in rows]


def clips(project: str) -> list[dict]:
    with _lock:
        rows = _con.execute("SELECT doc FROM clips WHERE project=?", (project,)).fetchall()
    return sorted((json.loads(r[0]) for r in rows), key=lambda c: -c["score"])


def all_clips() -> list[dict]:
    with _lock:
        return [json.loads(r[0]) for r in _con.execute("SELECT doc FROM clips").fetchall()]


def delete_clips(project: str) -> None:
    with _lock, _con:
        _con.execute("DELETE FROM clips WHERE project=?", (project,))


def delete_project(project: str) -> None:
    with _lock, _con:
        _con.execute("DELETE FROM clips WHERE project=?", (project,))
        _con.execute("DELETE FROM projects WHERE id=?", (project,))
