# Gymlog

A local-first workout log: an installable web app in plain JavaScript with no runtime dependencies, served as static files (GitHub Pages).

The plan for the app lives in `docs/ROADMAP.md`. Work is done one phase at a time; read the phase you are asked to build before starting.

## Commands

- `npm install` once, then `npm test` runs the browser tests (Playwright, Chromium at phone size).
- `npm run serve` serves the app at http://localhost:4173 for trying it by hand.
- CI (`.github/workflows/test.yml`) runs the tests on every push and pull request.

## Files

- `index.html`, `styles.css`: the page.
- `data.js`: rules for saved data. Validation (`normalize`), migration between data versions, file detection. Pure functions; every way data enters the app goes through them.
- `snapshots.js`: earlier versions of the data in IndexedDB.
- `app.js`: everything else (startup, screens, actions).
- `sw.js`: offline support. Its `SHELL` list must name every file the app loads.
- `tests/`: browser tests and a small static server for them.

## Rules for every phase

1. Existing data survives every change. A change to the shape of saved data needs a version bump, a migration and a test that loads old data.
2. No framework, no bundler, no runtime dependencies. Tools used only for development (tests, type checks) are fine.
3. The app works offline. Every new file the app loads goes into the service worker's cache list.
4. Phone first: design at 390 px wide, in light and dark, with touch targets of at least 44 px.
5. Plain words on screen. Every number has a label, and anything calculated can say how.
6. Never change someone's plan, settings or history unless they asked.
7. Every behaviour change comes with a test. Run the whole suite before finishing.
8. One phase per pull request. Don't start the next phase or add extras.

## Data notes

- Everything is saved under the localStorage key `gymlog.v1` as `{ v, settings, exercises, plan, sessions, body, draft }`. The key name never changes; the data's version is `v` (`GymlogData.VERSION` in `data.js`).
- A set is `[weight, reps]`. For `barbell` exercises the weight is per side (total = 2 × weight + bar). For `time` exercises `reps` holds seconds. For `bw` exercises the weight is added load.
- Dates are local calendar days stored as `YYYY-MM-DD`. Don't use `toISOString()` for them; it shifts the day near midnight.
- Other storage, never part of a backup:
  - `gymlog.meta` (localStorage): last backup time and session count, last daily snapshot day, last reminder day.
  - `gymlog.rescue.<ms>` (localStorage): saved text the app couldn't use, kept untouched (newest 3).
  - IndexedDB database `gymlog`, store `snapshots`: `{ id, kind: 'auto'|'event', reason, data, sessions, at }`, where `data` is the exact saved text. Newest 10 `auto` and 5 `event` kept.
- Startup never writes `gymlog.v1` when it can't use the saved data completely (unparseable, unknown shape, records it would drop, or a newer version). It shows the recovery screen instead.
- To change the data's shape: bump `VERSION` in `data.js`, add a step to `MIGRATIONS` (from the old version to the next), and add a test that loads old data. Startup keeps a snapshot before saving migrated data.
- Backup files are the state plus `app: "gymlog"` and `exportedAt`. Files without those still import.
