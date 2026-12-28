"""Beobachtet freigegebene Kanäle und startet für neue Videos selbst eine Analyse."""
import time

import db
import jobs
import media
import rights
import trends
from settings import UserError

EVERY = 30 * 60       # Sekunden zwischen zwei Blicken auf einen Kanal
PER_DAY = 3           # so viele Videos pro Kanal in 24 Stunden
CLIPS, RENDER = 5, 3  # Clips suchen, davon die besten rendern


def set_watch(channel: dict, on: bool) -> dict:
    if not on:
        return db.update("channels", channel["id"], watch={**(channel.get("watch") or {}), "on": False})
    if rights.status(channel) != "green":
        raise UserError("Nur freigegebene Kanäle können automatisch durchsucht werden.")
    old = channel.get("watch") or {}
    return db.update("channels", channel["id"], watch={
        "on": True, "seen": old.get("seen"), "started": old.get("started", []), "checkedAt": 0, "error": None})


def look(channel: dict) -> None:
    """Ein Blick auf den Kanal. Beim ersten Mal wird nur das neueste Video genommen, nicht das Archiv."""
    watch = channel["watch"]
    now, error = time.time(), None
    seen, started = watch["seen"], [t for t in watch["started"] if now - t < 86400]
    try:
        latest = media.latest(channel)
        if seen is None:
            seen = [v["url"] for v in latest[1:]]
        known = set(seen) | {p["url"] for p in db.projects() if p["url"] and not p["options"].get("mode")}
        for video in reversed([v for v in latest if v["url"] not in known]):  # ältestes zuerst
            if len(started) >= PER_DAY:
                break
            if 0 < video["duration"] < 60:
                seen.append(video["url"])
                continue
            try:
                media.fetch_info(video["url"])  # laufende Streams melden hier einen Fehler und kommen später dran
            except UserError as problem:
                error = f"„{video['title'][:60]}“: {problem}"
                continue
            jobs.start(jobs.new_project("url", video["title"], {"count": CLIPS, "autoRender": RENDER, "auto": True}, url=video["url"]))
            seen.append(video["url"])
            started.append(now)
    except UserError as problem:
        error = str(problem)
    current = db.get("channels", channel["id"])
    if current:
        db.update("channels", channel["id"], watch={**watch, "on": current["watch"]["on"], "seen": seen and seen[-200:],
                                                    "started": started, "checkedAt": now, "error": error})


def set_clips(channel: dict, on: bool) -> dict:
    if on and channel["platform"] != "twitch":
        raise UserError("Clips gibt es nur bei Twitch-Kanälen.")
    if on and rights.status(channel) != "green":
        raise UserError("Nur freigegebene Kanäle können automatisch durchsucht werden.")
    return db.update("channels", channel["id"], clipWatch={"on": on, "checkedAt": 0, "error": None})


def look_clips(channel: dict) -> None:
    """Holt neue Twitch-Clips der letzten 24 Stunden, höchstens 10 auf einmal."""
    error = None
    if any(p.get("channelId") == channel["id"] and p["options"].get("mode") == "clips" and p["status"] in ("queued", "running")
           for p in db.projects()):
        return
    try:
        mine = {p["id"] for p in db.projects() if p.get("channelId") == channel["id"]}
        known = {c.get("twitchId") for c in db.all_clips() if c["projectId"] in mine}
        if any(c["id"] not in known for c in media.twitch_clips(channel["id"].split(":", 1)[1], 24)):
            jobs.start({**jobs.new_project("url", f"Twitch-Clips von {channel['name']}", {
                "mode": "clips", "hours": 24, "count": 10, "order": "new", "auto": True}, url=channel["url"]),
                "channelId": channel["id"]})
    except UserError as problem:
        error = str(problem)
    current = db.get("channels", channel["id"])
    if current:
        db.update("channels", channel["id"], clipWatch={**current["clipWatch"], "checkedAt": time.time(), "error": error})


def tick() -> None:
    trends.tick()
    for channel in db.channels():
        clips = channel.get("clipWatch") or {}
        if clips.get("on") and time.time() - clips["checkedAt"] >= EVERY and rights.status(channel) == "green":
            look_clips(channel)
    for channel in db.channels():
        watch = channel.get("watch") or {}
        if not watch.get("on") or time.time() - watch["checkedAt"] < EVERY or channel["checking"]:
            continue
        if rights.status(channel) != "green":
            if not channel["manual"] and channel["auto"] and channel["auto"]["verdict"] == "green":  # abgelaufen
                db.update("channels", channel["id"], checking=True)
                jobs.checks.put(channel["id"])
            continue
        look(channel)


def loop() -> None:
    while True:
        try:
            tick()
        except Exception as error:  # die Suche darf nie stehen bleiben
            print("Kanalsuche:", error)
        time.sleep(20)
