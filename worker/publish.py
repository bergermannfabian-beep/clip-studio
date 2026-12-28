"""Planer und Uploads.

YouTube: Das Video wird sofort privat hochgeladen, YouTube schaltet es zur geplanten Zeit selbst frei.
TikTok: Zur geplanten Zeit landet das Video als Entwurf im TikTok-Postfach. Gepostet wird es dort von Hand.
"""
import base64
import hashlib
import json
import os
import secrets
import threading
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode

import httpx

import db
import rights
from settings import DATA, EXPORTS, PORT, UserError

TOKENS = DATA / "tokens.json"
GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
YT = "https://www.googleapis.com"
TIKTOK_AUTH = "https://www.tiktok.com/v2/auth/authorize/"
TIKTOK = "https://open.tiktokapis.com"
PLATFORMS = {"youtube": "YouTube", "tiktok": "TikTok"}
KEYS = {"youtube": ("YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"), "tiktok": ("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET")}
DEFAULTS = {"times": ["12:00", "18:00"], "weekdays": [0, 1, 2, 3, 4, 5, 6], "platforms": ["youtube"],
            "autopilot": False, "category": "20", "madeForKids": False}
OPEN = ("draft", "planned", "uploading")
TIKTOK_LIMIT = 5  # unbearbeitete Entwürfe in 24 Stunden

_pending: dict[str, dict] = {}
_file = threading.RLock()
_plan = threading.RLock()


class Later(Exception):
    """Vorübergehendes Problem, der Upload wird später fortgesetzt."""


# ---------- Konten ----------

def _tokens() -> dict:
    with _file:
        return json.loads(TOKENS.read_text("utf-8")) if TOKENS.exists() else {}


def _store(platform: str, value: dict | None) -> None:
    with _file:
        book = _tokens()
        book.pop(platform, None)
        if value:
            book[platform] = value
        temp = TOKENS.with_suffix(".tmp")
        with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as file:
            json.dump(book, file)
        temp.replace(TOKENS)


def accounts() -> dict:
    book = _tokens()
    return {p: {"configured": all(os.getenv(k) for k in KEYS[p]), "connected": p in book,
                "name": book.get(p, {}).get("name")} for p in PLATFORMS}


def _redirect(platform: str) -> str:
    return f"http://127.0.0.1:{PORT}/oauth/{platform}/"


def connect(platform: str, back: str) -> str:
    client, secret = (os.getenv(k) for k in KEYS[platform])
    if not client or not secret:
        raise UserError(f"Trage zuerst {KEYS[platform][0]} und {KEYS[platform][1]} in die Datei .env ein (siehe README).")
    verifier, state = secrets.token_urlsafe(64)[:86], secrets.token_urlsafe(24)
    _pending[state] = {"platform": platform, "verifier": verifier, "back": back, "at": time.time()}
    digest = hashlib.sha256(verifier.encode())
    common = {"response_type": "code", "redirect_uri": _redirect(platform), "state": state, "code_challenge_method": "S256"}
    if platform == "youtube":
        challenge = base64.urlsafe_b64encode(digest.digest()).rstrip(b"=").decode()
        return GOOGLE_AUTH + "?" + urlencode({
            **common, "client_id": client, "code_challenge": challenge, "access_type": "offline", "prompt": "consent",
            "scope": "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"})
    # TikTok verlangt für Desktop-Apps den Hash als Hex
    return TIKTOK_AUTH + "?" + urlencode({**common, "client_key": client, "code_challenge": digest.hexdigest(),
                                          "scope": "user.info.basic,video.upload"})


def callback(platform: str, state: str, code: str | None, error: str | None) -> str:
    """Schließt die Anmeldung ab und gibt die Adresse zurück, zu der der Browser springt."""
    ticket = _pending.pop(state, None)
    if not ticket or ticket["platform"] != platform or time.time() - ticket["at"] > 900:
        raise UserError("Die Anmeldung ist abgelaufen. Starte sie im Planer noch einmal.")
    if error or not code:
        return ticket["back"] + "?" + urlencode({"fehler": f"{PLATFORMS[platform]} wurde nicht verbunden."})
    try:
        token = _exchange(platform, {"grant_type": "authorization_code", "code": code, "code_verifier": ticket["verifier"],
                                     "redirect_uri": _redirect(platform)})
        if not token.get("refresh_token"):
            raise UserError("Es kam keine dauerhafte Freigabe zurück. Verbinde das Konto noch einmal.")
        needed = "youtube.upload" if platform == "youtube" else "video.upload"
        if needed not in token.get("scope", ""):
            raise UserError("Die Upload-Berechtigung fehlt. Verbinde neu und lass dabei alle Häkchen gesetzt.")
        token["name"] = _name(platform, token["access_token"])
        _store(platform, token)
    except (UserError, Later) as problem:
        return ticket["back"] + "?" + urlencode({"fehler": str(problem)})
    return ticket["back"]


