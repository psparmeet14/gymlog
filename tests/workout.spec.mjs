// During a workout: the rest timer, the progress line, the warm-up, the screen lock, and undo instead of questions.
import { test, expect } from '@playwright/test';
import { seed, tab, readState, startWith, watchErrors, daysAgo } from './helpers.mjs';

const MONDAY = new Date('2026-12-21T18:00:00');
const BENCH = 'Barbell bench press';
const session = (id, date, name, ex, ...sets) => ({ id, date, name, entries: [{ ex, sets }] });

/** Stands in for sound, vibration and the wake lock, and counts what the app does with them in window.device. */
const fakeDevice = page =>
  page.addInitScript(() => {
    const device = (window.device = { tones: 0, buzzes: 0, contexts: 0, locks: 0, refuse: false });
    const param = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    window.AudioContext = class {
      state = 'running';
      currentTime = 0;
      constructor() {
        device.contexts++;
      }
      resume = async () => {};
      close = async () => {
        device.contexts--;
      };
      createGain = () => ({ gain: param, connect: x => x });
      createOscillator = () => ({ frequency: {}, connect: x => x, start: () => device.tones++, stop() {} });
    };
    navigator.vibrate = () => !!++device.buzzes;
    const held = new Set();
    device.drop = () => held.forEach(l => l.release()); // what the browser does when the app leaves the screen
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        async request() {
          if (device.refuse) throw new DOMException('no', 'NotAllowedError');
          const lock = new EventTarget();
          lock.release = async () => {
            if (!held.delete(lock)) return;
            device.locks--;
            lock.dispatchEvent(new Event('release'));
          };
          held.add(lock);
          device.locks++;
          return lock;
        },
      },
    });
  });
const device = page => page.evaluate(() => ({ ...window.device }));
/** Puts the app in the background or brings it back, as a phone does. */
const setHidden = (page, hidden) =>
  page.evaluate(h => {
    Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true });
    if (h) window.device?.drop();
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

/** Opens Upper body 1 with last week's bench press filled in. The clock then stands still at 18:00 unless a test moves it. */
async function open(page, more = []) {
  await fakeDevice(page);
  await page.clock.install({ time: new Date(MONDAY.getTime() - 60_000) });
  await seed(page, [session('a', daysAgo(4, MONDAY), 'Lower body 2', BENCH, [30, 8], [30, 8], [30, 8]), ...more]);
  await page.locator('[data-chg="workout"]').selectOption('Upper body 1');
  await expect(page.locator('#sofar')).toHaveText('0 of 17 sets');
  await page.clock.pauseAt(MONDAY);
}
const card = (page, ex) => page.locator('.ex', { has: page.getByRole('heading', { name: ex, exact: true }) });
const tick = (page, ex, n) => card(page, ex).locator('.check').nth(n).click();
const left = page => page.locator('#restleft');
const rest = page => page.locator('#rest');
const toast = page => page.locator('#toast');
const undo = page => toast(page).getByRole('button', { name: 'Undo' }).click();

test('after the page has been hidden for 60 seconds the timer shows the right time left', async ({ page }) => {
  await open(page);
  await expect(rest(page)).toBeHidden();
  await tick(page, BENCH, 0); // 6–10 reps
  await expect(left(page)).toHaveText('2:30');
  await page.clock.runFor(10_000);
  await expect(left(page)).toHaveText('2:20');

  // The phone sleeps: 60 seconds pass and none of the page's timers run.
  await setHidden(page, true);
  await page.clock.setSystemTime(new Date(MONDAY.getTime() + 70_000));
  await expect(left(page)).toHaveText('2:20');
  await setHidden(page, false);
  await expect(left(page)).toHaveText('1:20');
  await page.clock.runFor(1_000); // and it goes on counting
  await expect(left(page)).toHaveText('1:19');
});

test('the timer survives a reload', async ({ page }) => {
  await open(page);
  await tick(page, BENCH, 0);
  await page.clock.runFor(30_000);
  await page.reload();
  await expect(left(page)).toHaveText('2:00');
});

