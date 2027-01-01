# Gymlog

A local-first workout log: an installable web app in plain JavaScript with no runtime dependencies, served as static files (GitHub Pages). Signing in is optional and keeps a copy in Firebase.

The plan for the app lives in `docs/ROADMAP.md`. Work is done one phase at a time; read the phase you are asked to build before starting.

## Commands

- `npm install` once, then `npm test` runs everything: the type check, the unit tests and the browser tests.
  - `npm run typecheck`: `tsc` over the JSDoc types (`tsconfig.json` for `src/`, `tsconfig.sw.json` for `sw.js`). Nothing is compiled.
  - `npm run test:unit`: Node's test runner on `tests/unit/`. Fails below 100% line and function coverage of `src/core/`.
  - `npm run test:browser`: Playwright, Chromium at phone size.
- `npm run test:sync`: two devices, failures and `firestore.rules`, in the browser against Firebase's emulators (`tests/sync/`). Needs Java 21, so it isn't part of `npm test`. Run it after changing anything about sync, `store.js` or the rules.
- `npm run serve` serves the app at http://localhost:4173 for trying it by hand. A changed file shows "Update ready" on the next load.
- `npm run build` copies the shipped files to `_site/` with the service worker's version filled in, and writes `calendar/*.ics` (see Data notes). The workflow deploys that.
- CI (`.github/workflows/test.yml`) runs all of these checks on every push and pull request, and deploys to GitHub Pages from `main` only when they pass.

## Files