def _exchange(platform: str, form: dict) -> dict:
    client, secret = (os.getenv(k) or "" for k in KEYS[platform])
    if platform == "youtube":
        url, form = GOOGLE_TOKEN, {**form, "client_id": client, "client_secret": secret}
    else:
        url, form = f"{TIKTOK}/v2/oauth/token/", {**form, "client_key": client, "client_secret": secret}
    try:
        reply = httpx.post(url, data=form, timeout=30)
    except httpx.HTTPError as error:
        raise Later(f"{PLATFORMS[platform]} ist nicht erreichbar.") from error
    if reply.status_code >= 500 or reply.status_code == 429:
        raise Later(f"{PLATFORMS[platform]} antwortet gerade nicht.")
    body = reply.json()
    if reply.status_code >= 400 or body.get("error"):
        reason = body.get("error_description") or body.get("error") or reply.status_code
        if form["grant_type"] == "refresh_token":
            raise UserError(f"Die Freigabe für {PLATFORMS[platform]} ist abgelaufen. Verbinde das Konto neu.")
        raise UserError(f"{PLATFORMS[platform]} hat die Anmeldung abgelehnt: {reason}")
    return {**body, "expires": time.time() + int(body.get("expires_in", 3600)) - 120}


def _access(platform: str) -> str:
    with _file:
        token = _tokens().get(platform)
        if not token:
            raise UserError(f"{PLATFORMS[platform]} ist nicht verbunden.")
        if token["expires"] < time.time():
            fresh = _exchange(platform, {"grant_type": "refresh_token", "refresh_token": token["refresh_token"]})
            token = {**token, **fresh}  # TikTok tauscht auch den Refresh-Token aus
            _store(platform, token)
        return token["access_token"]


def _name(platform: str, access: str) -> str:
    head = {"Authorization": f"Bearer {access}"}
    if platform == "youtube":
        items = _call("youtube", "GET", f"{YT}/youtube/v3/channels", params={"part": "snippet", "mine": "true"},
                      headers=head).json().get("items")
        if not items:
            raise UserError("Zu diesem Google-Konto gibt es keinen YouTube-Kanal.")
        return items[0]["snippet"]["title"]
    data = _call("tiktok", "GET", f"{TIKTOK}/v2/user/info/", params={"fields": "display_name"}, headers=head).json()
    return data["data"]["user"]["display_name"]


def disconnect(platform: str) -> None:
    token = _tokens().get(platform)
    if token:
        try:  # Zugriff auch beim Anbieter widerrufen
            if platform == "youtube":
                httpx.post("https://oauth2.googleapis.com/revoke", data={"token": token["refresh_token"]}, timeout=15)
            else:
                httpx.post(f"{TIKTOK}/v2/oauth/revoke/", timeout=15, data={
                    "client_key": os.getenv(KEYS[platform][0]), "client_secret": os.getenv(KEYS[platform][1]),
                    "token": token["access_token"]})
        except httpx.HTTPError:
            pass
    _store(platform, None)


MESSAGES = {
    "quotaExceeded": "Das Tageslimit deines YouTube-API-Projekts ist erreicht.",
    "uploadLimitExceeded": "YouTube nimmt heute keine weiteren Uploads für diesen Kanal an.",
    "youtubeSignupRequired": "Zu diesem Google-Konto gibt es keinen YouTube-Kanal.",
    "accessNotConfigured": "Aktiviere die „YouTube Data API v3“ in deinem Google-Cloud-Projekt.",
    "invalidPublishAt": "Der Termin wurde von YouTube nicht angenommen.",
    "invalidTitle": "Der Titel ist leer oder zu lang.", "invalidDescription": "Die Beschreibung ist ungültig.",
    "spam_risk_too_many_pending_share": "In deinem TikTok-Postfach liegen schon 5 Entwürfe. Poste oder lösche erst einige.",
    "spam_risk_too_many_posts": "TikTok nimmt heute keine weiteren Videos an.",
    "spam_risk_user_banned_from_posting": "Dein TikTok-Konto darf gerade nichts posten.",
    "scope_not_authorized": "Die Upload-Berechtigung fehlt. Verbinde TikTok neu.",
    "access_token_invalid": "Die Freigabe für TikTok ist abgelaufen. Verbinde das Konto neu.",
}


