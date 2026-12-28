"""Zwei Warteschlangen: Analyse und Render laufen getrennt, jeweils ein Auftrag nach dem anderen."""
import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time
import traceback
import uuid
from pathlib import Path

import numpy as np

import analyze
import db
import faces
import local_ai
import media
import publish
import rights
from settings import (ASSETS, DATA, DEFAULT_PRESETS, EXPORTS, HOST, PAD, PORT, PROJECTS, RATE,
                      RENDER_SCRIPT, ROOT, USER_PRESETS, Cancelled, UserError, require_ffmpeg)

analysis: queue.Queue = queue.Queue()
renders: queue.Queue = queue.Queue()
checks: queue.Queue = queue.Queue()
recordings: dict[str, subprocess.Popen] = {}
stopped: set[str] = set()
_slots = threading.Semaphore(3)
cancelled: set[str] = set()


class Hold(Exception):
    """Der Kanal ist nicht freigegeben; das Projekt wartet auf den Nutzer."""


def presets() -> dict:
    path = USER_PRESETS if USER_PRESETS.exists() else DEFAULT_PRESETS
    return json.loads(path.read_text("utf-8"))


def preset(preset_id: str | None) -> dict:
    book = presets()
    by_id = {p["id"]: p for p in book["presets"]}
    return by_id.get(preset_id) or by_id.get(book["defaultPresetId"]) or book["presets"][0]


def new_project(kind: str, title: str, options: dict, url: str | None = None, file: str | None = None) -> dict:
    doc = {"id": uuid.uuid4().hex[:12], "kind": kind, "url": url, "file": file, "title": title, "options": options,
           "status": "queued", "step": "Wartet auf Start", "progress": 0, "error": None, "note": None,
           "duration": 0, "presetId": presets()["defaultPresetId"], "language": None, "scoredBy": None}
    (PROJECTS / doc["id"]).mkdir(parents=True, exist_ok=True)
    return doc


def start(doc: dict) -> dict:
    db.insert_project(doc)
    dispatch(doc)
    return doc


def dispatch(doc: dict) -> None:
    """Downloads und Aufnahmen laufen nebenher, damit sie die Clip-Suche nicht blockieren."""
    if doc["options"].get("mode") == "download":
        threading.Thread(target=_guard, args=(doc["id"], _analyze, "projects"), daemon=True).start()
    else:
        analysis.put(doc["id"])


# ---------- Analyse ----------