test('rest length follows the rep range; +30 s, Skip and unticking', async ({ page }) => {
  await open(page);
  const st = await readState(page);
  st.plan = [
    {
      name: 'Ranges',
      items: [
        { ex: 'Back squat', sets: 1, min: 4, max: 6 },
        { ex: BENCH, sets: 1, min: 8, max: 10 },
        { ex: 'Leg curl', sets: 1, min: 10, max: 12 },
        { ex: 'Lateral raise', sets: 1, min: 12, max: 15 },
        { ex: 'Leg press', sets: 1, min: 4, max: 6 },
      ],
    },
  ];
  st.draft = null;
  await startWith(page, JSON.stringify(st));
  for (const [i, want] of ['3:00', '2:30', '2:00', '1:30'].entries()) {
    const row = page.locator('.ex').nth(i).locator('.set');
    await row.locator('[data-inp="w"]').fill('20');
    await row.locator('.check').click();
    await expect(left(page)).toHaveText(want);
  }
  await page.getByRole('button', { name: '+30 s' }).click();
  await expect(left(page)).toHaveText('2:00');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(rest(page)).toBeHidden();
  await page.locator('.ex').nth(3).locator('.check').click(); // off
  await page.locator('.ex').nth(3).locator('.check').click(); // and on again
  await expect(left(page)).toHaveText('1:30');
  await page.locator('.ex').nth(3).locator('.check').click();
  await expect(rest(page)).toBeHidden();

  // No rest after the last set of the workout.
  await page.locator('.ex').nth(3).locator('.check').click();
  await page.locator('.ex').nth(4).locator('[data-inp="w"]').fill('80');
  await page.locator('.ex').nth(4).locator('.check').click();
  await expect(page.locator('#sofar')).toContainText('5 of 5 sets');
  await expect(rest(page)).toBeHidden();
});

test('at zero it rings and buzzes once, and the row goes away by itself', async ({ page }) => {
  await open(page);
  await tick(page, BENCH, 0);
  await page.clock.runFor(149_000);
  await expect(left(page)).toHaveText('0:01');
  expect(await device(page)).toMatchObject({ tones: 0, buzzes: 0 });
  await page.clock.runFor(1_000);
  await expect(page.locator('#restlabel')).toHaveText('Rest over');
  await expect(page.locator('#restskip')).toHaveText('Close');
  await page.clock.runFor(60_000);
  expect(await device(page)).toMatchObject({ tones: 3, buzzes: 1 });
  await page.getByRole('button', { name: '+30 s' }).click(); // 30 s from now
  await expect(left(page)).toHaveText('0:30');
  await page.clock.runFor(31_000);
  expect(await device(page)).toMatchObject({ tones: 6, buzzes: 2 });
  await page.clock.runFor(5 * 60_000);
  await expect(rest(page)).toBeHidden();
});

test('a rest that ended long ago while away makes no sound, and neither does the muted setting', async ({ page }) => {
  await open(page);
  await tick(page, BENCH, 0);
  await setHidden(page, true);
  await page.clock.setSystemTime(new Date(MONDAY.getTime() + 240_000));
  await setHidden(page, false);
  await expect(page.locator('#restlabel')).toHaveText('Rest over');
  expect(await device(page)).toMatchObject({ tones: 0, buzzes: 0 });

  await tab(page, 'plan');
  await page.getByRole('switch', { name: 'Sound and vibration when a rest is over' }).uncheck();
  expect((await readState(page)).settings.sound).toBe(false);
  await tab(page, 'today');
  await tick(page, BENCH, 1);
  await page.clock.runFor(151_000);
  await expect(page.locator('#restlabel')).toHaveText('Rest over');
  expect(await device(page)).toMatchObject({ tones: 0, buzzes: 0 });
});

