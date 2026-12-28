"""Download (yt-dlp) und ffmpeg-Schritte."""
import json
import math
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import urlparse

import httpx
import numpy as np

from settings import RATE, UserError, require_ffmpeg

HOSTS = ("youtube.com", "youtu.be", "twitch.tv")


def check_url(url: str) -> str:
    url = url.strip()
    if "://" not in url:
        url = "https://" + url
    host = (urlparse(url).hostname or "").lower()
    if not any(host == h or host.endswith("." + h) for h in HOSTS):
        raise UserError("Bitte gib einen YouTube- oder Twitch-Link ein.")
    return url


def run(args: list[str]) -> str:
    done = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if done.returncode:
        tail = "\n".join(done.stderr.strip().splitlines()[-4:])
        raise UserError(f"{Path(args[0]).name} ist fehlgeschlagen: {tail}")
    return done.stdout


def ffmpeg(*args) -> None:
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *map(str, args)])


def probe(path: Path) -> dict:
    info = json.loads(run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]))
    video = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
    audio = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    fps = 30.0
    if video:
        num, den = video.get("avg_frame_rate", "30/1").split("/")
        fps = float(num) / float(den) if float(den) else 30.0
    return {
        "duration": float(info["format"].get("duration") or 0),
        "width": int(video["width"]) if video else 0,
        "height": int(video["height"]) if video else 0,
        "fps": fps,
        "hasAudio": audio is not None,
        "hasVideo": video is not None,
    }


# ---------- yt-dlp ----------

def friendly(error: Exception) -> UserError:
    text = re.sub(r"\x1b\[[0-9;]*m", "", str(error))
    low = text.lower()
    rules = [
        (("confirm your age", "age-restricted", "inappropriate for some users"),
         "Das Video ist altersbeschränkt und kann nicht geladen werden. Lade die Originaldatei hoch."),
        (("not a bot", "http error 429", "too many requests"),
         "YouTube blockiert gerade automatische Zugriffe. Warte etwas oder lade die Originaldatei hoch."),
        (("subscriber", "sub-only"), "Dieses VOD ist nur für Abonnenten sichtbar."),
        (("private video",), "Das Video ist privat."),
        (("members-only", "join this channel"), "Das Video ist nur für Kanalmitglieder sichtbar."),
        (("drm",), "Das Video ist kopiergeschützt und kann nicht geladen werden."),
        (("does not exist", "http error 404", "video unavailable", "has been removed", "no longer available"),
         "Das Video gibt es nicht mehr. Twitch löscht VODs nach einiger Zeit automatisch."),
        (("not available in your country", "geo"), "Das Video ist in deinem Land nicht verfügbar."),
        (("not currently live", "is offline"), "Der Kanal ist gerade nicht live."),
        (("live event will begin", "premieres in"), "Das Video ist noch nicht gestartet."),
        (("ffmpeg is not installed", "ffmpeg not found"), "ffmpeg fehlt. Installiere es (siehe README)."),
        (("failed to resolve", "getaddrinfo", "timed out", "tunnel connection failed", "connection"),
         "Keine Verbindung zu YouTube oder Twitch. Prüfe dein Internet."),
    ]
    for keys, message in rules:
        if any(k in low for k in keys):
            return UserError(message)
    return UserError("Download fehlgeschlagen: " + text.replace("ERROR: ", "")[:300]
                     + " – Tipp: yt-dlp aktualisieren mit „npm run update-ytdlp“.")


def _ydl(options: dict):
    import yt_dlp

    class Quiet:
        def debug(self, _): pass
        info = warning = error = debug

    return yt_dlp.YoutubeDL({
        "quiet": True, "no_warnings": True, "noprogress": True, "noplaylist": True,
        "logger": Quiet(), "js_runtimes": {"deno": {}, "node": {}}, "retries": 5, **options,
    })


def fetch_info(url: str, live: bool = False) -> dict:
    try:
        with _ydl({"skip_download": True}) as ydl:
            info = ydl.sanitize_info(ydl.extract_info(url, download=False))
    except Exception as error:
        raise friendly(error) from error
    if info.get("_type") == "playlist":
        raise UserError("Das ist eine Playlist oder ein Kanal. Bitte gib ein einzelnes Video an.")
    if info.get("is_live") and not live:
        raise UserError("Der Stream läuft noch. Warte, bis das VOD fertig ist.")
    return info