def _analyze(pid: str) -> None:
    project = db.get("projects", pid)
    if project is None:
        return
    folder = PROJECTS / pid
    options = project["options"]
    last = [0.0]

    def tell(step: str, value: float, force: bool = False) -> None:
        if pid in cancelled:
            raise Cancelled()
        if force or time.time() - last[0] > 0.5:
            last[0] = time.time()
            db.update("projects", pid, step=step, progress=round(value, 3), status="running", error=None)

    require_ffmpeg()
    tell("Video-Infos werden gelesen", 0.01, True)
    replayed: list = []
    if options.get("mode") == "clips":
        return _twitch_clips(project, folder, tell)
    if project["kind"] == "url":
        info = media.fetch_info(project["url"], live=options.get("mode") == "download")
        duration = float(info.get("duration") or 0)
        db.update("projects", pid, title=info.get("title") or project["title"], channel=info.get("uploader"),
                  duration=duration, thumbnail=info.get("thumbnail"))
        channel = rights.from_info(info)
        db.update("projects", pid, channelId=channel["id"])
        tell("Rechte des Kanals werden geprüft", 0.02, True)
        if rights.status(rights.ensure(channel)) != "green":
            raise Hold()
        tell("Rechte des Kanals werden geprüft", 0.02, True)
        if options.get("mode") == "download":
            return _save_video(project, info, folder, tell)
        heat = info.get("heatmap") or []
        if heat:
            top = sorted(heat, key=lambda h: -h["value"])[: max(3, len(heat) // 12)]
            replayed = [(h["start_time"], h["end_time"]) for h in sorted(top, key=lambda h: h["start_time"])]
        project = db.get("projects", pid)
    else:
        facts = media.probe(Path(project["file"]))
        if not facts["hasVideo"] or not facts["hasAudio"]:
            raise UserError("Die Datei braucht Bild und Ton.")
        duration = facts["duration"]
        db.update("projects", pid, duration=duration)

    lo = float(options.get("from") or 0)
    hi = float(options.get("to") or 0) or duration
    hi = min(hi, duration) if duration else hi
    if hi - lo < 15:
        raise UserError("Der gewählte Abschnitt ist kürzer als 15 Sekunden.")
    section = (lo, hi) if lo > 0 or hi < duration - 1 else None

    pcm_file = folder / "audio.s16"
    if not pcm_file.exists():
        partial = folder / "audio.tmp"
        if project["kind"] == "url":
            def hook(state):
                total = state.get("total_bytes") or state.get("total_bytes_estimate") or 0
                share = state.get("downloaded_bytes", 0) / total if total else 0
                tell("Tonspur wird geladen", 0.03 + 0.12 * min(1, share))
            tell("Tonspur wird geladen", 0.03, True)
            source = media.download_audio(project["url"], folder, section, hook)
            tell("Tonspur wird vorbereitet", 0.15, True)
            media.to_pcm(source, partial)
            source.unlink()
        else:
            tell("Tonspur wird gelesen", 0.05, True)
            media.to_pcm(Path(project["file"]), partial, section)
        partial.replace(pcm_file)
    if pcm_file.stat().st_size < RATE * 2 * 10:
        raise UserError("In diesem Video wurde kein brauchbarer Ton gefunden.")
    pcm = np.memmap(pcm_file, np.int16, "r")

    tell("Laute Momente werden gesucht", 0.17, True)
    curve = analyze.loudness_curve(pcm)
    level = analyze.excitement(curve)
    loud = [{**p, "t": p["t"] + lo} for p in analyze.peaks(level)]

    words_file = folder / "words.json"
    if words_file.exists():
        saved = json.loads(words_file.read_text("utf-8"))
        words, language = saved["words"], saved["language"]
    else:
        tell("Transkript wird erstellt", 0.18, True)
        words, language = analyze.transcribe(pcm, curve, options.get("language"), options.get("whisper"),
                                             lambda p: tell("Transkript wird erstellt", 0.18 + 0.47 * p),
                                             lambda text: tell(text, 0.18, True))
        for word in words:
            word["start"], word["end"] = round(word["start"] + lo, 3), round(word["end"] + lo, 3)
        words_file.write_text(json.dumps({"words": words, "language": language}, ensure_ascii=False), "utf-8")
    db.update("projects", pid, language=language)
    if len(words) < 20:
        raise UserError("Es wurde kaum Sprache erkannt. Der Clip-Finder braucht gesprochenen Inhalt.")

    tell("Beste Momente werden ausgewählt", 0.66, True)
    count = int(options.get("count") or 8)
    note, scored_by, moments = None, "local", []
    shifted = np.concatenate([np.zeros(int(lo / analyze.HOP), np.float32), level]) if lo else level
    try:
        if os.getenv("ANTHROPIC_API_KEY"):
            moments = analyze.ask_claude(words, loud, replayed, project["title"], count,
                                         lambda p: tell("Beste Momente werden ausgewählt", 0.66 + 0.09 * p))
            scored_by = "claude"
        else:
            moments = local_ai.find(words, shifted, replayed, project["title"], language, count,
                                    lambda step, p: tell(step, 0.66 + 0.09 * p))
            scored_by = "ai"
    except UserError as error:
        note = f"{error} Die Momente wurden nur nach Lautstärke und Sprechtempo bewertet."
        moments = analyze.score_locally(words, shifted, replayed, count)
    moments = analyze.tidy(moments, words, count)
    if not moments:
        raise UserError("Es wurde kein passender Moment zwischen 15 und 58 Sekunden gefunden.")
    db.update("projects", pid, note=note, scoredBy=scored_by)

    db.delete_clips(pid)
    clips = []
    for m in moments:
        clip = {"id": uuid.uuid4().hex[:12], "projectId": pid, "status": "preparing", "error": None,
                "presetId": None, "layout": None, "selected": True, "render": None, **m}
        db.insert_clip(clip)
        clips.append(clip)
    failed = 0
    for i, clip in enumerate(clips):
        tell(f"Clip {i + 1} von {len(clips)} wird vorbereitet", 0.76 + 0.24 * i / len(clips), True)
        try:
            _prepare(project, clip, words, pcm, curve, level, lo, hi)
        except UserError as error:
            failed += 1
            db.update("clips", clip["id"], status="failed", error=str(error))
    if failed == len(clips):
        raise UserError(db.clips(pid)[0]["error"])
    db.update("projects", pid, status="done", step="Fertig", progress=1)
    _render_best(pid, options.get("autoRender") or 0)


def _twitch_clips(project: dict, folder: Path, tell) -> None:
    """Lädt vorhandene Twitch-Clips eines Kanals und bereitet jeden als Short vor."""
    pid, options = project["id"], project["options"]
    channel = rights.resolve(project["url"])
    db.update("projects", pid, channelId=channel["id"], channel=channel["name"])
    tell("Rechte des Kanals werden geprüft", 0.02, True)
    if rights.status(rights.ensure(channel)) != "green":
        raise Hold()
    tell("Twitch-Clips werden gesucht", 0.04, True)
    entries = options.get("entries") or media.twitch_clips(channel["id"].split(":", 1)[1], options["hours"])
    others = {p["id"] for p in db.projects() if p.get("channelId") == channel["id"] and p["id"] != pid}
    known = {c.get("twitchId") for c in db.all_clips() if c["projectId"] in others}
    fresh = [e for e in entries if e["id"] not in known]
    if options.get("order") == "views":
        fresh.sort(key=lambda e: -e["views"])
    fresh = fresh[: options["count"]]
    if not fresh:
        raise UserError("In diesem Zeitraum gibt es keine Clips." if not entries else "Alle Clips aus diesem Zeitraum hast du schon geladen.")
    ai, note = None, None
    try:
        ai = local_ai.prepare(lambda text: tell(text, 0.05))
    except UserError as error:
        note = f"{error} Titel und Texte sind deshalb die von Twitch."
    db.update("projects", pid, note=note, scoredBy="ai" if ai else "local")

    db.delete_clips(pid)
    most, clips = max(e["views"] for e in fresh) or 1, []
    for e in fresh:
        day = time.strftime("%d.%m. um %H:%M Uhr", time.localtime(e["at"]))
        # Stream-Titel enthalten oft Chat-Befehle wie !shop
        title = " ".join(re.sub(r"!\w+|\|", " ", e["title"]).split())[:100] or "Twitch-Clip"
        clip = {"id": uuid.uuid4().hex[:12], "projectId": pid, "status": "preparing", "error": None, "presetId": None,
                "layout": None, "selected": True, "render": None, "twitchId": e["id"], "views": e["views"],
                "title": title, "startSec": 0, "endSec": min(58.0, e["duration"] or 30), "gameRect": None,
                "score": round(100 * np.log1p(e["views"]) / np.log1p(most)),
                "reason": f"{e['views']} Aufrufe auf Twitch, erstellt am {day}.", "suggestedHook": analyze._short(title),
                "hookTitles": [title[:70]], "tiktokCaption": title, "shortsTitle": title[:80], "shortsDescription": "",
                "hashtags": ["#twitch", "#" + channel["id"].split(":", 1)[1], "#shorts"]}
        db.insert_clip(clip)
        clips.append(clip)
    failed, language = 0, None
    for i, (clip, e) in enumerate(zip(clips, fresh)):
        share = lambda part: 0.06 + 0.94 * (i + part) / len(clips)
        tell(f"Clip {i + 1} von {len(clips)} wird geladen", share(0), True)
        target, sound = folder / f"{clip['id']}.mp4", folder / f"{clip['id']}.s16"
        try:
            raw = media.download_clip(e["url"], folder, clip["id"] + "-raw")
            media.normalize(raw, target, 60 if media.probe(raw)["fps"] > 40 else 30)
            raw.unlink()
            media.to_pcm(target, sound)
            pcm = np.fromfile(sound, np.int16)
            curve = analyze.loudness_curve(pcm)
            tell(f"Untertitel für Clip {i + 1} von {len(clips)}", share(0.4), True)
            words, language = analyze.transcribe(pcm, curve, options.get("language"), None, lambda _: None,
                                                 lambda text: tell(text, share(0.4), True))
            duration = media.probe(target)["duration"]
            clip = db.update("clips", clip["id"], endSec=round(min(58.0, duration), 3))
            if ai and len(words) >= 8:
                tell(f"KI schreibt Texte für Clip {i + 1} von {len(clips)}", share(0.6), True)
                reason = clip["reason"]
                local_ai.write(ai, clip, " ".join(w["word"] for w in words), language, clip["title"])
                db.update("clips", clip["id"], **{k: clip[k] for k in ("title", "suggestedHook", "hookTitles", "tiktokCaption",
                                                                     "shortsTitle", "shortsDescription", "hashtags")},
                          reason=f"{reason} {clip['reason']}")
            _ready(clip, target, 0.0, words, curve, analyze.excitement(curve), 0)
        except UserError as error:
            failed += 1
            db.update("clips", clip["id"], status="failed", error=str(error))
        finally:
            sound.unlink(missing_ok=True)
    if failed == len(clips):
        raise UserError(db.clips(pid)[0]["error"])
    db.update("projects", pid, status="done", step="Fertig", progress=1, language=language)
    _render_best(pid, options.get("autoRender") or 0)


def _render_best(pid: str, count: int) -> None:
    for clip in [c for c in db.clips(pid) if c["status"] == "ready"][:count]:
        db.update("clips", clip["id"], render={"status": "queued", "progress": 0, "error": None})
        renders.put(clip["id"])


def _save_video(project: dict, info: dict, folder: Path, tell) -> None:
    quality = project["options"].get("quality") or "1080"
    if info.get("is_live"):
        return _record(project, info, folder, quality)
    with _slots:  # höchstens drei Downloads gleichzeitig
        tell("Video wird geladen", 0.03, True)
        names: list[str] = []

        def hook(state):  # Bild und Ton kommen nacheinander
            if state["filename"] not in names:
                names.append(state["filename"])
            total = state.get("total_bytes") or state.get("total_bytes_estimate") or 0
            share = min(1, state.get("downloaded_bytes", 0) / total) if total else 0
            second = len(names) > 1
            tell("Ton wird geladen" if second else "Video wird geladen", 0.88 + 0.08 * share if second else 0.03 + 0.85 * share)
        _saved(project["id"], media.download_full(project["url"], folder, quality, hook))


def _saved(pid: str, path: Path) -> None:
    facts = media.probe(path)
    db.update("projects", pid, status="done", step="Fertig", progress=1, error=None, saved=path.name, recording=False,
              duration=facts["duration"], size=path.stat().st_size, height=facts["height"])


def _record(project: dict, info: dict, folder: Path, quality: str) -> None:
    pid = project["id"]
    source = media.live_source(info, quality)
    raw, begin = folder / "recording.ts", time.time()
    proc = recordings[pid] = media.start_recording(source, raw)
    note = None
    try:
        while proc.poll() is None:
            time.sleep(1)
            if pid in cancelled:
                raise Cancelled()
            if shutil.disk_usage(folder).free < 2_000_000_000:
                note = "Die Aufnahme wurde beendet, weil der Speicherplatz knapp wurde."
                stopped.add(pid)
            if pid in stopped:
                break
            db.update("projects", pid, status="running", recording=True, step="Livestream wird aufgenommen", progress=0,
                      duration=time.time() - begin, size=raw.stat().st_size if raw.exists() else 0)
    finally:
        _end(proc)
        recordings.pop(pid, None)
        stopped.discard(pid)
    _rescue(pid, folder, note)


def _end(proc: subprocess.Popen) -> None:
    if proc.poll() is None:
        try:
            proc.communicate(b"q", timeout=15)  # sauber abschließen
        except (subprocess.TimeoutExpired, OSError):
            proc.kill()
            proc.wait()


def _rescue(pid: str, folder: Path, note: str | None = None) -> None:
    """Macht aus der Rohaufnahme eine MP4, auch nach einem Abbruch der App."""
    raw, target = folder / "recording.ts", folder / "video.mp4"
    if not raw.exists() or raw.stat().st_size < 100_000:
        raise UserError("Es kam kein Bild an. Vielleicht ist der Stream gerade zu Ende gegangen.")
    db.update("projects", pid, status="running", recording=False, step="Aufnahme wird gespeichert", progress=0.95)
    media.finish_recording(raw, target)
    raw.unlink()
    db.update("projects", pid, note=note)
    _saved(pid, target)


def shutdown() -> None:
    for proc in list(recordings.values()):
        _end(proc)


def _prepare(project, clip, words, pcm, curve, level, lo, hi) -> None:
    folder = PROJECTS / project["id"]
    start, end = max(lo, clip["startSec"] - PAD), min(hi, clip["endSec"] + PAD)
    target = folder / f"{clip['id']}.mp4"
    if project["kind"] == "url":
        raw = media.download_segment(project["url"], folder, clip["id"] + "-raw", start, end)
        media.normalize(raw, target, 60 if media.probe(raw)["fps"] > 40 else 30)
        raw.unlink()
        media_start = media.align(target, pcm, lo, start)
    else:
        source = Path(project["file"])
        media.cut_local(source, target, start, end, 60 if media.probe(source)["fps"] > 40 else 30)
        media_start = start
    if media.probe(target)["duration"] < clip["endSec"] - media_start - 1.5:
        raise UserError("Der Videoabschnitt wurde unvollständig geladen. Starte die Analyse erneut.")
    _ready(clip, target, media_start, words, curve, level, lo)


def _ready(clip, target: Path, media_start: float, words, curve, level, lo) -> None:
    """Vorschaubild, Wellenform, laute Stellen und Gesichter: danach ist der Clip im Studio bearbeitbar."""
    folder, pid = target.parent, target.parent.name
    facts = media.probe(target)
    media.ffmpeg("-ss", min(clip["startSec"] - media_start + 1, facts["duration"] / 2), "-i", target,
                 "-frames:v", 1, "-vf", "scale=480:-2", "-q:v", 4, folder / f"{clip['id']}.jpg")
    media_end = media_start + facts["duration"]
    hop = analyze.HOP
    a, b = max(0, int((media_start - lo) / hop)), int((media_end - lo) / hop)
    wave = np.clip((curve[a:b] + 55) / 50, 0, 1)
    # Nur echte Stille gilt als Pause. Läuft Spielton, Musik oder Lachen, bleibt die Stelle drin.
    spoken = [curve[k] for w in words for k in [int(((w["start"] + w["end"]) / 2 - lo) / hop)] if a <= k < b]
    silence = (float(np.median(spoken)) if spoken else -20.0) - 14
    busy = (level[a:b] > 0.3) | (curve[a:b] > silence)
    loud, run = [], None
    for i, value in enumerate(busy):
        if value and run is None:
            run = i
        elif not value and run is not None:
            loud.append([round(run * hop, 2), round(i * hop, 2)])
            run = None
    if run is not None:
        loud.append([round(run * hop, 2), round((b - a) * hop, 2)])
    db.update("clips", clip["id"], status="ready", media=f"{pid}/{clip['id']}.mp4",
              poster=f"{pid}/{clip['id']}.jpg", mediaStart=round(media_start, 3),
              mediaDuration=round(facts["duration"], 3), width=facts["width"], height=facts["height"],
              endSec=round(min(clip["endSec"], media_end), 3),
              waveform=[round(float(v), 2) for v in wave], loud=loud,
              words=[w for w in words if w["end"] > media_start and w["start"] < media_end],
              gameRect=None, **faces.detect(target, facts["width"], facts["height"]))


# ---------- Render ----------

def render_props(clip: dict) -> dict:
    project = db.get("projects", clip["projectId"]) or {}
    return {"clip": clip, "preset": preset(clip.get("presetId") or project.get("presetId")),
            "mediaBase": f"http://{HOST}:{PORT}/api/media/", "assetBase": f"http://{HOST}:{PORT}/api/assets/",
            "safeZone": False, "mixOutro": True}


OUTRO_SECONDS = 3.4  # wie in web/remotion/timeline.ts


def _outro(clip: dict, style: dict, seconds: float) -> tuple[Path, float, float] | None:
    """Ton des Abspanns. Er kommt erst beim Mischen dazu, damit seine Lautstärke zum Clip passt."""
    settings = {"enabled": True, "volume": 0.8, **(style.get("outro") or {})}
    shown = settings["enabled"] if clip.get("outro") is None else clip["outro"]
    if not shown or not settings["volume"]:
        return None
    return ROOT / "web" / "public" / "sfx" / "outro.wav", max(0.1, seconds - OUTRO_SECONDS), settings["volume"]


def _render(cid: str) -> None:
    clip = db.get("clips", cid)
    if clip is None or clip["status"] != "ready":
        return
    require_ffmpeg()
    if not shutil.which("node"):
        raise UserError("Node.js wurde nicht gefunden.")
    props = render_props(clip)
    style = props["preset"]
    out = EXPORTS / cid
    out.mkdir(exist_ok=True)
    job = out / "job.json"
    raw, still = out / "raw.mp4", out / "thumbnail.png"
    job.write_text(json.dumps({"props": props, "video": str(raw), "still": str(still),
                               "bundleDir": str(DATA / "bundle")}), "utf-8")
    db.update("clips", cid, render={"status": "running", "progress": 0, "error": None})
    proc = subprocess.Popen(["node", str(RENDER_SCRIPT), str(job)], cwd=ROOT / "web", stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    log, seconds, last = [], 0.0, 0.0
    for line in proc.stdout:
        if match := re.match(r"PROGRESS ([\d.]+)", line):
            if time.time() - last > 0.5:
                last = time.time()
                db.update("clips", cid, render={"status": "running", "progress": round(float(match[1]) * 0.95, 3),
                                                "error": None})
        elif match := re.match(r"DURATION ([\d.]+)", line):
            seconds = float(match[1])
        else:
            log.append(line)
    if proc.wait() or not raw.exists():
        (out / "render.log").write_text("".join(log), "utf-8")
        detail = next((l.strip() for l in log if "Error" in l), "Unbekannter Fehler")
        raise UserError(f"Render fehlgeschlagen: {detail[:240]}")
    music = ASSETS / style["audio"]["musicFile"] if style["audio"]["musicFile"] else None
    if music and not music.is_file():
        raise UserError("Die Musikdatei des Styles fehlt. Wähle sie im Style-Editor neu aus.")
    final = out / "clip.mp4"
    lufs = media.finish(raw, final, style["audio"]["lufs"], music, style["audio"]["musicDb"], seconds, _outro(clip, style, seconds))
    raw.unlink()
    job.unlink()
    db.update("clips", cid, render={"status": "done", "progress": 1, "error": None, "lufs": round(lufs, 1),
                                    "seconds": round(seconds, 1), "size": final.stat().st_size, "at": time.time()})
    publish.autopilot(cid)


# ---------- Kanäle ----------

def _check(key: str) -> None:
    if key == "discover":
        ask = db.get("notes", "discover")
        db.put_note("discover", {**ask, "programs": rights.discover(ask["topic"], ask["language"]), "running": False,
                                 "at": time.time()})
    elif db.get("channels", key):
        rights.check(key)
        release(key)


def release(cid: str) -> None:
    """Startet wartende Projekte, sobald ihr Kanal grün ist."""
    if rights.status(db.get("channels", cid)) != "green":
        return
    for project in db.projects():
        if project.get("channelId") == cid and project["status"] == "rights":
            db.update("projects", project["id"], status="queued", step="Wartet auf Start", progress=0, error=None)
            dispatch(project)


# ---------- Schleifen ----------

def _loop(jobs: queue.Queue, work, table: str) -> None:
    while True:
        key = jobs.get()
        _guard(key, work, table)
        jobs.task_done()


def _guard(key: str, work, table: str) -> None:
    try:
        work(key)
    except Cancelled:
        db.update("projects", key, status="failed", step="Abgebrochen", error="Du hast den Vorgang abgebrochen.")
    except Hold:
        db.update("projects", key, status="rights", step="Wartet auf Freigabe", progress=0)
    except Exception as error:
        if not isinstance(error, UserError):
            traceback.print_exc()
        message = str(error) if isinstance(error, UserError) else f"Unerwarteter Fehler: {error}"
        if table == "projects":
            db.update("projects", key, status="failed", step="Fehlgeschlagen", error=message)
        elif table == "channels":
            if key == "discover":
                db.put_note(key, {**db.get("notes", key), "running": False, "error": message})
            else:
                db.update("channels", key, checking=False, error=message)
        else:
            db.update("clips", key, render={"status": "failed", "progress": 0, "error": message})
    finally:
        cancelled.discard(key)


def _migrate_presets() -> None:
    """Version 2: Pausen werden nicht mehr von selbst geschnitten, auch nicht in früher gespeicherten Styles."""
    if USER_PRESETS.exists():
        book = json.loads(USER_PRESETS.read_text("utf-8"))
        if book.get("version", 1) < 2:
            for item in book["presets"]:
                item["pacing"]["removeSilence"] = False
            USER_PRESETS.write_text(json.dumps({**book, "version": 2}, ensure_ascii=False, indent=2), "utf-8")


def boot() -> None:
    _migrate_presets()
    for project in db.projects():
        if project["status"] in ("queued", "running") and (PROJECTS / project["id"] / "recording.ts").exists():
            db.update("projects", project["id"], status="running", recording=False, step="Aufnahme wird gespeichert")
            threading.Thread(target=_guard, daemon=True, args=(project["id"], lambda pid: _rescue(
                pid, PROJECTS / pid, "Die App wurde während der Aufnahme beendet. Gespeichert ist alles bis dahin."), "projects")).start()
        elif project["status"] in ("queued", "running"):
            db.update("projects", project["id"], status="failed", step="Unterbrochen",
                      error="Die App wurde währenddessen beendet. Starte die Analyse erneut.")
    for clip in db.all_clips():
        if (clip.get("render") or {}).get("status") in ("queued", "running"):
            db.update("clips", clip["id"], render=None)
    for channel in db.channels():
        if channel["checking"] or "API-Key" in (channel["error"] or ""):
            db.update("channels", channel["id"], checking=False, error=None)
    if (search := db.get("notes", "discover")) and search["running"]:
        db.put_note("discover", {**search, "running": False, "error": "Die Suche wurde unterbrochen."})
    threading.Thread(target=publish.loop, daemon=True).start()
    import trends  # erst hier, weil beide dieses Modul benutzen
    import watch
    trends.boot()
    threading.Thread(target=watch.loop, daemon=True).start()
    threading.Thread(target=_loop, args=(checks, _check, "channels"), daemon=True).start()
    threading.Thread(target=_loop, args=(analysis, _analyze, "projects"), daemon=True).start()
    threading.Thread(target=_loop, args=(renders, _render, "clips"), daemon=True).start()
