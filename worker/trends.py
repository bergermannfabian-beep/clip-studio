"""Top-Clips aus dem deutschsprachigen Twitch, auch von kleinen Kanälen. Nutzt die offizielle Twitch-Schnittstelle.

Twitch kennt keine Suche „alle Clips auf Deutsch“. Deshalb sammelt die App deutschsprachige Streamer, die gerade live sind,
merkt sie sich dauerhaft und fragt dann die Clips jedes Kanals ab. Mit jeder Suche wird die Liste vollständiger.
"""
import json
import os
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import httpx

import db
import jobs
import rights
from settings import DATA, UserError

API = "https://api.twitch.tv/helix"
AUTH = "https://id.twitch.tv/oauth2/token"
KEYS = DATA / "twitch.json"
PAGES = 30          # höchstens 3.000 Live-Kanäle pro Suche
SMALL, LARGE = 100, 1000  # Zuschauer
QUOTA = {"large": 250, "medium": 350, "small": 600}  # so viele Kanäle werden je Größe abgefragt
DEFAULTS = {"hours": 24, "size": "mix", "count": 30, "auto": False, "autoLoad": False}
_lock = threading.Lock()


# ---------- Zugang ----------

def load_keys() -> None:
    if KEYS.exists():
        for name, value in json.loads(KEYS.read_text("utf-8")).items():
            os.environ[name] = value


def _token(client: str, secret: str) -> str:
    try:
        reply = httpx.post(AUTH, timeout=20, data={"client_id": client, "client_secret": secret, "grant_type": "client_credentials"})
    except httpx.HTTPError as error:
        raise UserError("Twitch ist nicht erreichbar. Prüfe dein Internet.") from error
    if reply.status_code != 200:
        raise UserError("Twitch kennt diese Zugangsdaten nicht. Prüfe Client-ID und Client-Geheimnis.")
    return reply.json()["access_token"]


def save_keys(client: str, secret: str) -> None:
    _token(client, secret)
    temp = KEYS.with_suffix(".tmp")
    with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as file:
        json.dump({"TWITCH_CLIENT_ID": client, "TWITCH_CLIENT_SECRET": secret}, file)
    temp.replace(KEYS)
    load_keys()


def ready() -> bool:
    return bool(os.getenv("TWITCH_CLIENT_ID") and os.getenv("TWITCH_CLIENT_SECRET"))


# ---------- Suche ----------

def _get(api: httpx.Client, path: str, params) -> dict:
    for attempt in range(5):
        try:
            reply = api.get(path, params=params)
        except httpx.HTTPError:
            time.sleep(1 + attempt)
            continue
        if reply.status_code == 429:  # Limit erreicht: warten, bis Twitch es zurücksetzt
            wait = float(reply.headers.get("ratelimit-reset", time.time() + 5)) - time.time()
            time.sleep(min(60, max(1, wait)))
            continue
        if reply.status_code >= 500:
            time.sleep(1 + attempt)
            continue
        if reply.status_code >= 400:
            raise UserError(f"Twitch hat die Anfrage abgelehnt (Fehler {reply.status_code}).")
        return reply.json()
    raise UserError("Twitch antwortet gerade nicht. Versuche es später noch einmal.")


def _streamers(api: httpx.Client, language: str, tell) -> dict:
    """Aktuell live plus alle früher gefundenen. Gemerkt wird die höchste gesehene Zuschauerzahl der letzten Zeit."""
    pool = (db.get("notes", f"streamers-{language}") or {}).get("all", {})
    now, cursor = time.time(), None
    for page in range(PAGES):
        params = {"language": language, "first": 100, **({"after": cursor} if cursor else {})}
        data = _get(api, "/streams", params)
        for s in data["data"]:
            old = pool.get(s["user_id"], {})
            pool[s["user_id"]] = {"login": s["user_login"], "name": s["user_name"], "seen": now,
                                  "viewers": max(s["viewer_count"], round(old.get("viewers", 0) * 0.9))}
        tell(f"{len(pool)} deutschsprachige Streamer gefunden", 0.2 * (page + 1) / PAGES)
        cursor = data.get("pagination", {}).get("cursor")
        if not cursor:
            break
    pool = {k: v for k, v in pool.items() if now - v["seen"] < 60 * 86400}
    db.put_note(f"streamers-{language}", {"all": pool})
    return pool


def group(viewers: int) -> str:
    return "large" if viewers >= LARGE else "medium" if viewers >= SMALL else "small"


