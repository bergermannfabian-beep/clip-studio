"""Gesichter finden: feste Facecam für Split-Screen, Kamerafahrt für den 9:16-Crop."""
import subprocess
from pathlib import Path

import cv2
import numpy as np

from settings import FACE_MODEL

FPS = 4
WIDTH = 640
FACE_BOX_ASPECT = 1080 / 768  # Facecam-Feld bei 40 % Höhe


def _frames(video: Path, height: int):
    size = WIDTH * height * 3
    with subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(video), "-an", "-vf",
                           f"fps={FPS},scale={WIDTH}:{height}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                          stdout=subprocess.PIPE) as proc:
        while len(data := proc.stdout.read(size)) == size:
            yield np.frombuffer(data, np.uint8).reshape(height, WIDTH, 3)


def _mouth(frame, face):
    x, y, w, h = face[:4]
    patch = frame[max(0, int(y + h * 0.6)): int(y + h * 1.05), max(0, int(x + w * 0.2)): int(x + w * 0.8)]
    if patch.size == 0:
        return None
    return cv2.resize(cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY), (24, 12)).astype(np.float32)


def detect(video: Path, src_w: int, src_h: int) -> dict:
    height = max(2, round(WIDTH * src_h / src_w / 2) * 2)
    detector = cv2.FaceDetectorYN.create(str(FACE_MODEL), "", (WIDTH, height), 0.7, 0.3, 50)
    tracks: list[dict] = []
    stills: list[np.ndarray] = []
    count = 0
    for index, frame in enumerate(_frames(video, height)):
        count = index + 1
        if index % 6 == 0:
            stills.append(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
        _, faces = detector.detect(frame)
        used = set()
        for face in sorted(faces if faces is not None else [], key=lambda f: -f[2] * f[3])[:6]:
            cx, cy, w = face[0] + face[2] / 2, face[1] + face[3] / 2, face[2]
            near = [t for i, t in enumerate(tracks) if i not in used and index - t["last"] <= FPS * 4
                    and abs(t["x"] - cx) < 1.2 * w and abs(t["y"] - cy) < 1.2 * w and 0.5 < t["w"] / w < 2]
            if near:
                track = min(near, key=lambda t: abs(t["x"] - cx) + abs(t["y"] - cy))
            else:
                track = {"points": {}, "energy": {}, "patch": None}
                tracks.append(track)
            used.add(next(i for i, t in enumerate(tracks) if t is track))
            patch = _mouth(frame, face)
            if patch is not None and track["patch"] is not None and track.get("last") == index - 1:
                track["energy"][index] = float(np.abs(patch - track["patch"]).mean())
            track.update(x=cx, y=cy, w=w, last=index, patch=patch)
            track["points"][index] = (cx / WIDTH, cy / height, w / WIDTH, face[3] / height)
    tracks = [t for t in tracks if len(t["points"]) >= max(3, FPS)]
    return {"faceRect": _facecam(tracks, count, src_w / src_h, stills), "cropTrack": _camera(tracks, count)}


def _facecam(tracks: list[dict], count: int, aspect: float, stills: list) -> dict | None:
    """Kleine, ortsfeste Gesichter sind eine Facecam-Einblendung."""
    best = None
    for track in tracks:
        p = np.array(list(track["points"].values()))
        x, y, w, h = np.median(p, axis=0)
        if len(p) < count * 0.4 or w > 0.15 or p[:, 0].std() > 0.04 or p[:, 1].std() > 0.06:
            continue
        if best is None or len(p) * w > best[0]:
            best = (len(p) * w, x, y, w)
    if not best:
        return None
    _, x, y, w = best
    h = w * aspect * 1.25
    cam = _overlay(stills, x, y, w, h)
    if cam:  # größtes passendes Feld innerhalb der erkannten Einblendung
        x0, y0, x1, y1 = cam
        rw = min(x1 - x0, (y1 - y0) * FACE_BOX_ASPECT / aspect, w * 5)
    else:
        x0, y0, x1, y1 = 0.0, 0.0, 1.0, 1.0
        rw = min(0.6, w * 3.2)
    rh = min(1.0, rw * aspect / FACE_BOX_ASPECT)
    left = float(np.clip(x - rw / 2, x0, max(x0, x1 - rw)))
    top = float(np.clip(y - rh * 0.46, y0, max(y0, y1 - rh)))
    return {"x": round(left, 4), "y": round(top, 4), "w": round(float(rw), 4), "h": round(float(rh), 4)}


def _overlay(stills: list, x: float, y: float, w: float, h: float):
    """Sucht den Rand der Facecam: Kanten, die über alle Bilder an derselben Stelle stehen bleiben."""
    if len(stills) < 5:
        return None
    stack = np.stack(stills[:60]).astype(np.int16)
    rows, cols = stack.shape[1:]
    left, right = (x - w / 2) * cols, (x + w / 2) * cols
    top, bottom = (y - h / 2) * rows, (y + h / 2) * rows
    ys = slice(max(0, int(top)), min(rows, int(bottom)))
    xs = slice(max(0, int(left)), min(cols, int(right)))
    # Anteil der Bilder x Kantenpunkte, an denen ein deutlicher Sprung liegt
    vertical = (np.abs(np.diff(stack[:, ys, :], axis=2)) > 10).mean((0, 1))
    horizontal = (np.abs(np.diff(stack[:, :, xs], axis=1)) > 10).mean((0, 2))

    def edge(profile, start, stop):
        """Von außen gesehen stärkste durchgehende Kante, sonst der Bildrand."""
        lo, hi = sorted((int(start), int(stop)))
        lo, hi = max(0, lo), min(len(profile), hi)
        if hi - lo < 2:
            return None
        i = lo + int(profile[lo:hi].argmax())
        return i + 1 if profile[i] > 0.6 else None

    reach = (right - left) * 5
    sides = [edge(vertical, left - reach, left - 2), edge(horizontal, top - reach, top - 2),
             edge(vertical, right + 2, right + reach), edge(horizontal, bottom + 2, bottom + reach)]
    if sum(s is not None for s in sides) < 2:
        return None
    x0, y0 = (sides[0] or 0) / cols, (sides[1] or 0) / rows
    x1, y1 = (sides[2] or cols) / cols, (sides[3] or rows) / rows
    inset = 2 / cols  # Rahmenlinie nicht mitnehmen
    x0, x1, y0, y1 = x0 + inset, x1 - inset, y0 + inset * cols / rows, y1 - inset * cols / rows
    if not (1.3 * w < x1 - x0 < 0.6 and y1 - y0 < 0.85):
        return None
    return x0, y0, x1, y1


def _camera(tracks: list[dict], count: int) -> list[dict]:
    """Ruhige Kamera: folgt dem aktiven Sprecher, bewegt sich nur bei echtem Bedarf."""
    if not tracks:
        return []
    window = FPS
    current, held, target, x = None, 0, None, 0.5
    out: list[dict] = []
    for i in range(count):
        ranking = []
        for track in tracks:
            near = [k for k in range(i - window, i + window + 1) if k in track["points"]]
            if not near:
                continue
            size = np.mean([track["points"][k][2] for k in near])
            energy = np.mean([track["energy"].get(k, 0) for k in near])
            ranking.append((size * (1 + energy / 6) * len(near), track, near))
        held += 1
        cut = False
        if ranking:
            top = max(ranking, key=lambda r: r[0])
            mine = next((r for r in ranking if r[1] is current), None)
            if mine is None or (top[1] is not current and held > FPS * 1.5 and top[0] > mine[0] * 1.35):
                cut = current is not None
                current, held, mine = top[1], 0, top
            face_x = float(np.mean([current["points"][k][0] for k in mine[2]]))
            if target is None or cut:
                target = x = face_x
            elif abs(face_x - target) > 0.035:  # Totzone gegen Zittern
                target = face_x
        elif target is None:
            target = 0.5
        x = x + (target - x) * 0.35
        out.append({"t": round(i / FPS, 3), "x": round(x, 4), "cut": cut})
    # Unveränderte Punkte weglassen
    return [p for i, p in enumerate(out) if i in (0, len(out) - 1) or p["cut"] or
            abs(p["x"] - out[i - 1]["x"]) > 1e-3 or abs(out[i + 1]["x"] - p["x"]) > 1e-3 or out[i + 1]["cut"]]