test('the progress line counts sets, minutes and sessions this week', async ({ page }) => {
  // One session this Monday already, and two last week that must not count.
  await open(page, [
    session('b', daysAgo(3, MONDAY), 'Lower body 1', 'Pull-ups', [0, 8]),
    session('c', daysAgo(0, MONDAY), 'Upper body 2', 'Pull-ups', [0, 8]),
  ]);
  const dock = page.locator('#dock');
  await expect(dock).toContainText('1 of 4 sessions this week');
  await tick(page, BENCH, 0);
  await expect(page.locator('#sofar')).toHaveText('1 of 17 sets · 0 min');
  await page.clock.runFor(23 * 60_000 + 5_000);
  await expect(page.locator('#sofar')).toHaveText('1 of 17 sets · 23 min');
  await tick(page, BENCH, 1);
  await expect(page.locator('#sofar')).toHaveText('2 of 17 sets · 23 min');
  await tick(page, BENCH, 1);
  await tick(page, BENCH, 0);
  await expect(page.locator('#sofar')).toHaveText('0 of 17 sets');
});

test('nothing is timed for a past session or one dated by hand', async ({ page }) => {
  await open(page);
  await tick(page, BENCH, 0);
  await page.getByLabel('Date').fill(daysAgo(2, MONDAY));
  await expect(rest(page)).toBeHidden();
  await expect(page.locator('#sofar')).toHaveText('1 of 17 sets');
  await expect.poll(async () => (await device(page)).locks).toBe(0);
  await page.getByRole('button', { name: 'Discard workout' }).click();
  await tab(page, 'history');
  await page.locator('.sess').first().click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit session' })).toBeVisible();
  await expect(page.locator('#sofar')).toHaveText('3 of 3 sets');
  await expect(page.locator('#dock')).not.toContainText('this week');
  await expect(page.locator('.warmup')).toHaveCount(0);
  await tick(page, BENCH, 0);
  await tick(page, BENCH, 0);
  await expect(rest(page)).toBeHidden();
});

test('the screen stays on during a workout, and is let go when it ends', async ({ page }) => {
  await open(page);
  const locks = n => expect.poll(async () => (await device(page)).locks).toBe(n);
  await locks(0);
  await tick(page, BENCH, 0);
  await locks(1);
  await tick(page, BENCH, 1);
  await tab(page, 'history');
  await locks(1); // only ever one
  await setHidden(page, true);
  await locks(0);
  await setHidden(page, false);
  await locks(1);

  // Refused when it comes back: the next tap asks again.
  await setHidden(page, true);
  await page.evaluate(() => (window.device.refuse = true));
  await setHidden(page, false);
  await locks(0);
  await page.evaluate(() => (window.device.refuse = false));
  await page.getByRole('heading', { name: 'History' }).click(); // any tap
  await locks(1);
  await tab(page, 'plan');

  await page.getByRole('switch', { name: 'Keep the screen on during a workout' }).uncheck();
  await locks(0);
  await page.getByRole('switch', { name: 'Keep the screen on during a workout' }).check();
  await locks(1);
  await tab(page, 'today');
  await page.getByRole('button', { name: 'Finish' }).click();
  await locks(0);
  expect((await device(page)).contexts).toBe(0);
});

test('without a wake lock, sound or vibration the workout still works', async ({ page }) => {
  await page.addInitScript(() => {
    delete Navigator.prototype.wakeLock;
    delete Navigator.prototype.vibrate;
    delete window.AudioContext;
  });
  const errors = watchErrors(page);
  await page.clock.install({ time: MONDAY });
  await seed(page, [session('a', daysAgo(4, MONDAY), 'Lower body 2', BENCH, [30, 8], [30, 8], [30, 8])]);
  await tick(page, BENCH, 0);
  await page.clock.runFor(151_000);
  await expect(page.locator('#restlabel')).toHaveText('Rest over');
  await tab(page, 'plan');
  const awake = page.getByRole('switch', { name: 'Keep the screen on during a workout' });
  await expect(awake).toBeDisabled();
  await expect(page.locator('.toggle', { has: awake })).toContainText("This browser can't do that.");
  await expect(page.getByRole('switch', { name: /^Sound when a rest is over/ })).toBeChecked();
  expect(errors).toEqual([]);
});

