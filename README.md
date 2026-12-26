# Reckon

Quick mental calculation practice for Android: addition, subtraction, multiplication and division with 1, 2 or 3 digits. It installs like an app, works offline, and keeps all progress on the phone.

## Install the Android app

Open **Releases** in this repository on your phone, download `reckon.apk` from the newest one and open it. Needs Android 8 or newer with an up-to-date Android System WebView. Every push to `main` builds and publishes a new APK. The app checks for it by itself and in **Settings → Check for updates**; Android asks before installing. This needs the repository to be public.

`android/sideload.keystore` (password `android`) is a shared key, not a secret. For wider distribution, add your own as the Actions secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD` and `KEY_ALIAS` before the first install: Android treats an app with a different key as a different app.

## Or use the web version

1. In this repository, open **Settings → Pages** and set **Source** to **GitHub Actions** (once only). On a free GitHub plan the repository has to be public.
2. Push to `main`. The *Test and deploy* workflow tests, builds and publishes the app.
3. Open the published address in Chrome on the phone and choose **Install app**.

## Release an update

1. Raise `version` in `package.json` and add a heading with bullet points to `CHANGELOG.md`. The app shows those points.
2. Push to `main`.
3. In the app: **Settings → Check for updates → Update and restart**.

How it works: every deploy publishes `version.json` with a build id made from the source files. The app compares it with its own. If they differ, the service worker downloads the new files, waits until you agree, takes over, and the app reloads once. Progress is stored separately and stays. The app only reads its own public address: no GitHub token is involved.

## Revision

The **Revise** tab does what the separate Recall app does: subject, chapter and topic, revisions on days 1, 3, 5, 8, 12, 17, 24, 32, 42, 55, 70, 90, 120 and so on to 360, then every 30 to 60 days for life. Rules are in `src/core/revision.ts`, file formats in `src/core/backup.ts`, and reminders in `android/app/src/main/java/app/reckon/Reminders.java`. **Settings → Import** opens Recall's JSON backups.

## Work on it

```bash
npm install
npm run dev      # http://localhost:5173, rebuilds on save
npm test         # question, streak and date logic, in four time zones
npm run types    # TypeScript check
npm run build    # production files in dist/
```

There are no runtime dependencies. esbuild and TypeScript are used only to build.

| Folder | What is in it |
|---|---|
| `src/core` | The rules, with no screen code: questions, wrong answers, shortcuts, rounds, streaks, stats. Covered by `tests/`. |
| `src/services` | Saved data, sound and vibration, updates. |
| `src/ui` | Reusable pieces: glass lens, press light, liquid tube, rolling digits, flame, bead, sheet. |
| `src/screens` | One file per screen. |
| `src/styles` | `tokens.css` holds every colour for both themes. |
| `src/sw.ts` | The service worker: offline files and updates. |

## Where to change things

- Which numbers come up at each difficulty: `fit`, `isTrivial` and `isDemanding` in `src/core/generator.ts`
- How wrong answers are made: `mistakes` in `src/core/options.ts`
- What counts for the streak: `recordRound` in `src/core/progress.ts` (the daily goal)
- How long the feedback stays: the first constants in `src/screens/practice.ts`
- Defaults for new users: `DEFAULTS` in `src/services/store.ts`

The typeface is Inter Display (SIL Open Font License, see `public/fonts/LICENSE-Inter.txt`).

The character is drawn by `scripts/art/hero.mjs`, which also writes all icons. The large figures use Poppins (SIL Open Font License 1.1), cut down to digits.

## PDF editor

Pages are drawn by Android's own PDF engine, so the editor needs the Android app. `Pdf.java` opens, draws and saves, `Squeeze.java` compresses, and both use [PdfBox-Android](https://github.com/TomRoush/PdfBox-Android) (Apache 2.0). The editor is `src/screens/editor.ts`. Backgrounds are removed by `src/core/cutout.ts`, which runs in a worker. For photos, Google's ML Kit first finds the subject, also on the phone: a small model for people is part of the app, and Play services downloads a larger one once. PDFs and pictures never leave the phone: every one has its own folder in the app's private storage, and the original in it is not changed.

## Friends

The friends list of the Focus page uses a small Supabase database. Its tables cannot be read directly: the app can only call a few functions, and each asks for a secret that stays on the phone. The key in `src/services/friends.ts` is Supabase's publishable key, which is made to be public. Shared with accepted friends: name, today's focus time and goal, focus streak, and whether the timer is running.

Friends can also write to each other. Messages are kept in the same database and can only be read with the secret of one of the two; they are encrypted on the way, but not end to end, so whoever runs the database could read them. Photos and PDFs (up to 25 MB) lie in a private bucket. The function `reckon-files` gives the two friends addresses that run out after a few hours, and files are deleted after 60 days, when a message is taken back, or when the friendship ends.

## Sounds

The campfire on the Relax page is the owner's own recording. The other places are mixed by `scripts/art/sounds.py` from recordings that are CC0 or under the [Pixabay Content License](https://pixabay.com/service/license-summary/), collected by [moodist](https://github.com/remvze/moodist). "Calm" is made by the script itself.