def fetch_channel(url: str) -> dict:
    try:
        with _ydl({"extract_flat": True, "playlistend": 1, "noplaylist": False}) as ydl:
            return ydl.sanitize_info(ydl.extract_info(url, download=False))
    except Exception as error:
        raise friendly(error) from error


def _download(url: str, folder: Path, name: str, options: dict, hook=None) -> Path:
    require_ffmpeg()
    for old in folder.glob(f"{name}.*"):
        old.unlink()
    try:
        with _ydl({"outtmpl": str(folder / f"{name}.%(ext)s").replace("\\", "/"),
                   "progress_hooks": [hook] if hook else [], **options}) as ydl:
            ydl.extract_info(url, download=True)
    except Exception as error:
        from settings import Cancelled
        if isinstance(error, Cancelled):
            raise
        raise friendly(error) from error
    files = [f for f in folder.glob(f"{name}.*") if f.suffix not in (".part", ".ytdl")]
    if not files:
        raise UserError("Der Download hat keine Datei geliefert.")
    return max(files, key=lambda f: f.stat().st_size)


def _section(start: float, end: float) -> dict:
    from yt_dlp.utils import download_range_func
    return {"download_ranges": download_range_func(None, [(max(0.0, start), end)])}


def download_audio(url: str, folder: Path, section: tuple[float, float] | None, hook) -> Path:
    options = {"format": "bestaudio/worst[acodec!=none]/worst"}
    if section:
        options.update(_section(*section))
    return _download(url, folder, "audio-src", options, hook)


def download_segment(url: str, folder: Path, name: str, start: float, end: float) -> Path:
    options = {
        "format": "bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b",
        "format_sort": ["res:1080", "fps", "vcodec:h264"],
        "merge_output_format": "mkv",
        **_section(start, end),
    }
    return _download(url, folder, name, options)


QUALITY = {"best": 4320, "1080": 1080, "720": 720}


def download_full(url: str, folder: Path, quality: str, hook) -> Path:
    """Ganzes Video als MP4 oder nur der Ton als M4A."""
    if quality == "audio":
        return _download(url, folder, "video", {"format": "ba[ext=m4a]/ba/b", "postprocessors": [
            {"key": "FFmpegExtractAudio", "preferredcodec": "m4a"}]}, hook)
    top = QUALITY[quality]
    h264 = "" if quality == "best" else f"bv*[height<={top}][vcodec^=avc1]+ba[ext=m4a]/"
    return _download(url, folder, "video", {
        "format": f"{h264}bv*[height<={top}]+ba/b[height<={top}]/bv*+ba/b",
        "merge_output_format": "mp4", "postprocessors": [{"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"}]}, hook)


def live_source(info: dict, quality: str) -> dict:
    """Adresse des laufenden Streams mit Bild und Ton in der gewünschten Größe."""
    top = QUALITY.get(quality, 1080)
    both = [f for f in info.get("formats") or [] if f.get("url") and "m3u8" in (f.get("protocol") or "")
            and f.get("vcodec") != "none" and f.get("acodec") != "none"]
    if not both:
        raise UserError("Dieser Livestream lässt sich nicht aufnehmen.")
    fitting = [f for f in both if (f.get("height") or 0) <= top]
    return max(fitting, key=lambda f: (f.get("height") or 0, f.get("tbr") or 0)) if fitting else min(both, key=lambda f: f.get("height") or 0)


def start_recording(source: dict, target: Path) -> subprocess.Popen:
    """Nimmt in eine TS-Datei auf: Die bleibt auch nach einem Absturz lesbar."""
    headers = "".join(f"{k}: {v}\r\n" for k, v in (source.get("http_headers") or {}).items())
    return subprocess.Popen(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *(["-headers", headers] if headers else []),
                             "-rw_timeout", "30000000", "-i", source["url"], "-map", "0:v:0", "-map", "0:a:0", "-c", "copy",
                             "-f", "mpegts", str(target)], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def finish_recording(source: Path, target: Path) -> None:
    ffmpeg("-i", source, "-c", "copy", "-bsf:a", "aac_adtstoasc", "-movflags", "+faststart", target)