test('the warm-up is on the first exercise only and follows its weight', async ({ page }) => {
  await open(page);
  const line = page.locator('.warmup');
  await expect(line).toHaveCount(1);
  await expect(card(page, BENCH).locator('.warmup')).toHaveText(
    "Warm-up: 10 kg per side × 10, then 17.5 × 4. That's 50% and 70%, bar included. Not logged.",
  );
  await card(page, BENCH).locator('[data-inp="w"]').first().fill('5');
  await expect(line).toHaveText('Warm-up: empty bar × 10. Not logged.');
  await card(page, BENCH).locator('[data-inp="w"]').first().fill('');
  await expect(line).toBeHidden();
  await card(page, BENCH).locator('[data-inp="w"]').first().fill('40');
  await tick(page, BENCH, 0);
  await page.getByRole('button', { name: 'Finish' }).click();
  expect((await readState(page)).sessions.at(-1).entries).toEqual([{ ex: BENCH, sets: [[40, 9]] }]);
});

test('discarding, switching workouts and removing one can be undone instead of asking first', async ({ page }) => {
  await open(page);
  await tick(page, BENCH, 0);
  const draft = (await readState(page)).draft;
  await page.getByRole('button', { name: 'Discard workout' }).click();
  await expect(toast(page)).toContainText('Workout discarded');
  await expect(page.locator('#sofar')).toHaveText('0 of 17 sets');
  await undo(page);
  await expect(page.locator('#sofar')).toHaveText('1 of 17 sets · 0 min');
  expect((await readState(page)).draft).toEqual(draft);

  await page.locator('[data-chg="workout"]').selectOption('Lower body 1');
  await expect(toast(page)).toContainText('Switched to Lower body 1. The ticked sets are gone.');
  await expect(page.locator('.set.done')).toHaveCount(0);
  await undo(page);
  await expect(page.locator('[data-chg="workout"]')).toHaveValue('Upper body 1');
  expect((await readState(page)).draft).toEqual(draft);

  await tab(page, 'plan');
  const plan = (await readState(page)).plan;
  await page.locator('[data-p="1"]').getByRole('button', { name: 'Remove', exact: true }).first().click();
  await expect(page.locator('[data-p]')).toHaveCount(3);
  await undo(page);
  await expect(page.locator('[data-p]')).toHaveCount(4);
  expect((await readState(page)).plan).toEqual(plan);
});

test('editing a past session asks before it replaces a workout in progress', async ({ page }) => {
  await open(page);
  await tick(page, BENCH, 0);
  await tab(page, 'history');
  await page.locator('.sess').first().click();
  await page.getByRole('button', { name: 'Edit' }).click();
  const sheet = page.locator('#ask');
  await expect(sheet).toContainText('It has 1 ticked set.');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await sheet.getByRole('button', { name: 'Edit session' }).click();
  await expect(page.getByRole('heading', { name: 'Edit session' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel edit' }).click();
  await expect(toast(page)).toContainText('Edit cancelled');

  // Escape is a no for whoever asked.
  const answer = page.evaluate(() => window.gymlog.importData({ v: 1, sessions: [] }));
  await expect(sheet).toContainText('Replace everything with this backup (0 sessions)?');
  await page.keyboard.press('Escape');
  expect(await answer).toBe(null);
});

test('messages: what is missing, and one that waits comes back after a passing one', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(toast(page)).toContainText('Tick at least one set first.');
  await card(page, BENCH).locator('[data-inp="w"]').first().fill('');
  await tick(page, BENCH, 0);
  await expect(toast(page)).toContainText('Enter the weight and reps first.');
  await expect(page.locator('.set.done')).toHaveCount(0);

  // Saving fails: the message stays until OK, also under another one.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await card(page, BENCH).locator('[data-inp="w"]').first().fill('30');
  await expect(toast(page)).toContainText('Could not save: storage is full or blocked.');
  await page.clock.runFor(60_000);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(toast(page)).toContainText('Tick at least one set first.');
  await page.clock.runFor(5_000);
  await expect(toast(page)).toContainText('Could not save');
  await toast(page).getByRole('button', { name: 'OK' }).click();
  await expect(toast(page)).toBeHidden();
});

test('a new workout needs a name of its own', async ({ page }) => {
  await seed(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: '+ Add workout' }).click();
  const sheet = page.locator('#ask');
  await expect(sheet.getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sheet).toContainText('Enter a name.');
  await sheet.getByLabel('Name').fill('upper body 1');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(sheet).toContainText('You already have a workout called Upper body 1.');
  await sheet.getByLabel('Name').fill('Arms');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('heading', { name: 'Arms' })).toBeVisible();
});

