"""Pfade, Umgebungsvariablen und gemeinsame Hilfen."""
import os
import shutil
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

DATA = Path(os.getenv("CLIP_STUDIO_DATA") or ROOT / "data").resolve()
PROJECTS = DATA / "projects"
ASSETS = DATA / "assets"
EXPORTS = DATA / "exports"
for folder in (PROJECTS, ASSETS, EXPORTS):
    folder.mkdir(parents=True, exist_ok=True)

DEFAULT_PRESETS = ROOT / "config" / "style-preset.json"
USER_PRESETS = DATA / "style-preset.json"
FACE_MODEL = Path(__file__).parent / "models" / "face_detection_yunet_2023mar.onnx"
RENDER_SCRIPT = ROOT / "web" / "scripts" / "render.mjs"

HOST = "127.0.0.1"
PORT = int(os.getenv("WORKER_PORT", "8787"))

CLAUDE_MODEL = os.getenv("CLAUDE_MODEL") or "claude-sonnet-5-6"
TRANSCRIBE_ENGINE = os.getenv("TRANSCRIBE_ENGINE") or "local"
WHISPER_MODEL = os.getenv("WHISPER_MODEL") or "small"

RATE = 16000          # Abtastrate der Analyse-Tonspur
PAD = 10.0            # Reserve vor/nach jedem Clip zum Nachjustieren
MIN_CLIP, MAX_CLIP = 15.0, 58.0


class UserError(Exception):
    """Fehler mit einer Meldung, die so im UI angezeigt werden darf."""


class Cancelled(Exception):
    pass


def has(binary: str) -> bool:
    return shutil.which(binary) is not None


def require_ffmpeg() -> None:
    if not (has("ffmpeg") and has("ffprobe")):
        raise UserError("ffmpeg fehlt. Installiere es (siehe README) und starte die App neu.")
