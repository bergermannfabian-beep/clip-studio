"""HTTP-API des Workers. Läuft nur lokal; die Website spricht ihn über /api an."""
import json
import os
import re
import shutil
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field

import db
import jobs
import local_ai
import media
import publish
import rights
import trends
import watch
from settings import (ASSETS, CLAUDE_MODEL, EXPORTS, HOST, MAX_CLIP, PORT, PROJECTS, ROOT, TRANSCRIBE_ENGINE, USER_PRESETS,
                      WHISPER_MODEL, UserError, has)


@asynccontextmanager
async def lifespan(_):
    jobs.boot()
    yield
    jobs.shutdown()


app = FastAPI(lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.exception_handler(UserError)
async def user_error(_, error: UserError):
    return JSONResponse({"error": str(error)}, 400)


@app.exception_handler(HTTPException)
async def http_error(_, error: HTTPException):
    return JSONResponse({"error": error.detail}, error.status_code)


def need(doc, what="Eintrag"):
    if doc is None:
        raise HTTPException(404, f"{what} nicht gefunden.")
    return doc


def inside(base: Path, name: str) -> Path:
    path = (base / name).resolve()
    if not path.is_relative_to(base) or not path.is_file():
        raise HTTPException(404, "Datei nicht gefunden.")
    return path


@app.get("/api/health")
def health():
    return {"version": os.getenv("CLIP_VERSION", "dev"), "folder": str(ROOT), "ffmpeg": has("ffmpeg") and has("ffprobe"), "claude": bool(os.getenv("ANTHROPIC_API_KEY")), "localAi": local_ai.installed(),
            "claudeModel": CLAUDE_MODEL, "transcribe": TRANSCRIBE_ENGINE, "whisper": WHISPER_MODEL,
            "twitchApi": bool(os.getenv("TWITCH_CLIENT_ID") and os.getenv("TWITCH_CLIENT_SECRET"))}


@app.get("/api/busy")
def busy():
    """Der Updater wartet, solange hier etwas läuft oder ansteht."""
    working = ("queued", "running")
    return {"busy": any(p["status"] in working for p in db.projects())
            or any((c.get("render") or {}).get("status") in working for c in db.all_clips())
            or any(c["checking"] for c in db.channels()) or bool((db.get("notes", "discover") or {}).get("running"))
            or any(p["status"] == "uploading" for p in db.posts())}


# ---------- Presets und Dateien für den Style ----------

@app.get("/api/presets")
def get_presets():
    return jobs.presets()


@app.put("/api/presets")
def put_presets(book: dict):
    items = book.get("presets")
    sections = {"id", "name", "layout", "captions", "pacing", "brand", "hook", "audio", "export"}
    if not isinstance(items, list) or not items or any(not sections <= set(p) for p in items):
        raise HTTPException(400, "Das Preset ist unvollständig.")
    if book.get("defaultPresetId") not in [p["id"] for p in items]:
        book["defaultPresetId"] = items[0]["id"]
    temp = USER_PRESETS.with_suffix(".tmp")
    temp.write_text(json.dumps(book, ensure_ascii=False, indent=2), "utf-8")
    temp.replace(USER_PRESETS)
    return book


async def save_body(request: Request, target: Path) -> None:
    try:
        with target.open("wb") as file:
            async for chunk in request.stream():
                file.write(chunk)
    except BaseException:
        target.unlink(missing_ok=True)
        raise


ASSET_TYPES = {".mp3", ".wav", ".m4a", ".ogg", ".png", ".jpg", ".jpeg", ".webp"}


@app.post("/api/assets")
async def add_asset(request: Request, name: str):
    suffix = Path(name).suffix.lower()
    if suffix not in ASSET_TYPES:
        raise HTTPException(400, "Erlaubt sind Audio (mp3, wav, m4a, ogg) und Bilder (png, jpg, webp).")
    stem = re.sub(r"[^\w-]+", "-", Path(name).stem)[:40].strip("-") or "datei"
    target = ASSETS / f"{stem}-{uuid.uuid4().hex[:6]}{suffix}"
    await save_body(request, target)
    return {"file": target.name}


@app.get("/api/assets/{name}")
def asset(name: str):
    return FileResponse(inside(ASSETS, name))


@app.get("/api/media/{path:path}")
def media_file(path: str):
    if Path(path).suffix not in (".mp4", ".jpg"):
        raise HTTPException(404, "Datei nicht gefunden.")
    return FileResponse(inside(PROJECTS, path))


# ---------- Projekte ----------

class Options(BaseModel):
    count: int = Field(8, ge=1, le=10)
    from_: float | None = Field(None, alias="from", ge=0)
    to: float | None = Field(None, ge=0)
    language: str | None = Field(None, pattern="^[a-z]{2}$")
    whisper: str | None = Field(None, pattern="^(tiny|base|small|medium|large-v3)$")


class AnalyzeRequest(Options):
    url: str


@app.post("/api/analyze", status_code=202)
def analyze(body: AnalyzeRequest):
    url = media.check_url(body.url)
    return jobs.start(jobs.new_project("url", url, body.model_dump(by_alias=True, exclude={"url"}), url=url))


class DownloadRequest(BaseModel):
    urls: list[str] = Field(min_length=1, max_length=20)
    quality: str = Field("1080", pattern="^(best|1080|720|audio)$")


@app.post("/api/download", status_code=202)
def download(body: DownloadRequest):
    """Videos speichern oder laufende Streams aufnehmen. Auch hier entscheidet zuerst die Rechte-Ampel."""
    urls = [media.check_url(u) for u in dict.fromkeys(u.strip() for u in body.urls)]
    return [jobs.start(jobs.new_project("url", u, {"mode": "download", "quality": body.quality}, url=u)) for u in urls]


@app.post("/api/projects/{pid}/stop")
def stop_recording(pid: str):
    if pid not in jobs.recordings:
        raise HTTPException(409, "Hier läuft gerade keine Aufnahme.")
    jobs.stopped.add(pid)
    return {"ok": True}


@app.post("/api/projects/{pid}/clips", status_code=202)
def clips_from_saved(pid: str):
    """Sucht Clips in der gespeicherten Datei, ohne sie noch einmal zu laden."""
    source = need(db.get("projects", pid), "Projekt")
    if not source.get("saved") or not source.get("height"):
        raise HTTPException(409, "Dafür braucht es ein gespeichertes Video mit Bild.")
    if rights.status(db.get("channels", source.get("channelId") or "")) != "green":
        raise HTTPException(409, "Der Kanal ist nicht freigegeben.")
    doc = jobs.new_project("file", source["title"], {"count": 8})
    origin, target = PROJECTS / pid / source["saved"], PROJECTS / doc["id"] / "source.mp4"
    try:
        os.link(origin, target)  # kein doppelter Speicherplatz
    except OSError:
        shutil.copyfile(origin, target)
    return jobs.start({**doc, "file": str(target), "channelId": source["channelId"], "channel": source.get("channel")})


@app.get("/api/projects/{pid}/video")
def saved_video(pid: str):
    project = need(db.get("projects", pid), "Projekt")
    if not project.get("saved"):
        raise HTTPException(404, "Zu diesem Projekt gibt es kein gespeichertes Video.")
    name = re.sub(r"[^\w -]+", "", project["title"]).strip()[:80] or "video"
    return FileResponse(inside(PROJECTS, f"{pid}/{project['saved']}"), filename=name + Path(project["saved"]).suffix)


class TwitchClipsRequest(BaseModel):
    channel: str = Field(min_length=3, max_length=300)
    hours: int = Field(168, ge=1, le=168)
    count: int = Field(10, ge=1, le=50)
    order: str = Field("new", pattern="^(new|views)$")
    autoRender: bool = False


@app.post("/api/twitch-clips", status_code=202)
def twitch_clips(body: TwitchClipsRequest):
    channel = rights.resolve(body.channel)
    if channel["platform"] != "twitch":
        raise HTTPException(400, "Bitte gib einen Twitch-Kanal ein, zum Beispiel twitch.tv/name.")
    doc = jobs.new_project("url", f"Twitch-Clips von {channel['name']}", {
        "mode": "clips", "hours": body.hours, "count": body.count, "order": body.order,
        "autoRender": body.count if body.autoRender else 0}, url=channel["url"])
    return jobs.start({**doc, "channelId": channel["id"], "channel": channel["name"]})


@app.get("/api/clips/{cid}/original")
def original(cid: str):
    clip = need(db.get("clips", cid), "Clip")
    return FileResponse(inside(PROJECTS, clip.get("media") or ""), media_type="video/mp4", filename=file_title(clip) + " Original.mp4")


@app.post("/api/upload", status_code=202)
async def upload(request: Request, name: str, options: str = "{}"):
    opts = Options.model_validate_json(options)
    suffix = Path(name).suffix.lower()
    if suffix not in {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".ts", ".flv"}:
        raise HTTPException(400, "Erlaubt sind mp4, mov, mkv, webm, m4v, ts und flv.")
    doc = jobs.new_project("file", Path(name).stem, opts.model_dump(by_alias=True))
    target = PROJECTS / doc["id"] / f"source{suffix}"
    await save_body(request, target)
    doc["file"] = str(target)
    return jobs.start(doc)


@app.get("/api/twitch/{channel}")
def twitch(channel: str):
    return media.twitch_vods(channel)


@app.get("/api/projects")
def list_projects():
    return [{**p, "clipCount": len(db.clips(p["id"]))} for p in db.projects()]


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    project = need(db.get("projects", pid), "Projekt")
    channel = db.get("channels", project["channelId"]) if project.get("channelId") else None
    return {"project": project, "clips": db.clips(pid), "channel": rights.public(channel) if channel else None}


class ProjectPatch(BaseModel):
    presetId: str


@app.patch("/api/projects/{pid}")
def patch_project(pid: str, body: ProjectPatch):
    need(db.get("projects", pid), "Projekt")
    for clip in db.clips(pid):
        db.update("clips", clip["id"], presetId=None)
    return db.update("projects", pid, presetId=body.presetId)


@app.post("/api/projects/{pid}/retry")
def retry(pid: str):
    project = need(db.get("projects", pid), "Projekt")
    if project["status"] in ("queued", "running"):
        raise HTTPException(409, "Die Analyse läuft bereits.")
    doc = db.update("projects", pid, status="queued", step="Wartet auf Start", progress=0, error=None)
    jobs.dispatch(doc)
    return doc


@app.post("/api/projects/{pid}/cancel")
def cancel(pid: str):
    if need(db.get("projects", pid), "Projekt")["status"] in ("queued", "running"):
        jobs.cancelled.add(pid)
    return {"ok": True}


@app.delete("/api/projects/{pid}")
def remove(pid: str):
    project = need(db.get("projects", pid), "Projekt")
    if project["status"] in ("queued", "running"):
        raise HTTPException(409, "Brich die Analyse zuerst ab.")
    if any((c.get("render") or {}).get("status") in ("queued", "running") for c in db.clips(pid)):
        raise HTTPException(409, "Warte, bis die Clips fertig gerendert sind.")
    if any(p["projectId"] == pid and p["status"] in publish.OPEN for p in db.posts()):
        raise HTTPException(409, "Im Planer warten noch Clips aus diesem Projekt. Entferne sie dort zuerst.")
    for clip in db.clips(pid):
        shutil.rmtree(EXPORTS / clip["id"], ignore_errors=True)
    db.delete_project(pid)
    shutil.rmtree(PROJECTS / pid, ignore_errors=True)
    return {"ok": True}


# ---------- Top-Clips ----------

class TrendOptions(BaseModel):
    hours: int = Field(24, ge=1, le=168)
    size: str = Field("mix", pattern="^(mix|small|medium|large)$")
    count: int = Field(30, ge=5, le=100)
    auto: bool = False
    autoLoad: bool = False


@app.get("/api/trends")
def get_trends():
    return trends.state()


@app.put("/api/trends/settings")
def trend_settings(body: TrendOptions):
    db.put_note("trend-settings", {**trends.settings(), **body.model_dump()})
    return trends.settings()


@app.post("/api/trends", status_code=202)
def start_trends():
    if not trends.ready():
        raise HTTPException(400, "Für diese Suche fehlt noch der kostenlose Twitch-Zugang.")
    trends.start(trends.settings())
    return {"ok": True}


class TrendLoad(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=100)


@app.post("/api/trends/load", status_code=202)
def load_trends(body: TrendLoad):
    made = trends.load(body.ids)
    if not made:
        raise HTTPException(409, "Von diesen Clips ist keiner freigegeben oder alle sind schon geladen.")
    return {"projects": len(made)}


class TwitchKeys(BaseModel):
    clientId: str = Field(min_length=10, max_length=100, pattern="^[A-Za-z0-9]+$")
    clientSecret: str = Field(min_length=10, max_length=100, pattern="^[A-Za-z0-9]+$")


@app.post("/api/twitch-access")
def twitch_access(body: TwitchKeys):
    trends.save_keys(body.clientId, body.clientSecret)
    return {"ok": True}


# ---------- Kanäle und Rechte ----------

@app.get("/api/channels")
def list_channels():
    order = {"yellow": 0, "green": 1, "red": 2}
    return sorted((rights.public(c) for c in db.channels()), key=lambda c: order[c["status"]])


class ChannelRequest(BaseModel):
    query: str = Field(min_length=2, max_length=300)
    hint: str | None = Field(None, max_length=250)


def queue_check(cid: str) -> dict:
    channel = db.get("channels", cid)
    if not channel["checking"] and rights.can_search():
        channel = db.update("channels", cid, checking=True, error=None)
        jobs.checks.put(cid)
    return rights.public(channel)


@app.post("/api/channels", status_code=202)
def add_channel(body: ChannelRequest):
    channel = rights.resolve(body.query)
    if body.hint:
        db.update("channels", channel["id"], hint=body.hint)
    return queue_check(channel["id"])


@app.post("/api/channels/{cid}/check", status_code=202)
def recheck(cid: str):
    need(db.get("channels", cid), "Kanal")
    return queue_check(cid)


class Decision(BaseModel):
    decision: str = Field(pattern="^(own|allowed|blocked|reset)$")
    note: str = Field("", max_length=1000)


@app.post("/api/channels/{cid}/decision")
def decide(cid: str, body: Decision):
    need(db.get("channels", cid), "Kanal")
    note = body.note.strip()
    if body.decision == "allowed" and len(note) < 10:
        raise HTTPException(400, "Notiere, wer dir die Erlaubnis wann und wo gegeben hat.")
    manual = None if body.decision == "reset" else {"decision": body.decision, "note": note, "at": time.time()}
    channel = db.update("channels", cid, manual=manual)
    jobs.release(cid)
    return rights.public(channel)


class Handle(BaseModel):
    platform: str = Field(pattern="^(youtube|tiktok)$")
    name: str = Field(max_length=200)  # leer: Der Kanal hat dort kein Konto


@app.put("/api/channels/{cid}/handle")
def save_handle(cid: str, body: Handle):
    need(db.get("channels", cid), "Kanal")
    channel = rights.set_handle(cid, body.platform, rights.parse_handle(body.platform, body.name) if body.name.strip() else "")
    publish.relink()
    return rights.public(channel)


@app.post("/api/channels/open")
def open_channel(body: ChannelRequest):
    """Legt den Kanal an, ohne ihn zu prüfen, und gibt ihn zurück."""
    return rights.public(rights.resolve(body.query))


class Watch(BaseModel):
    on: bool


@app.post("/api/channels/{cid}/watch")
def watch_channel(cid: str, body: Watch):
    return rights.public(watch.set_watch(need(db.get("channels", cid), "Kanal"), body.on))


@app.post("/api/channels/{cid}/clip-watch")
def watch_clips(cid: str, body: Watch):
    return rights.public(watch.set_clips(need(db.get("channels", cid), "Kanal"), body.on))


@app.delete("/api/channels/{cid}")
def remove_channel(cid: str):
    if any(p.get("channelId") == cid for p in db.projects()):
        raise HTTPException(409, "Zu diesem Kanal gibt es noch Projekte. Lösche sie zuerst.")
    db.delete_channel(cid)
    return {"ok": True}


class DiscoverRequest(BaseModel):
    topic: str = Field("", max_length=100)
    language: str = Field("de", pattern="^([a-z]{2})?$")


@app.get("/api/discover")
def last_discovery():
    return db.get("notes", "discover")


@app.post("/api/discover", status_code=202)
def discover(body: DiscoverRequest):
    if not os.getenv("ANTHROPIC_API_KEY"):
        raise HTTPException(400, "Die automatische Suche ist ohne API-Key ausgeschaltet.")
    last = db.get("notes", "discover")
    if last and last["running"]:
        raise HTTPException(409, "Die Suche läuft bereits.")
    doc = {"topic": body.topic.strip(), "language": body.language, "running": True, "error": None, "programs": [], "at": None}
    db.put_note("discover", doc)
    jobs.checks.put("discover")
    return doc


# ---------- Clips ----------

class Rect(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(gt=0.02, le=1)
    h: float = Field(gt=0.02, le=1)


class Point(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


class View(BaseModel):
    s: float = Field(ge=0.02, le=10)
    x: float = Field(ge=-20, le=20)
    y: float = Field(ge=-20, le=20)


class Views(BaseModel):
    face: View | None = None
    game: View | None = None
    full: View | None = None


class Word(BaseModel):
    word: str = Field(max_length=80)
    start: float
    end: float


class ClipPatch(BaseModel):
    startSec: float | None = None
    endSec: float | None = None
    words: list[Word] | None = None
    suggestedHook: str | None = Field(None, max_length=120)
    presetId: str | None = None
    layout: str | None = Field(None, pattern="^(split|crop)$")
    cutPauses: bool | None = None
    captionMode: str | None = Field(None, pattern="^(bottom|seam|free|off)$")
    captionPos: Point | None = None
    view: Views | None = None
    outro: bool | None = None
    faceRect: Rect | None = None
    gameRect: Rect | None = None
    selected: bool | None = None


@app.patch("/api/clips/{cid}")
def patch_clip(cid: str, body: ClipPatch):
    clip = need(db.get("clips", cid), "Clip")
    changes = body.model_dump(exclude_unset=True)
    if "startSec" in changes or "endSec" in changes:
        low, high = clip["mediaStart"], clip["mediaStart"] + clip["mediaDuration"]
        start = max(low, changes.get("startSec", clip["startSec"]))
        end = min(high, changes.get("endSec", clip["endSec"]))
        if end - start < 3 or end - start > MAX_CLIP + 0.01:
            raise HTTPException(400, "Ein Clip muss zwischen 3 und 58 Sekunden lang sein.")
        changes.update(startSec=round(start, 3), endSec=round(end, 3))
    done = clip.get("render") or {}
    if done.get("status") == "done" and any(k != "selected" and clip.get(k) != v for k, v in changes.items()):
        changes["render"] = {**done, "stale": True}
    return db.update("clips", cid, **changes)


class RenderRequest(BaseModel):
    clipIds: list[str] = Field(min_length=1)


@app.post("/api/render", status_code=202)
def render(body: RenderRequest):
    for cid in body.clipIds:
        project = db.get("projects", need(db.get("clips", cid), "Clip")["projectId"])
        if (project["kind"] == "url" or project.get("channelId")) and rights.status(db.get("channels", project.get("channelId") or "")) != "green":
            raise HTTPException(409, "Der Kanal ist nicht freigegeben. Kläre zuerst die Rechte oder starte die Analyse neu.")
    started = []
    for cid in body.clipIds:
        clip = need(db.get("clips", cid), "Clip")
        if clip["status"] != "ready" or (clip.get("render") or {}).get("status") in ("queued", "running"):
            continue
        db.update("clips", cid, render={"status": "queued", "progress": 0, "error": None})
        jobs.renders.put(cid)
        started.append(cid)
    return {"started": started}


def file_title(clip: dict) -> str:
    return re.sub(r"[^\w -]+", "", clip["title"]).strip()[:60] or "clip"


@app.get("/api/clips/{cid}/video")
def video(cid: str, download: bool = False):
    clip = need(db.get("clips", cid), "Clip")
    path = inside(EXPORTS, f"{cid}/clip.mp4")
    return FileResponse(path, media_type="video/mp4", filename=file_title(clip) + ".mp4" if download else None)


@app.get("/api/clips/{cid}/thumbnail")
def thumbnail(cid: str):
    clip = need(db.get("clips", cid), "Clip")
    return FileResponse(inside(EXPORTS, f"{cid}/thumbnail.png"), filename=file_title(clip) + ".png")


# ---------- Planer ----------

@app.get("/api/planner")
def planner():
    return {"accounts": publish.accounts(), "settings": publish.settings(),
            "posts": [{**p, "creator": publish.creator(p)} for p in sorted(db.posts(), key=lambda p: p["publishAt"])]}


class PlannerSettings(BaseModel):
    times: list[str] = Field(min_length=1, max_length=12)
    weekdays: list[int] = Field(min_length=1, max_length=7)
    platforms: list[str]
    autopilot: bool
    category: str = Field(pattern="^(20|22|23|24)$")
    madeForKids: bool
    linkInTitle: bool = True


@app.put("/api/planner")
def save_planner(body: PlannerSettings):
    if any(not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t) for t in body.times):
        raise HTTPException(400, "Uhrzeiten müssen so aussehen: 18:00.")
    if not set(body.weekdays) <= set(range(7)) or not set(body.platforms) <= set(publish.PLATFORMS):
        raise HTTPException(400, "Die Planer-Einstellungen sind ungültig.")
    if body.autopilot and not body.platforms:
        raise HTTPException(400, "Wähle mindestens eine Plattform für den Autopiloten.")
    db.put_note("publish", body.model_dump())
    publish.relink()
    return publish.settings()


@app.get("/api/offers")
def offers():
    return publish.offers()


class Answer(BaseModel):
    clipIds: list[str] = Field(min_length=1, max_length=500)
    answer: str = Field(pattern="^(later|no)$")


@app.post("/api/offers")
def answer_offers(body: Answer):
    publish.answer_offer(body.clipIds, body.answer)
    return {"ok": True}


class PlanRequest(BaseModel):
    clipIds: list[str] = Field(min_length=1, max_length=50)
    platforms: list[str] = Field(min_length=1)
    again: bool = False


@app.post("/api/planner/posts", status_code=201)
def add_posts(body: PlanRequest):
    if not set(body.platforms) <= set(publish.PLATFORMS):
        raise HTTPException(400, "Diese Plattform wird nicht unterstützt.")
    made = publish.plan(body.clipIds, body.platforms, "draft", body.again)
    if not made:
        raise HTTPException(409, "Diese Clips stehen schon im Planer.")
    return made


class PostPatch(BaseModel):
    title: str | None = Field(None, max_length=100)
    description: str | None = Field(None, max_length=4900)
    publishAt: float | None = None


@app.patch("/api/planner/posts/{post_id}")
def patch_post(post_id: str, body: PostPatch):
    post = need(db.get("posts", post_id), "Eintrag")
    if post["status"] != "draft":
        raise HTTPException(409, "Dieser Eintrag ist schon freigegeben.")
    changes = body.model_dump(exclude_none=True)
    if any(c in changes.get(k, "") for k in ("title", "description") for c in "<>"):
        raise HTTPException(400, "Titel und Beschreibung dürfen kein < oder > enthalten.")
    return db.update("posts", post_id, **changes)


class Release(BaseModel):
    ids: list[str] = Field(min_length=1)


@app.post("/api/planner/release")
def release_posts(body: Release):
    """Der Nutzer gibt Entwürfe frei. Erst danach wird etwas hochgeladen."""
    posts = [p for p in (need(db.get("posts", i), "Eintrag") for i in body.ids) if p["status"] in ("draft", "failed")]
    linked = publish.accounts()
    for post in posts:
        if not linked[post["platform"]]["connected"]:
            raise HTTPException(409, f"Verbinde zuerst {publish.PLATFORMS[post['platform']]}.")
        if post["platform"] == "youtube" and not post["title"].strip():
            raise HTTPException(400, "Jedes YouTube-Video braucht einen Titel.")
        if post["status"] == "draft" and post["publishAt"] < time.time() - 60:
            raise HTTPException(400, f"Der Termin für „{post['clipTitle']}“ liegt in der Vergangenheit.")
        publish.allowed(need(db.get("clips", post["clipId"]), "Clip"))
    for post in posts:
        db.update("posts", post["id"], status="planned", error=None, note=None, retryAt=0, tries=0)
    return {"released": len(posts)}


@app.delete("/api/planner/posts/{post_id}")
def remove_post(post_id: str):
    if need(db.get("posts", post_id), "Eintrag")["status"] == "uploading":
        raise HTTPException(409, "Der Upload läuft gerade.")
    db.delete_post(post_id)
    return {"ok": True}


class Connect(BaseModel):
    back: str = Field(pattern=r"^http://(localhost|127\.0\.0\.1):\d{2,5}/planer$")


@app.post("/api/accounts/{platform}/connect")
def connect(platform: str, body: Connect):
    if platform not in publish.PLATFORMS:
        raise HTTPException(404, "Diese Plattform wird nicht unterstützt.")
    return {"url": publish.connect(platform, body.back)}


@app.delete("/api/accounts/{platform}")
def disconnect(platform: str):
    if platform not in publish.PLATFORMS:
        raise HTTPException(404, "Diese Plattform wird nicht unterstützt.")
    publish.disconnect(platform)
    return {"ok": True}


@app.get("/oauth/{platform}/")
def oauth(platform: str, state: str = "", code: str | None = None, error: str | None = None):
    return RedirectResponse(publish.callback(platform, state, code, error), 303)


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