/* The timer and the progress line must never cover the set being entered: at full height, and with a keyboard taking the lower part. */
for (const [what, height] of [
  ['a full screen', 844],
  ['the keyboard open', 508],
])
  // prettier-ignore
  test(`the bar never covers the set being entered: 390 px wide, ${what}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await tick(page, BENCH, 0); // the timer row is showing: the bar at its tallest
    await expect(rest(page)).toBeVisible();
    const clear = async row => {
      const [set, bar] = [await row.boundingBox(), await page.locator('#dock').boundingBox()];
      expect(set.y, 'top of the set').toBeGreaterThanOrEqual(0);
      expect(set.y + set.height, 'bottom of the set').toBeLessThanOrEqual(bar.y);
    };
    const rows = page.locator('.set:not(.done)');
    for (let i = 0; i < (await rows.count()); i++) {
      const row = rows.nth(i);
      // As far down as the page allows while the set can still be tapped, then the keyboard opens.
      await page.setViewportSize({ width: 390, height: 844 });
      await row.evaluate(r => window.scrollBy(0, r.getBoundingClientRect().bottom - innerHeight + 30));
      await row.locator('input').last().evaluate(el => el.focus({ preventScroll: true })); // prettier-ignore
      await page.setViewportSize({ width: 390, height });
      await expect(async () => clear(row)).toPass({ timeout: 2000 });
    }
  });

test('ticking a set keeps the next one clear of the bar as the timer appears', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const row = card(page, 'Seated machine row'),
    first = row.locator('.set').first(),
    second = row.locator('.set').nth(1);
  await first.locator('[data-inp="w"]').fill('9');
  // The second set just above the bar, where the timer row will come.
  const bar = await page.locator('#dock').boundingBox();
  await second.evaluate((r, y) => window.scrollBy(0, r.getBoundingClientRect().bottom - y), bar.y);
  const placed = await second.boundingBox();
  expect(Math.abs(placed.y + placed.height - bar.y)).toBeLessThan(2);
  await first.locator('.check').click();
  await expect(rest(page)).toBeVisible();
  await expect(async () => {
    const [set, now] = [await second.boundingBox(), await page.locator('#dock').boundingBox()];
    expect(now.height).toBeGreaterThan(bar.height);
    expect(set.y + set.height).toBeLessThanOrEqual(now.y);
  }).toPass({ timeout: 3000 });
});

test('at 360 and 390 px nothing is wider than the screen and buttons are big enough', async ({ page }) => {
  await open(page);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await tab(page, 'today');
    await page.locator('.set:not(.done) .check').first().click();
    await expect(rest(page)).toBeVisible();
    for (const b of await page.locator('#dock button').all())
      expect((await b.boundingBox()).height, await b.textContent()).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('button', { name: 'Skip' }).click();
    await tab(page, 'plan');
    for (const b of await page.locator('#training button, #training select').all())
      expect((await b.boundingBox()).height, await b.textContent()).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('button', { name: 'Erase all data' }).click();
    for (const b of await page.locator('#ask button').all())
      expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const box = await page.locator('#ask').boundingBox();
    expect([box.x, box.width, Math.round(box.y + box.height)]).toEqual([0, width, 800]);
    await page.locator('#ask').getByRole('button', { name: 'Cancel' }).click();
  }
});