def _call(platform: str, method: str, url: str, **options) -> httpx.Response:
    try:
        reply = httpx.request(method, url, **{"timeout": 60, **options})
    except httpx.HTTPError as error:
        raise Later(f"{PLATFORMS[platform]} ist nicht erreichbar.") from error
    if reply.status_code >= 500 or reply.status_code == 429:
        raise Later(f"{PLATFORMS[platform]} antwortet gerade nicht.")
    if reply.status_code >= 400:
        _refuse(platform, reply)
    return reply


def _refuse(platform: str, reply: httpx.Response) -> None:
    try:
        error = reply.json()["error"]
        code = error["errors"][0]["reason"] if error.get("errors") else str(error.get("code"))
        text = error.get("message", "")
    except (ValueError, KeyError, TypeError):
        code, text = str(reply.status_code), ""
    raise UserError(MESSAGES.get(code) or f"{PLATFORMS[platform]} hat abgelehnt: {text or code}"[:300])


# ---------- Plan ----------

def settings() -> dict:
    return {**DEFAULTS, **(db.get("notes", "publish") or {})}


def _slots(book: dict):
    """Freie Termine ab in 15 Minuten, in der Zeitzone dieses Computers."""
    first = datetime.now() + timedelta(minutes=15)
    for day in range(0, 366):
        date = (first + timedelta(days=day)).date()
        if date.weekday() not in book["weekdays"]:
            continue
        for clock in sorted(set(book["times"])):
            slot = datetime.combine(date, datetime.strptime(clock, "%H:%M").time())
            if slot >= first:
                yield slot.timestamp()


def texts(clip: dict, project: dict) -> dict:
    channel = db.get("channels", project.get("channelId") or "")
    credit = rights.public(channel)["credit"] if channel else ""
    clean = lambda t: t.replace("<", "").replace(">", "").strip()
    link = f"{credit}: {channel['url']}" if credit else ""
    tags = " ".join(clip["hashtags"])
    return {"youtube": {"title": clean(clip["shortsTitle"] or clip["title"])[:100],
                        "description": clean("\n".join(filter(None, [clip["shortsDescription"], link, tags])))[:4900]},
            "tiktok": {"title": "", "description": "\n".join(filter(None, [clip["tiktokCaption"], credit, tags]))[:2200]}}


def allowed(clip: dict) -> dict:
    """Projekt zum Clip, falls er fertig ist und der Kanal grün ist."""
    project = db.get("projects", clip["projectId"])
    if (clip.get("render") or {}).get("status") != "done" or not (EXPORTS / clip["id"] / "clip.mp4").is_file():
        raise UserError("Der Clip ist noch nicht fertig gerendert.")
    if (project["kind"] == "url" or project.get("channelId")) and rights.status(db.get("channels", project.get("channelId") or "")) != "green":
        raise UserError("Der Kanal ist nicht freigegeben. Der Clip wird nicht veröffentlicht.")
    return project


def plan(clip_ids: list[str], platforms: list[str], status: str) -> list[dict]:
    """Verteilt Clips auf die nächsten freien Termine, beste zuerst. Kein Clip doppelt pro Plattform."""
    with _plan:
        book, posts, made = settings(), db.posts(), []
        clips = sorted(filter(None, (db.get("clips", c) for c in clip_ids)), key=lambda c: -c["score"])
        for platform in platforms:
            taken = {round(p["publishAt"] / 60) for p in posts if p["platform"] == platform and p["status"] != "failed"}
            free = (s for s in _slots(book) if round(s / 60) not in taken)
            for clip in clips:
                project = allowed(clip)
                if any(p["clipId"] == clip["id"] and p["platform"] == platform for p in posts):
                    continue
                slot = next(free, None)
                if slot is None:
                    raise UserError("Es gibt keine freien Termine. Wähle mindestens einen Wochentag und eine Uhrzeit.")
                post = {"id": uuid.uuid4().hex[:12], "clipId": clip["id"], "projectId": clip["projectId"],
                        "clipTitle": clip["title"], "platform": platform, "publishAt": slot, "status": status, "error": None,
                        "note": None, "session": None, "remoteId": None, "retryAt": 0, "checkedAt": 0, "sentAt": None,
                        **texts(clip, project)[platform]}
                db.insert_post(post)
                made.append(post)
        return made