def latest(channel: dict) -> list[dict]:
    """Neueste Videos eines Kanals, neuestes zuerst."""
    if channel["platform"] == "twitch":
        return twitch_vods(channel["id"].split(":", 1)[1])[:5]
    key = channel["id"].split(":", 1)[1]
    base = f"https://www.youtube.com/channel/{key}" if key.startswith("UC") else channel["url"]
    try:
        with _ydl({"extract_flat": "in_playlist", "playlistend": 5, "noplaylist": False}) as ydl:
            info = ydl.sanitize_info(ydl.extract_info(f"{base}/videos", download=False))
    except Exception as error:
        raise friendly(error) from error
    return [{"url": f"https://www.youtube.com/watch?v={e['id']}", "title": e.get("title") or "Ohne Titel",
             "duration": e.get("duration") or 0} for e in info.get("entries") or []
            if e.get("id") and e.get("live_status") not in ("is_live", "is_upcoming")]


def twitch_clips(login: str, hours: int) -> list[dict]:
    """Clips, die Zuschauer auf Twitch erstellt haben, neueste zuerst."""
    import time
    span = "24hr" if hours <= 24 else "7d"
    try:
        with _ydl({"extract_flat": "in_playlist", "playlistend": 200, "noplaylist": False}) as ydl:
            info = ydl.sanitize_info(ydl.extract_info(f"https://www.twitch.tv/{login}/clips?filter=clips&range={span}", download=False))
    except Exception as error:
        raise friendly(error) from error
    oldest = time.time() - hours * 3600
    found = [{"id": urlparse(e["url"]).path.rstrip("/").split("/")[-1], "url": e["url"], "title": e.get("title") or "Twitch-Clip", "views": e.get("view_count") or 0,
              "at": e.get("timestamp") or 0, "duration": e.get("duration") or 0}
             for e in info.get("entries") or [] if e and e.get("id") and e.get("url")]
    return sorted((c for c in found if c["at"] >= oldest), key=lambda c: -c["at"])


def twitch_socials(login: str) -> list[str]:
    """Links, die der Streamer selbst auf seiner Twitch-Seite unter „Über mich“ eingetragen hat."""
    query = "query($login: String!) { user(login: $login) { channel { socialMedias { url } } } }"
    reply = httpx.post("https://gql.twitch.tv/gql", headers={"Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko"},
                       json={"query": query, "variables": {"login": login}}, timeout=10)
    reply.raise_for_status()
    channel = ((reply.json().get("data") or {}).get("user") or {}).get("channel") or {}
    return [m["url"] for m in channel.get("socialMedias") or [] if m and m.get("url")]


def download_clip(url: str, folder: Path, name: str) -> Path:
    return _download(url, folder, name, {"format": "b[height<=1080]/bv*[height<=1080]+ba/b/bv*+ba"})


def twitch_vods(channel: str) -> list[dict]:
    match = re.search(r"(?:twitch\.tv/)?@?([A-Za-z0-9_]{3,25})/?(?:videos.*)?$", channel.strip())
    if not match:
        raise UserError("Das ist kein gültiger Twitch-Kanalname.")
    name = match.group(1)
    if os.getenv("TWITCH_CLIENT_ID") and os.getenv("TWITCH_CLIENT_SECRET"):
        return _helix_vods(name)
    try:
        with _ydl({"extract_flat": "in_playlist", "playlistend": 12, "noplaylist": False}) as ydl:
            info = ydl.sanitize_info(
                ydl.extract_info(f"https://www.twitch.tv/{name}/videos?filter=archives&sort=time", download=False))
    except Exception as error:
        raise friendly(error) from error
    return [{
        "url": e.get("url"), "title": e.get("title") or "Ohne Titel", "duration": e.get("duration") or 0,
        "date": e.get("timestamp"), "thumbnail": e.get("thumbnail") or next(
            (t.get("url") for t in reversed(e.get("thumbnails") or [])), None),
    } for e in info.get("entries") or [] if e.get("url")]


