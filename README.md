# Reckon

Quick mental calculation practice for Android: addition, subtraction, multiplication and division with 1, 2 or 3 digits. It installs like an app, works offline, and keeps all progress on the phone.

## Put it on your phone

1. In this repository, open **Settings → Pages** and set **Source** to **GitHub Actions** (once only). On a free GitHub plan the repository has to be public.
2. Push to `main`. The *Test and deploy* workflow tests, builds and publishes the app.
3. Open the published address in Chrome on the phone and choose **Install app**.

## Release an update

1. Raise `version` in `package.json` and add a heading with bullet points to `CHANGELOG.md`. The app shows those points.
2. Push to `main`.
3. In the app: **Settings → Check for updates → Update and restart**.

How it works: every deploy publishes `version.json` with a build id made from the source files. The app compares it with its own. If they differ, the service worker downloads the new files, waits until you agree, takes over, and the app reloads once. Progress is stored separately and stays. The app only reads its own public address: no GitHub token is involved.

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
- What counts for the streak: `MIN_ANSWERS` and `MIN_ACCURACY` in `src/core/progress.ts`
- How long the feedback stays: the first constants in `src/screens/practice.ts`
- Defaults for new users: `DEFAULTS` in `src/services/store.ts`

The typeface is Inter Display (SIL Open Font License, see `public/fonts/LICENSE-Inter.txt`).