def autopilot(cid: str) -> None:
    book = settings()
    ready = [p for p in book["platforms"] if accounts()[p]["connected"]]
    if book["autopilot"] and ready:
        try:
            plan([cid], ready, "planned")
        except UserError:
            pass  # der Clip bleibt fertig und kann von Hand eingeplant werden


# ---------- Upload ----------

def _file_part(path: Path, start: int, length: int):
    with path.open("rb") as file:
        file.seek(start)
        while length > 0 and (chunk := file.read(min(1 << 20, length))):
            length -= len(chunk)
            yield chunk


def _put(url: str, path: Path, start: int, length: int, total: int, headers: dict) -> httpx.Response:
    try:
        return httpx.put(url, content=_file_part(path, start, length), timeout=httpx.Timeout(60, write=300, read=300), headers={
            "Content-Length": str(length), "Content-Type": "video/mp4",
            "Content-Range": f"bytes {start}-{start + length - 1}/{total}", **headers})
    except httpx.HTTPError as error:
        raise Later("Die Verbindung ist abgebrochen.") from error


def _youtube(post: dict, path: Path) -> None:
    size, book = path.stat().st_size, settings()
    auth = {"Authorization": f"Bearer {_access('youtube')}"}
    offset = 0
    if post["session"]:  # nach Abbruch fragen, was schon angekommen ist: verhindert doppelte Videos
        try:
            reply = httpx.put(post["session"], headers={**auth, "Content-Length": "0", "Content-Range": f"bytes */{size}"}, timeout=60)
        except httpx.HTTPError as error:
            raise Later("YouTube ist nicht erreichbar.") from error
        if reply.status_code in (200, 201):
            return _youtube_done(post, reply.json())
        if reply.status_code == 308:
            offset = int(reply.headers["range"].split("-")[1]) + 1 if "range" in reply.headers else 0
        elif reply.status_code in (404, 410):
            post = db.update("posts", post["id"], session=None)
        else:
            raise Later("YouTube antwortet gerade nicht.")
    if not post["session"]:
        future = post["publishAt"] > time.time() + 60
        state: dict = {"privacyStatus": "private" if future else "public", "selfDeclaredMadeForKids": book["madeForKids"]}
        if future:
            state["publishAt"] = datetime.fromtimestamp(post["publishAt"]).astimezone().isoformat(timespec="seconds")
        clip = db.get("clips", post["clipId"]) or {}
        reply = _call("youtube", "POST", f"{YT}/upload/youtube/v3/videos", params={"uploadType": "resumable", "part": "snippet,status"},
                      headers={**auth, "X-Upload-Content-Length": str(size), "X-Upload-Content-Type": "video/mp4"},
                      json={"snippet": {"title": post["title"], "description": post["description"], "categoryId": book["category"],
                                        "tags": [t.lstrip("#") for t in clip.get("hashtags", [])]}, "status": state})
        post = db.update("posts", post["id"], session=reply.headers["location"])
    reply = _put(post["session"], path, offset, size - offset, size, auth)
    if reply.status_code in (200, 201):
        return _youtube_done(post, reply.json())
    if reply.status_code == 308 or reply.status_code >= 500 or reply.status_code in (404, 429):
        raise Later("YouTube hat den Upload unterbrochen.")
    _refuse("youtube", reply)


def _youtube_done(post: dict, video: dict) -> None:
    state = "done" if video.get("status", {}).get("privacyStatus") == "public" else "scheduled"
    db.update("posts", post["id"], status=state, remoteId=video["id"], session=None, sentAt=time.time(), error=None, note=None)


def _tiktok(post: dict, path: Path) -> None:
    recent = [p for p in db.posts() if p["platform"] == "tiktok" and p["status"] == "inbox" and time.time() - p["sentAt"] < 86400]
    if len(recent) >= TIKTOK_LIMIT:
        raise Later("In deinem TikTok-Postfach liegen schon 5 Entwürfe. Der nächste folgt, sobald Platz ist.")
    size = path.stat().st_size
    chunk = 10_000_000 if size >= 10_000_000 else size
    count = size // chunk  # der Rest hängt am letzten Teil
    head = {"Authorization": f"Bearer {_access('tiktok')}"}
    data = _tiktok_json("/v2/post/publish/inbox/video/init/", head, {"source_info": {
        "source": "FILE_UPLOAD", "video_size": size, "chunk_size": chunk, "total_chunk_count": count}})
    for i in range(count):
        length = size - i * chunk if i == count - 1 else chunk
        reply = _put(data["upload_url"], path, i * chunk, length, size, {})
        if reply.status_code not in (200, 201, 206):
            raise Later("TikTok hat den Upload unterbrochen.")
    db.update("posts", post["id"], status="inbox", remoteId=data["publish_id"], sentAt=time.time(), error=None, note=None)