- `index.html`, `styles.css`: the page.
- `learn.html`: the basics, an ordinary page without scripts that also reads on its own. The Learn tab shows its `<main>` in place, with the calculator where the page has a link to the app (`#numbers`). Its words are Appendix A of the roadmap, exactly; `tests/unit/learn.test.mjs` compares the two, so change both.
- `privacy.html`: what is stored and who can see it, linked from the Backup card. Keep it true when what is stored changes.
- `src/main.js`: the entry point. Connects the page, loads the saved data, draws the first screen.
- `src/core/`: pure functions. No page, no storage, no clock (today's date is passed in); `tests/unit/purity.test.mjs` enforces it.
  - `data.js`: the saved data's types (`State`, `Session`, `Entry`, `PlanItem`, `Exercise`, …), validation (`normalize`), migration, file detection. Every way data enters the app goes through it.
  - `dates.js`, `numbers.js`, `defaults.js` (starting plan and settings), `strength.js` (scores and formatting), `progression.js` (`targetFor` for both progression settings, `stepOffer`, easier workouts, today's workout, `warmup`), `rest.js` (rest lengths and countdown, minutes since the first tick, whether a workout is under way), `calendar.js` (training days as a calendar file), `analysis.js` (`hardSets`, `plannedSets`, `volume`, `attendance`, `weekCounts`, `trend`, `stalled`, `steadyWeeks`, `insights`), `goals.js` (the "Your numbers" calculator, the weekly average weight and the advice against the goal's pace, waist against height), `templates.js` (ready-made plans, exactly as in Appendix B of the roadmap), `edit.js` (renaming, changing and moving exercises and workouts; returns new data), `sync.js` (what changed here, merging with the account, `syncRound`, picking one of two versions).
- `src/store.js`: load, save, earlier versions, kept-aside data, backup bookkeeping. Reports changes with `onChange`; never touches the page. `setState()` + `commit()` is a change the person made; `startFrom()` takes data over as it is, without new edit times or delete markers.
- `src/sync.js`: when to sync and with which account (see Sync). `src/firebase.js` is the only file that knows Firebase: its REST API, no SDK, loaded once somebody signs in. `src/firebase-config.js` says which project; while `apiKey` is empty the app doesn't offer automatic backup. Setup: `docs/FIREBASE.md`.
- `src/snapshots.js`: earlier versions of the data in IndexedDB.
- `src/clock.js`: the only place that reads the clock.
- `src/ui/`: the only code that touches the page. One module per screen (`today`, `progress`, `history`, `plan`, `learn`, `recovery`), shared pieces (`common`, `log`, `advice`, `exercise`, `templates`, `charts`, `dialog`, `ask`, `toast`, `timer`, `sound`, `awake`, `calendar`, `backup`, `sync`, `versions`, `refresh`, `update`), and `app.js`, which draws the screens and routes events.
  - Questions and messages: `ask()` / `askText()` in `ask.js` and `toast()` in `toast.js`, never the browser's `alert`, `confirm` or `prompt` (`tests/unit/dialogs.test.mjs` checks). Do it and offer Undo in a toast where it can be undone; ask first only for whole-data changes, or when Undo can't bring something back.
  - `timer.js` draws the bar above the tabs on Today and is the one place that starts the sound and the screen lock. Call `refreshTimer()` after changing `draft.rest`, `draft.started` or a setting it uses. It sets `--dock` (and `toast.js` sets `--toast`), which `scroll-padding` in `styles.css` uses to keep the set being entered in view.
  - `refresh.js` draws the screen after data came from another device or tab: it waits while someone is typing or a dialog is open. Sync waits for dialogs too (except the one for signing out), so code that asks a question can keep what it knew. Don't keep places in a list (like `data-p` on Plan) over anything else that waits.
- `firestore.rules`, `firebase.json`: who can read what in the database, and the emulators' settings. Rules are published by hand.
- `sw.js`: offline support, cache first. Its `SHELL` list must name every file the app loads (`tests/unit/shell.test.mjs` checks it). `VERSION` stays `'dev'` in the source; the build fills it in.
- `tools/`: the shipped-file list, version hash and build. Development only.
- `tests/`: browser tests (`*.spec.mjs`), sync tests (`sync/`), unit tests (`unit/`) and a small static server for them.

## Rules for every phase

1. Existing data survives every change. A change to the shape of saved data needs a version bump, a migration and a test that loads old data.
2. No framework, no bundler, no runtime dependencies. Tools used only for development (tests, type checks) are fine.
3. The app works offline. Every new file the app loads goes into the service worker's cache list. Pure logic goes in `src/core/` with unit tests.
4. Phone first: design at 390 px wide, in light and dark, with touch targets of at least 44 px.
5. Plain words on screen. Every number has a label, and anything calculated can say how.
6. Never change someone's plan, settings or history unless they asked.
7. Every behaviour change comes with a test. Run the whole suite before finishing.
8. One phase per pull request. Don't start the next phase or add extras.

## Data notes

- Everything is saved under the localStorage key `gymlog.v1` as `{ v, settings, exercises, plan, sessions, body, draft }`. The key name never changes; the data's version is `v` (`VERSION` in `src/core/data.js`).
- A set is `[weight, reps]`. For `barbell` exercises the weight is per side (total = 2 × weight + bar). For `time` exercises `reps` holds seconds. For `bw` exercises the weight is added load.
- An exercise is `{ muscle, type, inc?, also? }`. `inc` is its weight step when it isn't the usual one. `also` lists helper muscles, which get half a set for each hard set (added in version 2).
- `settings.addWeight` says when the weight goes up: `'all'` (every set reached the top of the range) or `'first'` (the first set did). Added in version 3. With `'first'`, `standing()` in `progression.js` works out from the log whether an exercise is going back a step; nothing about it is saved.
- A session or draft with `easy: true` is an easier workout (added in version 3). It counts as a training day, for the rotation and in hard sets, but `indexSessions` leaves it out of `byEx`, so targets, trends and stall checks never see it. In an easier draft each item keeps its normal sets in `full`.
- A session belongs to a workout of the plan by name, and entries belong to an exercise by name. Rename through `src/core/edit.js`, which changes every place at once.
- `settings.sound` and `settings.awake` (added in version 4): sound and vibration when a rest is over, and keeping the screen on during a workout.
- A draft may have `started` (when its first set was ticked) and `rest: { from, secs }` (added in version 4), times in milliseconds, lengths in seconds. Everything shown is worked out from them and the clock, never counted down. They are for the timer only: bad ones are dropped, and finishing doesn't save them.
- `settings.goal` (`'lose'`, `'maintain'`, `'gain'` or null), `sex`, `age`, `height` (cm) and `daily` (added in version 5) are answers to the calculator, null until given. The goal is also set on the Body card. Weight and sessions typed into the calculator are never saved.
- Under 18 the calculator shows no numbers, and underweight (BMI under 18.5) none for losing fat. `paceAdvice` never tells either to eat less, nor anyone for whom 200 calories less would go under the lowest target. Keep it that way in any new advice about eating or weight.
- Calendar files: an iPhone offers "Add" only for a file opened from a web address (`data:` and `blob:` links and files from the service worker don't work), so the build writes one per choice of days and time, and `sw.js` lets `.ics` requests through to the site. Those have no time zone (18:00 wherever the phone is). The file saved from the page names its zone.
- Dates are local calendar days stored as `YYYY-MM-DD`. Don't use `toISOString()` for them; it shifts the day near midnight.
- Every session and body entry has `updatedAt` (ms, 0 when not known), and may have `versions`: what other devices made of it, when it can't be told which is newer. Only the record itself counts in stats. `state.versions` holds the same for plan, exercises and settings. `state.deleted` has a marker for each deletion the account hasn't heard of, and `state.edited` when the plan, exercises and settings were last changed. All added in version 6.
- `store.save()` puts the edit times and delete markers in, by comparing with the last save. Screens never set them.
- Other storage, never part of a backup:
  - `gymlog.sync` (localStorage): the account, its tokens, what this device and the account last agreed on (`base`), and how the last sync went. Absent until someone signs in.
  - `gymlog.meta` (localStorage): last backup time and session count, last daily snapshot day, last reminder day.
  - `gymlog.rescue.<ms>` (localStorage): saved text the app couldn't use, kept untouched (newest 3).
  - IndexedDB database `gymlog`, store `snapshots`: `{ id, kind: 'auto'|'event', reason, data, sessions, at }`, where `data` is the exact saved text. Newest 10 `auto` and 5 `event` kept.
- Startup never writes `gymlog.v1` when it can't use the saved data completely (unparseable, unknown shape, records it would drop, or a newer version). It shows the recovery screen instead.
- To change the data's shape: bump `VERSION` in `src/core/data.js`, add a step to `MIGRATIONS` (from the old version to the next), and add a test that loads old data. Startup keeps a snapshot before saving migrated data.
- Backup files are the state plus `app: "gymlog"` and `exportedAt`. Files without those still import.

## Sync

- The rules are the table in Phase 7 of `docs/ROADMAP.md`. Losing a record is the one thing it must never do: `tests/unit/sync-random.test.mjs` checks that over random histories on three devices. Run more of them after changing `src/core/sync.js`: `SEEDS=1000-3000 node --test tests/unit/sync-random.test.mjs`.
- Missing never means deleted; only a marker deletes. What changed is known from `base`, not from clocks. Edit times only settle which of two changes is newer, and when they can't be trusted both are kept.
- Data this device lost, or took from the recovery screen, is joined as on a first sign-in.
- The workout in progress (`draft`) is never synced.
- Signing out asks what happens to the log here. "Remove from this device" runs `syncLast()`, then `clearDevice()` in `store.js`, which leaves the device as if Gymlog had never been used on it. Anything new that is stored, or kept in memory between screens, has to go there too (`'cleared'` in `onChange`). It removes without asking again only when that sync worked and nothing is left that only this device has.
- Documents carry the data version `v`. One from a newer version stops the sync and asks for a reload; older ones are migrated like a backup file.