def _pick(pool: dict, size: str) -> list[tuple[str, dict]]:
    """Wählt Kanäle aus. Bei kleinen zur Hälfte zufällig, damit nicht immer dieselben drankommen."""
    wanted = ["large", "medium", "small"] if size == "mix" else [size]
    chosen = []
    for name in wanted:
        items = sorted(((k, v) for k, v in pool.items() if group(v["viewers"]) == name), key=lambda i: -i[1]["viewers"])
        limit = QUOTA[name] * (2 if size != "mix" else 1)
        if len(items) > limit:
            rest = items[limit // 2:]
            items = items[: limit // 2] + random.sample(rest, limit - limit // 2)
        chosen += items
    return chosen


def rank(clips: list[dict], size: str, count: int) -> list[dict]:
    """Beste zuerst, höchstens zwei Clips pro Streamer. Gemischt: abwechselnd groß, mittel, klein."""
    clips = sorted(clips, key=lambda c: -c["views"])
    per: dict[str, int] = {}
    fair = []
    for clip in clips:
        per[clip["login"]] = per.get(clip["login"], 0) + 1
        if per[clip["login"]] <= 2:
            fair.append(clip)
    if size != "mix":
        return fair[:count]
    lanes = [[c for c in fair if c["size"] == name] for name in ("large", "medium", "small")]
    mixed = []
    while any(lanes) and len(mixed) < count:
        for lane in lanes:
            if lane:
                mixed.append(lane.pop(0))
    return mixed[:count]


def search(hours: int, size: str, count: int, tell, language: str = "de") -> tuple[list[dict], int]:
    if not ready():
        raise UserError("Für diese Suche fehlt noch der kostenlose Twitch-Zugang.")
    client = os.environ["TWITCH_CLIENT_ID"]
    headers = {"Client-Id": client, "Authorization": f"Bearer {_token(client, os.environ['TWITCH_CLIENT_SECRET'])}"}
    begin = datetime.fromtimestamp(time.time() - hours * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    end = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with httpx.Client(base_url=API, headers=headers, timeout=20) as api:
        people = _pick(_streamers(api, language, tell), size)
        done, found, lock = 0, [], threading.Lock()

        def look(item) -> None:
            nonlocal done
            key, person = item
            data = _get(api, "/clips", {"broadcaster_id": key, "started_at": begin, "ended_at": end, "first": 5})["data"]
            with lock:
                done += 1
                for c in data:
                    found.append({"id": c["id"], "url": c["url"], "title": c["title"], "views": c["view_count"], "duration": c["duration"],
                                  "at": datetime.fromisoformat(c["created_at"].replace("Z", "+00:00")).timestamp(),
                                  "thumbnail": c["thumbnail_url"], "login": person["login"], "name": person["name"],
                                  "viewers": person["viewers"], "size": group(person["viewers"])})
                if done % 10 == 0:
                    tell(f"Clips von {done} von {len(people)} Streamern durchsucht", 0.2 + 0.8 * done / len(people))
        with ThreadPoolExecutor(6) as threads:
            list(threads.map(look, people))
    return rank(found, size, count), len(people)


# ---------- Ablauf ----------

def settings() -> dict:
    return {**DEFAULTS, **(db.get("notes", "trend-settings") or {})}


def state() -> dict:
    last = db.get("notes", "trends") or {"clips": [], "running": False, "at": None, "error": None, "step": "", "progress": 0}
    loaded = {c.get("twitchId") for c in db.all_clips()}
    clips = []
    for clip in last["clips"]:
        channel = db.get("channels", f"twitch:{clip['login']}")
        clips.append({**clip, "rights": rights.status(channel), "loaded": clip["id"] in loaded})
    return {**last, "clips": clips, "ready": ready(), "settings": settings()}


def start(options: dict, auto: bool = False) -> None:
    with _lock:
        last = db.get("notes", "trends") or {}
        if last.get("running"):
            raise UserError("Die Suche läuft bereits.")
        db.put_note("trends", {"clips": last.get("clips", []), "running": True, "at": last.get("at"), "error": None,
                               "step": "Streamer werden gesucht", "progress": 0, "hours": options["hours"]})
    threading.Thread(target=_run, args=(options, auto), daemon=True).start()


def _run(options: dict, auto: bool) -> None:
    before = db.get("notes", "trends")
    last = [0.0]

    def tell(step: str, progress: float) -> None:
        if time.time() - last[0] > 0.7:
            last[0] = time.time()
            db.put_note("trends", {**before, "step": step, "progress": round(progress, 2)})
    try:
        clips, checked = search(options["hours"], options["size"], options["count"], tell)
        db.put_note("trends", {**before, "clips": clips, "running": False, "at": time.time(), "checked": checked,
                               "error": None if clips else "In diesem Zeitraum wurden keine Clips gefunden."})
        if auto and options["autoLoad"]:
            load([c["id"] for c in clips])
    except Exception as error:
        text = str(error) if isinstance(error, UserError) else f"Unerwarteter Fehler: {error}"
        db.put_note("trends", {**before, "running": False, "error": text})


def load(ids: list[str]) -> list[dict]:
    """Lädt ausgewählte Clips. Nur von freigegebenen Kanälen, alles andere bleibt liegen."""
    groups: dict[str, list] = {}
    for clip in state()["clips"]:
        if clip["id"] in ids and clip["rights"] == "green" and not clip["loaded"]:
            groups.setdefault(clip["login"], []).append(clip)
    made = []
    for login, clips in groups.items():
        channel = db.get("channels", f"twitch:{login}")
        entries = [{k: c[k] for k in ("id", "url", "title", "views", "at", "duration")} for c in clips]
        doc = jobs.new_project("url", f"Top-Clips von {channel['name']}", {
            "mode": "clips", "hours": 168, "count": len(entries), "order": "views", "entries": entries}, url=channel["url"])
        made.append(jobs.start({**doc, "channelId": channel["id"], "channel": channel["name"]}))
    return made


def tick() -> None:
    """Tägliche Suche, falls eingeschaltet."""
    options = settings()
    last = db.get("notes", "trends") or {}
    if options["auto"] and ready() and not last.get("running") and time.time() - max(last.get("at") or 0, options.get("tried", 0)) > 24 * 3600:
        db.put_note("trend-settings", {**options, "tried": time.time()})
        start(options, auto=True)


def boot() -> None:
    load_keys()
    last = db.get("notes", "trends")
    if last and last["running"]:
        db.put_note("trends", {**last, "running": False, "error": "Die Suche wurde unterbrochen."})