def _tiktok_json(path: str, head: dict, body: dict) -> dict:
    reply = _call("tiktok", "POST", TIKTOK + path, headers={**head, "Content-Type": "application/json; charset=UTF-8"},
                  content=json.dumps(body))
    result = reply.json()
    if result.get("error", {}).get("code") not in (None, "ok"):
        _refuse("tiktok", reply)
    return result["data"]


def _send(post: dict) -> None:
    db.update("posts", post["id"], status="uploading")
    try:
        clip = db.get("clips", post["clipId"])
        if clip is None:
            raise UserError("Der Clip wurde gelöscht.")
        allowed(clip)
        (_youtube if post["platform"] == "youtube" else _tiktok)(post, EXPORTS / clip["id"] / "clip.mp4")
    except Later as problem:
        tries = post.get("tries", 0) + 1
        db.update("posts", post["id"], status="planned", tries=tries, note=str(problem),
                  retryAt=time.time() + min(3600, 30 * 2 ** min(tries, 7)))
    except UserError as problem:
        db.update("posts", post["id"], status="failed", error=str(problem), note=None)
    except Exception as problem:
        db.update("posts", post["id"], status="failed", error=f"Unerwarteter Fehler: {problem}", note=None)


def _follow_up(post: dict) -> None:
    """Fragt nach, ob das Video wirklich veröffentlicht wurde."""
    db.update("posts", post["id"], checkedAt=time.time())
    try:
        head = {"Authorization": f"Bearer {_access(post['platform'])}"}
        if post["platform"] == "youtube":
            items = _call("youtube", "GET", f"{YT}/youtube/v3/videos", params={"part": "status", "id": post["remoteId"]}, headers=head).json()["items"]
            state = items[0]["status"] if items else {}
            if not items:
                db.update("posts", post["id"], status="failed", error="Das Video ist auf YouTube nicht mehr vorhanden.")
            elif state.get("uploadStatus") in ("rejected", "failed"):
                db.update("posts", post["id"], status="failed", error="YouTube hat das Video abgelehnt. Details stehen in YouTube Studio.")
            elif state.get("privacyStatus") == "public":
                db.update("posts", post["id"], status="done", note=None)
            else:
                db.update("posts", post["id"], note="Noch nicht öffentlich. Prüfe das Video in YouTube Studio.")
        else:
            data = _tiktok_json("/v2/post/publish/status/fetch/", head, {"publish_id": post["remoteId"]})
            if data.get("status") == "PUBLISH_COMPLETE":
                db.update("posts", post["id"], status="done")
            elif data.get("status") == "FAILED":
                db.update("posts", post["id"], status="failed", error=f"TikTok meldet einen Fehler: {data.get('fail_reason', 'unbekannt')}")
    except (UserError, Later) as problem:
        db.update("posts", post["id"], note=str(problem))


def tick() -> None:
    now = time.time()
    for post in sorted(db.posts(), key=lambda p: p["publishAt"]):
        if post["status"] == "planned" and post["retryAt"] <= now and (post["platform"] == "youtube" or post["publishAt"] <= now):
            _send(post)
        elif post["status"] == "scheduled" and post["publishAt"] + 120 < now and post["checkedAt"] + 600 < now:
            _follow_up(post)
        elif post["status"] == "inbox" and now - post["sentAt"] < 3 * 86400 and post["checkedAt"] + 600 < now:
            _follow_up(post)


def loop() -> None:
    for post in db.posts():
        if post["status"] == "uploading":
            if post["platform"] == "youtube":
                db.update("posts", post["id"], status="planned", retryAt=0)
            else:
                db.update("posts", post["id"], status="failed", error="Der Upload wurde unterbrochen. Schau in dein TikTok-Postfach, bevor du es erneut versuchst.")
    while True:
        try:
            tick()
        except Exception as error:  # der Planer darf nie stehen bleiben
            print("Planer:", error)
        time.sleep(10)