def _helix_vods(name: str) -> list[dict]:
    client = os.environ["TWITCH_CLIENT_ID"]
    try:
        token = httpx.post("https://id.twitch.tv/oauth2/token", data={
            "client_id": client, "client_secret": os.environ["TWITCH_CLIENT_SECRET"],
            "grant_type": "client_credentials"}, timeout=15)
        token.raise_for_status()
        headers = {"Client-Id": client, "Authorization": "Bearer " + token.json()["access_token"]}
        with httpx.Client(base_url="https://api.twitch.tv/helix", headers=headers, timeout=15) as api:
            users = api.get("/users", params={"login": name}).raise_for_status().json()["data"]
            if not users:
                raise UserError(f"Den Twitch-Kanal „{name}“ gibt es nicht.")
            videos = api.get("/videos", params={"user_id": users[0]["id"], "type": "archive", "first": 12})
            videos.raise_for_status()
    except httpx.HTTPStatusError as error:
        raise UserError("Twitch hat die Anfrage abgelehnt. Prüfe TWITCH_CLIENT_ID und TWITCH_CLIENT_SECRET.") from error
    except httpx.HTTPError as error:
        raise UserError("Twitch ist nicht erreichbar.") from error

    def seconds(text: str) -> int:
        parts = dict((unit, int(n)) for n, unit in re.findall(r"(\d+)([hms])", text))
        return parts.get("h", 0) * 3600 + parts.get("m", 0) * 60 + parts.get("s", 0)

    from datetime import datetime
    return [{
        "url": v["url"], "title": v["title"], "duration": seconds(v["duration"]),
        "date": datetime.fromisoformat(v["created_at"].replace("Z", "+00:00")).timestamp(),
        "thumbnail": v["thumbnail_url"].replace("%{width}", "320").replace("%{height}", "180") or None,
    } for v in videos.json()["data"]]


# ---------- Analyse-Ton und Clip-Segmente ----------

def to_pcm(source: Path, target: Path, section: tuple[float, float] | None = None) -> None:
    require_ffmpeg()
    cut = ["-ss", section[0], "-t", section[1] - section[0]] if section else []
    ffmpeg(*cut, "-i", source, "-vn", "-ac", 1, "-ar", RATE, "-f", "s16le", target)


def cut_local(source: Path, target: Path, start: float, end: float, fps: int) -> None:
    normalize(source, target, fps, ["-ss", start, "-t", end - start])


def normalize(source: Path, target: Path, fps: int, seek: list | None = None) -> None:
    """Konstante Bildrate, H.264, dichte Keyframes: Vorschau und Render springen dann exakt."""
    ffmpeg(*(seek or []), "-i", source, "-map", "0:v:0", "-map", "0:a:0",
           "-vf", "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,"
                  f"fps={fps},format=yuv420p",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", 18, "-g", fps // 2,
           "-c:a", "aac", "-b:a", "192k", "-ar", 48000, "-ac", 2, "-af", "aresample=async=1:first_pts=0",
           "-movflags", "+faststart", target)


def align(segment: Path, pcm: np.ndarray, pcm_start: float, guess: float, slack: float = 12.0) -> float:
    """Findet per Kreuzkorrelation, an welcher Stelle des Originals das Segment wirklich beginnt.

    yt-dlp schneidet ohne Neukodierung am nächsten Keyframe; der Ton verrät den exakten Versatz.
    """
    step = 4  # 4 kHz reicht
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(segment), "-vn", "-ac", "1", "-ar", str(RATE),
                          "-f", "s16le", "-"], capture_output=True).stdout
    seg = np.frombuffer(raw, np.int16)
    seg = seg[: len(seg) // step * step].reshape(-1, step).mean(1)[: 40 * RATE // step]
    first = max(0, int((guess - slack - pcm_start) * RATE))
    ref = np.asarray(pcm[first: first + int((2 * slack) * RATE) + len(seg) * step], dtype=np.float32)
    ref = ref[: len(ref) // step * step].reshape(-1, step).mean(1)
    if len(seg) < RATE or len(ref) < len(seg):
        return guess
    seg, ref = seg - seg.mean(), ref - ref.mean()
    size = 1 << int(np.ceil(np.log2(len(ref) + len(seg))))
    corr = np.fft.irfft(np.fft.rfft(ref, size) * np.conj(np.fft.rfft(seg, size)), size)[: len(ref) - len(seg) + 1]
    power = np.cumsum(np.concatenate([[0.0], ref.astype(np.float64) ** 2]))
    norm = np.sqrt((power[len(seg):] - power[: -len(seg)])[: len(corr)] * float((seg ** 2).sum())) + 1e-9
    score = corr / norm
    best = int(score.argmax())
    if score[best] < 0.3:
        return guess
    return pcm_start + (first + best * step) / RATE


# ---------- Finaler Export ----------

def _loudness(args: list, graph: str, lufs: float) -> dict:
    done = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *map(str, args), "-filter_complex",
                           f"{graph}loudnorm=I={lufs}:TP=-1.5:LRA=11:print_format=json[out]",
                           "-map", "[out]", "-f", "null", "-"], capture_output=True, text=True,
                          encoding="utf-8", errors="replace")
    match = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", done.stderr)
    if not match:
        raise UserError("Die Lautstärke konnte nicht gemessen werden.")
    return json.loads(match.group(0))


