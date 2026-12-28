# Clip Studio

Findet starke Momente in YouTube-Videos, Twitch-VODs und eigenen Dateien und rendert sie als fertige 9:16-Clips für TikTok und YouTube Shorts. Alles läuft lokal auf deinem Computer.

## Installation

**Windows, einfach:** ZIP entpacken und „Clip Studio starten.bat“ doppelklicken. Die Datei installiert, was fehlt, richtet die App ein und startet sie.

**Von Hand:**

Du brauchst einmalig:

| Programm | Windows | macOS | Linux (Debian/Ubuntu) |
|---|---|---|---|
| Node.js 22 oder neuer | `winget install OpenJS.NodeJS.LTS` | `brew install node` | [nodejs.org](https://nodejs.org) |
| Python 3.10 bis 3.13 | `winget install Python.Python.3.12` | `brew install python@3.12` | `sudo apt install python3 python3-venv` |
| ffmpeg | `winget install Gyan.FFmpeg` | `brew install ffmpeg` | `sudo apt install ffmpeg` |

Öffne danach ein neues Terminal im Projektordner:

```bash
npm run setup
npm start
```

Die App öffnet sich unter http://localhost:3000. `yt-dlp`, Whisper und alle weiteren Pakete installiert das Setup selbst. Beim ersten Transkript lädt Whisper sein Modell (rund 500 MB für `small`), beim ersten Render lädt Remotion einen eigenen Chrome.

## Updates

Die App sieht beim Start und danach alle 3 Minuten im GitHub-Repository aus `config/update.json` nach. Gibt es eine neue Version, installiert sie sich selbst, sobald gerade nichts analysiert, gerendert oder hochgeladen wird. Offene Seiten laden danach neu.

- `.env`, Projekte, Styles und verbundene Konten bleiben erhalten. Eigene Änderungen am Programmcode werden überschrieben.
- Scheitert ein Update, kommt die vorherige Version zurück.
- Abschalten: mit `CLIP_UPDATES=off` starten.
- Wer in das Repository schreiben darf, kann Code auf deinem Computer ausführen. Gib niemandem Schreibrechte und schütze dein GitHub-Konto mit Zwei-Faktor-Anmeldung.

## Kostenlose KI

Die Clip-Auswahl und alle Texte übernimmt eine KI auf deinem Computer über [Ollama](https://ollama.com). Es gibt keinen Key und keine laufenden Kosten. Beim ersten Video lädt die App das Modell einmalig herunter, je nach Grafikkarte rund 4 bis 8 GB. Mit NVIDIA-Grafikkarte geht es schnell, ohne deutlich langsamer. Fehlt Ollama, wählt die App nur nach Lautstärke und Sprechtempo aus.

Die Rechte-Ampel arbeitet ohne Key von Hand: Du gibst jeden Kanal einmal frei, ein Knopf öffnet dir die passende Google-Suche.

## Einstellungen in `.env`

| Eintrag | Zweck |
|---|---|
| `LOCAL_MODEL` | Modell der kostenlosen KI. Leer: `qwen3.5:9b` ab 11 GB Grafikspeicher (NVIDIA), sonst `qwen3.5:4b` |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Freiwillig und kostenpflichtig: Claude statt der lokalen KI, dazu automatische Rechte-Suche im Web |
| `TRANSCRIBE_ENGINE` | `local` (kostenlos) oder `openai` (braucht `OPENAI_API_KEY`) |
| `WHISPER_MODEL` | `tiny`, `base`, `small`, `medium`, `large-v3` |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | Optional. Ohne Keys kommt die VOD-Liste über yt-dlp. |

Nach Änderungen die App neu starten.

## So benutzt du die App

1. Link einfügen, Twitch-Kanal eingeben oder Datei hochladen, dann „Clips automatisch finden“.
2. Clip auswählen, Anfang und Ende auf der Wellenform ziehen, Untertitel korrigieren.
3. Im Tab „Style“ den Facecam- und Gameplay-Ausschnitt prüfen.
4. Clips rendern und im Tab „Veröffentlichen“ Video, Thumbnail und Texte holen.

Unter „Styles“ änderst du Schrift, Farben, Tempo, Wasserzeichen und Musik. Die mitgelieferten Styles stehen in `config/style-preset.json`, deine Änderungen in `data/style-preset.json`.

## Automatisch neue Videos clippen

Unter „Kanäle“ hat jeder grüne Kanal den Schalter „Neue Videos automatisch clippen“. Die App startet mit dem neuesten Video, sieht danach alle 30 Minuten nach und nimmt höchstens 3 Videos pro Kanal und Tag. Sie sucht 5 Clips und rendert die 3 besten. Laufende Streams kommen dran, sobald sie beendet sind. Zusammen mit dem Autopiloten im Planer läuft alles bis zum Upload von selbst. Der Computer muss dafür an sein.

## Top-Clips aus ganz Deutschland

Unter „Top-Clips“ sucht ein Knopf die besten Clips deutschsprachiger Kanäle, von 24 Stunden bis 1 Woche, auf Wunsch nur von kleinen (unter 100 Zuschauer), mittleren oder großen (ab 1.000) Kanälen. „Gemischt“ wechselt zwischen allen Größen ab, höchstens zwei Clips pro Streamer.

- Einmalig nötig ist ein Twitch-Entwicklerzugang. Die Seite führt dich durch die Einrichtung.
- Twitch kennt nur die Sprache, nicht das Land. Kanäle aus Österreich und der Schweiz sind also dabei.
- Die App sammelt Kanäle, die gerade live sind, und merkt sie sich 60 Tage. Abends findet sie mehr als nachts, und mit jeder Suche wird die Liste vollständiger. Wirklich alle Kanäle erfasst sie nie.
- Pro Suche fragt sie bis zu 1.200 Kanäle ab, das dauert einige Minuten.
- Die Liste zeigt alle Clips. Laden kannst du nur die von freigegebenen Kanälen.

## Twitch-Clips laden

Auf der Startseite unter „Twitch-Clips laden“ einen Kanal eingeben. Zeitraum: letzte 24 Stunden bis 1 Woche, sortiert nach neuesten oder meistgesehenen, bis zu 50 auf einmal. Jeder Clip wird geladen, untertitelt und ins Hochformat gebracht. Schon geladene Clips werden übersprungen. Unter „Kanäle“ holt „Neue Twitch-Clips automatisch laden“ alle 30 Minuten neue. Die Clips bleiben ungeschnitten, weil in Sprechpausen oft das Wichtige passiert. Pausen und Untertitel stellst du pro Clip im Tab „Style“ ein. Auch hier gilt die Ampel. Der Wert neben dem Clip richtet sich nach den Aufrufen auf Twitch.

## Downloader

Unter „Downloads“ speicherst du YouTube-Videos, Twitch-VODs und Clips als MP4 oder nur den Ton als M4A. Bis zu 20 Links auf einmal, drei laden gleichzeitig.

- **Livestreams aufnehmen:** Link zum laufenden Stream oder Twitch-Kanal (`twitch.tv/name`) einfügen. Die Aufnahme beginnt ab jetzt und endet mit dem Stream, auf Knopfdruck oder wenn weniger als 2 GB frei sind. Eine Stunde in 1080p braucht grob 3 bis 4 GB.
- Wird die App während der Aufnahme beendet, bleibt alles bis dahin erhalten.
- Auch hier gilt die Ampel. Private, kopiergeschützte und nur für Abonnenten sichtbare Videos gehen nicht.
- YouTube und Twitch erlauben Downloads in ihren Nutzungsbedingungen nur eingeschränkt. Nutze eigene Inhalte oder solche mit Erlaubnis.

## Rechte-Ampel

Bei jedem YouTube- oder Twitch-Link prüft die App zuerst den Kanal, bevor sie Ton oder Video lädt.

| Ampel | Bedeutung | Folge |
|---|---|---|
| Grün | Offizielle Clip-Erlaubnis mit wörtlichem Beleg, eigener Kanal oder von dir eingetragene Erlaubnis | Analyse läuft |
| Gelb | Nichts gefunden, unklar oder widersprüchlich | Projekt wartet, Anfragetext liegt bereit |
| Rot | Kanal will keine Clips oder wurde von dir gesperrt | Nichts wird geladen oder gerendert |

- Ein Ergebnis gilt 90 Tage, dann wird neu gesucht. Pro Kanal nutzt die App höchstens 5 Websuchen, pro Programmsuche 8. Anthropic berechnet 10 US-Dollar je 1.000 Suchen plus Tokens (Stand Dezember 2026).
- Automatisch sucht die App nur mit `ANTHROPIC_API_KEY`. Ohne Key gibst du Kanäle von Hand frei.
- Geschlossene Discord-Server und manche Social-Media-Seiten kann die Suche nicht lesen. Solche Kanäle bleiben gelb.
- Hochgeladene Dateien prüft die App nicht, dafür bist du selbst verantwortlich.
- Die Ampel ist eine Hilfe und keine Rechtsberatung. Lies die verlinkte Quelle, bevor du veröffentlichst.

## Planer: automatisch hochladen

1. Clips rendern und im Projekt „Clips einplanen“ wählen. Die besten Clips bekommen die nächsten freien Termine.
2. Unter „Planer“ Titel, Text und Termin prüfen und freigeben. Vorher wird nichts hochgeladen.
3. Mit dem **Autopiloten** entfällt die Freigabe: Jeder fertige Clip wird direkt eingeplant und veröffentlicht. Er ist anfangs aus.

| | YouTube Shorts | TikTok |
|---|---|---|
| Upload | sofort nach Freigabe, zunächst privat | zum Termin |
| Veröffentlichung | YouTube schaltet zum Termin frei, auch bei ausgeschaltetem Computer | Entwurf im TikTok-Postfach, du postest ihn dort selbst |
| Computer an? | nur bis der Upload fertig ist | zum Termin, sonst beim nächsten Start |
| Grenzen | 100 Uploads pro Tag und API-Projekt | 5 offene Entwürfe in 24 Stunden, Text musst du einfügen |

TikTok gibt vollautomatische öffentliche Posts nur für geprüfte Apps mit breitem Publikum frei, nicht für private Werkzeuge.

### YouTube verbinden (einmalig)

1. Auf https://console.cloud.google.com ein Projekt anlegen und die **YouTube Data API v3** aktivieren.
2. Unter „Google Auth Platform“ die App einrichten: Zielgruppe „Extern“, eigene E-Mail als Kontakt.
3. Den Veröffentlichungsstatus auf **„In Produktion“** stellen. Im Status „Test“ läuft die Freigabe nach 7 Tagen ab.
4. Einen OAuth-Client vom Typ **Desktop-App** erstellen und Client-ID und Secret in `.env` eintragen.
5. App neu starten, im Planer „Verbinden“ wählen und alle Häkchen gesetzt lassen. Google zeigt eine Warnung, weil deine App nicht überprüft ist. Fahre nur fort, wenn dort der Name deines eigenen Projekts steht.

### TikTok verbinden (einmalig)

1. Auf https://developers.tiktok.com eine App anlegen und eine **Sandbox** hinzufügen. Deinen TikTok-Account als Zielnutzer eintragen.
2. **Login Kit** (Plattform Desktop) und **Content Posting API** hinzufügen, Berechtigungen `user.info.basic` und `video.upload`.
3. Als Redirect-URI genau `http://127.0.0.1:8787/oauth/tiktok/` eintragen.
4. Client Key und Secret der Sandbox in `.env` eintragen, neu starten, im Planer verbinden.

Falls TikTok den Upload in der Sandbox nicht zulässt, lade die MP4 herunter und poste sie von Hand.

Die Zugänge liegen in `data/tokens.json` nur auf deinem Computer. Gib den Ordner `data` nicht weiter. „Trennen“ widerruft den Zugriff. Bei bezahlten Clip-Programmen musst du Werbung selbst kennzeichnen.

## Aufbau

```
config/style-preset.json   Mitgelieferte Styles
worker/                    Python: yt-dlp, Whisper, Claude, Face-Tracking, ffmpeg, SQLite, Warteschlangen
web/app, web/components    Next.js-Oberfläche; /api reicht an den Worker weiter
web/remotion/              Vorlagen, für Vorschau und Render identisch
web/scripts/render.mjs     Startet den Remotion-Render
data/                      Projekte, Exporte, Datenbank (entsteht beim Start)
```

| Endpunkt | Zweck |
|---|---|
| `POST /api/analyze` | `{ url, count, from, to, language, whisper }` startet eine Analyse |
| `POST /api/twitch-clips` | `{ channel, hours, count, order, autoRender }` |
| `POST /api/download` | `{ urls: [...], quality }` speichert Videos oder nimmt Livestreams auf |
| `POST /api/upload?name=…` | Eigene Datei analysieren |
| `GET /api/projects/{id}` | Fortschritt und Clips |
| `PATCH /api/clips/{id}` | Schnitt, Untertitel, Hook, Style, Ausschnitte |
| `POST /api/channels`, `POST /api/discover` | Kanal prüfen, Clipper-Programme suchen |
| `POST /api/planner/posts`, `POST /api/planner/release` | Clips einplanen, Uploads freigeben |
| `POST /api/render` | `{ clipIds: [...] }` |
| `GET /api/clips/{id}/video?download=1` | Fertige MP4 |

Entwicklung mit automatischem Neuladen: `npm run dev`.

## Wenn etwas hakt

- **YouTube-Download schlägt plötzlich fehl:** `npm run update-ytdlp`, dann neu starten. YouTube ändert sich oft.
- **„YouTube blockiert automatische Zugriffe“ oder altersbeschränkt:** Originaldatei hochladen.
- **Transkript dauert lange:** In den Sucheinstellungen „Schnell“ wählen oder mit „Von/Bis“ eingrenzen. Mit NVIDIA-Grafikkarte und CUDA nutzt Whisper sie automatisch.
- **Port belegt:** Die App nimmt von selbst den nächsten freien und zeigt die Adresse im Fenster. TikTok lässt sich nur verbinden, wenn Port 8787 frei ist.

## Grenzen

- Die Markierung verdeckter Bereiche ist eine Näherung. TikTok und YouTube ändern ihre Oberfläche.
- Der Twitch-Chat fließt nicht in die Bewertung ein, weil es für Chat-Verläufe keine offizielle Schnittstelle gibt.
- Hintergrundmusik hörst du erst im Export, nicht in der Vorschau.
- Der Viral-Score ist eine Einschätzung, keine Vorhersage.

## Rechte und Lizenzen

Verwende nur Videos und Musik, an denen du die Rechte hast, und beachte die Nutzungsbedingungen der Plattformen. Remotion ist für Einzelpersonen und kleine Firmen kostenlos, größere Firmen brauchen eine Lizenz: https://www.remotion.dev/license. Die Untertitel-Schriften stehen unter der SIL Open Font License, das Gesichtsmodell YuNet unter MIT.

## Verlinkung des Original-Kanals

Jeder Clip nennt den Original-Kanal in der Beschreibung und auf YouTube auch im Titel, mit @-Namen. Bei YouTube-Videos ist der Name bekannt. Bei Twitch schaut Clip Studio nach, welche Links der Streamer auf seiner Twitch-Seite eingetragen hat. Fehlt der Name, trägst du ihn im Planer oder unter „Kanäle“ einmal ein.

## Rechtliches

[Datenschutzerklärung](PRIVACY.md) und [Nutzungsbedingungen](TERMS.md)
