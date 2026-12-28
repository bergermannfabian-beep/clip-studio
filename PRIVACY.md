# Privacy Policy

*Last updated: 28 December 2026. Deutsche Fassung weiter unten.*

FABSCLIPS / Clip Studio ("the app") is a personal tool that runs entirely on the user's own computer. There is no server operated by the developer. The developer does not receive, collect, sell or share any user data.

## What the app processes

- **Videos and clips** the user chooses. They are stored in the app's `data` folder on the user's computer.
- **TikTok:** after the user signs in, the app stores an access token and the display name locally. It uses `user.info.basic` to show which account is connected and `video.upload` to send videos the user has approved to the user's own TikTok inbox as drafts.
- **YouTube:** the app uses YouTube API Services. After the user signs in, it stores an access token and the channel name locally. It uses them only to upload videos the user has approved, to schedule them and to check their status.
- **Twitch:** the app reads publicly available information about channels and clips.

## Services contacted

The app talks directly to the services the user uses: TikTok, YouTube/Google, Twitch, GitHub (updates) and download servers for speech and language models. If the user enters their own API key for Anthropic or OpenAI, transcripts or audio are sent there as well. Their own privacy policies apply, including the [Google Privacy Policy](https://policies.google.com/privacy) and the [TikTok Privacy Policy](https://www.tiktok.com/legal/page/eea/privacy-policy/en).

## Deleting data and revoking access

- "Trennen" in the planner revokes access and deletes the stored token.
- Access can also be revoked in the [Google security settings](https://security.google.com/settings/security/permissions) and in the TikTok app under Settings, Security, Apps and services permissions.
- Deleting the `data` folder removes everything the app has stored.

## Contact

Please open an issue in this repository. Do not post personal data there.

---

# Datenschutzerklärung

FABSCLIPS / Clip Studio läuft vollständig auf dem Computer des Nutzers. Es gibt keinen Server des Entwicklers, und der Entwickler erhält keine Nutzerdaten.

Videos, Projekte und Zugangs-Tokens für TikTok und YouTube liegen nur im Ordner `data` auf dem eigenen Computer. Die Tokens werden ausschließlich benutzt, um das verbundene Konto anzuzeigen, freigegebene Videos hochzuladen, sie zu planen und ihren Status abzufragen. Die App nutzt dafür YouTube API Services und die TikTok-Schnittstelle. Es gelten zusätzlich die Datenschutzerklärungen der genutzten Dienste.

„Trennen“ im Planer widerruft den Zugriff und löscht den Token. Wer den Ordner `data` löscht, entfernt alle gespeicherten Daten. Fragen bitte als Issue in diesem Repository, ohne persönliche Daten.