def _integrated(path: Path) -> float:
    """Integrierte Lautheit nach EBU R128 der fertigen Datei."""
    done = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-vn", "-af", "ebur128",
                           "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    values = re.findall(r"^\s+I:\s+(-?[\d.]+) LUFS", done.stderr, re.M)
    if not values:
        raise UserError("Die Lautstärke konnte nicht gemessen werden.")
    return float(values[-1])


def finish(rendered: Path, target: Path, lufs: float, music: Path | None, music_db: float, duration: float,
           outro: tuple[Path, float, float] | None = None) -> float:
    """Mischt optional den Ton des Abspanns (Datei, Start, Lautstärke 0 bis 1) und Musik dazu, normalisiert zweistufig und gibt die gemessene Lautheit zurück."""
    inputs: list = ["-i", rendered]
    voice = "[0:a]aresample=48000"
    if outro:  # richtet sich nach dem Clip, damit der Abspann nach leisen Clips nicht knallt
        source, start, volume = outro
        level = _loudness(["-t", start, "-i", rendered], "[0:a]", lufs)["input_i"]
        tone = _loudness(["-i", source], "[0:a]", lufs)["input_i"]
        shift = (float(level) - float(tone) if level != "-inf" else 0) + 20 * math.log10(max(volume, 0.001) / 0.8) - 1
        inputs += ["-i", source]
        voice = (f"[0:a]aresample=48000,aformat=channel_layouts=stereo[c];[1:a]aresample=48000,volume={shift:.2f}dB,"
                 f"adelay={round(start * 1000)}:all=1[o];[c][o]amix=inputs=2:duration=first:normalize=0")
    if music:
        inputs += ["-stream_loop", -1, "-i", music]
        first = _loudness(inputs[:4 if outro else 2], f"{voice},", lufs)
        gain = lufs - float(first["input_i"]) if first["input_i"] != "-inf" else 0
        bed = _loudness(["-i", music], "[0:a]", music_db)
        bed_gain = music_db - float(bed["input_i"]) if bed["input_i"] != "-inf" else 0
        fade = max(0.0, duration - 1.5)
        graph = (f"{voice},volume={gain:.2f}dB[v];[{2 if outro else 1}:a]aresample=48000,volume={bed_gain:.2f}dB,"
                 f"atrim=0:{duration:.3f},afade=t=out:st={fade:.3f}:d=1.5[m];"
                 "[v][m]amix=inputs=2:duration=first:normalize=0,")
    else:
        graph = voice + ","
    m = _loudness(inputs, graph, lufs)
    if m["input_i"] == "-inf":
        norm = "anull"
    else:
        norm = ""
    gain = lufs - float(m["input_i"]) if not norm else 0.0
    for _ in range(7):  # konstante Verstärkung plus Limiter, danach fein nachstellen
        chain = norm or f"volume={gain:.2f}dB,alimiter=limit=0.8:level=false:attack=2:release=60"
        ffmpeg(*inputs, "-filter_complex", f"{graph}{chain}[out]", "-map", "0:v:0", "-map", "[out]",
               "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", 48000, "-t", f"{duration:.3f}",
               "-movflags", "+faststart", target)
        result = _integrated(target)
        if norm or abs(result - lufs) <= 0.15:
            break
        gain += (lufs - result) * 1.5  # der Limiter schluckt einen Teil
    if not norm and abs(result - lufs) > 0.7:  # Limiter hat zu viel gekostet: dynamisch nachregeln
        ffmpeg(*inputs, "-filter_complex",
               f"{graph}loudnorm=I={lufs}:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}"
               f":measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}[out]",
               "-map", "0:v:0", "-map", "[out]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", 48000,
               "-t", f"{duration:.3f}", "-movflags", "+faststart", target)
        result = _integrated(target)
    return result
