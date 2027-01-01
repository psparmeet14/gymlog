// Phase 4: the progression setting, templates and easier workouts.
import { test, expect } from '@playwright/test';
import {
  seed,
  tab,
  readState,
  content,
  startWith,
  daysAgo,
  acceptDialogs,
  listSnapshots,
  getSnapshot,
  restoreSnapshot,
  watchErrors,
} from './helpers.mjs';

const MONDAY = new Date('2026-12-21T09:00:00');
const BENCH = 'Barbell bench press';
/** A session of one exercise on a workout's day. */
const one = (id, date, name, ex, ...sets) => ({ id, date, name, entries: [{ ex, sets }] });
const card = (page, ex) => page.locator('.ex', { has: page.getByRole('heading', { name: ex, exact: true }) });
/** The sets of an exercise on Today, as [weight, reps]. */
const sets = (page, ex) =>
  card(page, ex)
    .locator('.set')
    .evaluateAll(rows => rows.map(r => [...r.querySelectorAll('input')].map(i => +i.value)));
const tick = (page, ex, n) => card(page, ex).locator('.check').nth(n).click();
const finish = page => page.getByRole('button', { name: /^Finish/ }).click();
const workout = page => page.locator('[data-chg="workout"]');
const easier = page => page.getByRole('switch', { name: 'Easier workout' });

test('weight goes up when the first set reaches the top: offered today, kept next time, back a step when it is too heavy', async ({
  page,
}) => {
  await page.clock.install({ time: MONDAY });
  await acceptDialogs(page);
  await seed(page, [one('a', daysAgo(3, MONDAY), 'Lower body 2', BENCH, [30, 9], [30, 9], [30, 8])]);
  await expect.poll(() => sets(page, BENCH)).toEqual([[30, 10], [30, 9], [30, 8]]); // prettier-ignore
  await tick(page, BENCH, 0);
  await expect(page.locator('.offer')).toHaveCount(0); // the usual setting never offers
  await tick(page, BENCH, 0);

  await tab(page, 'plan');
  await expect(page.getByLabel('Add weight when')).toHaveValue('all');
  await page.getByLabel('Add weight when').selectOption('The first set reaches the top');
  await tab(page, 'today');
  await expect(page.locator('.offer')).toHaveCount(0);
  await tick(page, BENCH, 0);
  const offer = card(page, BENCH).locator('.offer');
  await expect(offer).toContainText('Go up to 32.5 kg per side for the other 2 sets?');
  await tick(page, BENCH, 0); // unticked: no offer
  await expect(offer).toHaveCount(0);
  await tick(page, BENCH, 0);
  await offer.getByRole('button', { name: 'Use 32.5' }).click();
  await expect(offer).toHaveCount(0);
  expect(await sets(page, BENCH)).toEqual([[30, 10], [32.5, 6], [32.5, 6]]); // prettier-ignore
  await tick(page, BENCH, 1);
  await tick(page, BENCH, 2);
  await finish(page);

  // Next time it starts at the new weight, at the bottom of the range.
  await workout(page).selectOption('Upper body 1');
  expect(await sets(page, BENCH)).toEqual([[32.5, 6], [32.5, 6], [32.5, 6]]); // prettier-ignore
  // Only 4 reps there: back a step.
  const state = await readState(page);
  state.sessions.push(one('b', daysAgo(0, MONDAY), 'Upper body 1', BENCH, [35, 4], [35, 4], [35, 3]));
  state.draft = null;
  await startWith(page, JSON.stringify(state));
  await workout(page).selectOption('Upper body 1');
  expect((await sets(page, BENCH))[0]).toEqual([32.5, 10]);
  await expect(card(page, BENCH)).toContainText(
    'Too heavy last time, so back a step. It goes up again after 2 sets of 10.',
  );
});

test('the offer on a bodyweight exercise is about added weight', async ({ page }) => {
  await seed(page, [one('a', daysAgo(3), 'Lower body 1', 'Pull-ups', [0, 9], [0, 7], [0, 6])]);
  await tab(page, 'plan');
  await page.getByLabel('Add weight when').selectOption('first');
  await tab(page, 'today');
  await tick(page, 'Pull-ups', 0);
  await expect(card(page, 'Pull-ups').locator('.offer')).toContainText('Go up to 2.5 kg added for the other 2 sets?');
});

test('a template can be looked at without changing anything', async ({ page }) => {
  await seed(page);
  const before = await readState(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Start from a template' }).click();
  const dlg = page.locator('#dlg');
  await expect(dlg.getByRole('button', { name: 'Upper/Lower' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.locator('.tl')).toHaveCount(25);
  await expect(dlg.locator('.tl', { hasText: 'Romanian deadlift' })).toContainText('3 × 6–8');
  await expect(dlg.locator('.tl', { hasText: 'Plank' })).toContainText('2 × 45–90 s');
  await expect(dlg.locator('.chk', { hasText: 'Hamstrings & glutes' })).toContainText('11');
  await dlg.getByRole('button', { name: 'Full body' }).click();
  await expect(dlg.locator('h3')).toHaveText(['Full body A', 'Full body B', 'Full body C', 'Plan check']);
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  expect(await readState(page)).toEqual(before);
});

test('saying no to the question keeps the plan', async ({ page }) => {
  await seed(page);
  const before = await readState(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Start from a template' }).click();
  await page.getByRole('button', { name: 'Use this plan' }).click();
  await page.locator('#ask').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#ask')).toBeHidden();
  await expect(page.locator('#dlg')).toBeVisible(); // back at the template
  expect(await readState(page)).toEqual(before);
  expect((await listSnapshots(page)).filter(s => s.reason === 'Before a new plan')).toHaveLength(0);
});

test('applying a template keeps a copy first and leaves every session in place', async ({ page }) => {
  const asked = await acceptDialogs(page);
  await seed(page);
  const before = await readState(page);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Start from a template' }).click();
  await page.locator('#dlg').getByRole('button', { name: 'Full body' }).click();
  await page.getByRole('button', { name: 'Use this plan' }).click();
  await expect(page.locator('[data-p] h2')).toHaveText(['Full body A', 'Full body B', 'Full body C']);
  await expect(page.locator('.sub')).toContainText('3 workouts, in rotation');
  expect(asked.at(-1)).toMatch(/^Replace your plan \(4 workouts\) with Full body\? A copy of everything/);

  const after = await readState(page);
  expect(after.plan.map(p => p.name)).toEqual(['Full body A', 'Full body B', 'Full body C']);
  expect({ ...content(after), plan: null, draft: null }).toEqual({ ...content(before), plan: null, draft: null });
  const snap = (await listSnapshots(page)).find(s => s.reason === 'Before a new plan');
  expect(JSON.parse((await getSnapshot(page, snap.id)).data)).toEqual(before);
  await tab(page, 'today');
  await expect(workout(page)).toHaveValue('Full body A');

  await restoreSnapshot(page, 'Before a new plan');
  await expect(page.locator('[data-p]')).toHaveCount(4);
  expect((await readState(page)).plan).toEqual(before.plan);
});

test('a workout with ticked sets stays when a template is applied', async ({ page }) => {
  const asked = await acceptDialogs(page);
  await seed(page);
  await workout(page).selectOption('Upper body 1');
  await tick(page, BENCH, 0);
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Start from a template' }).click();
  await page.locator('#dlg').getByRole('button', { name: 'Full body' }).click();
  await page.getByRole('button', { name: 'Use this plan' }).click();
  await expect(page.locator('[data-p]')).toHaveCount(3);
  expect(asked.at(-1)).toContain('The workout you have in progress stays.');
  await tab(page, 'today');
  await expect(page.locator('.set.done')).toHaveCount(1);
});

test('an easier workout: 2 sets for half the reps, marked, and the next normal target is the same', async ({
  page,
}) => {
  await page.clock.install({ time: MONDAY });
  await acceptDialogs(page);
  const errors = watchErrors(page);
  await seed(page, [one('a', daysAgo(3, MONDAY), 'Lower body 2', BENCH, [30, 9], [30, 9], [30, 8])]);
  const normal = [[30, 10], [30, 9], [30, 8]]; // prettier-ignore
  await expect.poll(() => sets(page, BENCH)).toEqual(normal);
  await easier(page).check();
  expect(await sets(page, BENCH)).toEqual([[30, 5], [30, 5]]); // prettier-ignore
  await expect(card(page, BENCH)).toContainText('Easier: same weight, half the reps.');
  await easier(page).uncheck();
  expect(await sets(page, BENCH)).toEqual(normal);
  await easier(page).check();
  await page.reload(); // kept
  await expect(easier(page)).toBeChecked();
  await tick(page, BENCH, 0);
  await tick(page, BENCH, 1);
  await finish(page);
  await expect(page.locator('.flash')).toContainText('An easier workout, so your targets stay where they were.');

  // The rest of the week opens easier; switched off, the target is the one from before.
  await expect(easier(page)).toBeChecked();
  await expect(page.locator('.next')).toContainText('Easier week: 1 session done');
  await workout(page).selectOption('Upper body 1');
  await easier(page).uncheck();
  expect(await sets(page, BENCH)).toEqual(normal);
  await workout(page).selectOption('Lower body 1');
  await expect(easier(page)).not.toBeChecked(); // the choice stays with the workout

  // Marked in History, and still marked after an edit.
  await tab(page, 'history');
  await expect(page.locator('.sess').first()).toContainText('easier · 2 sets');
  await expect(page.locator('.sess').nth(1)).not.toContainText('easier');
  await page.locator('.sess').first().click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(easier(page)).toHaveCount(0);
  await expect(page.getByText('Logged as an easier workout.')).toBeVisible();
  await finish(page);
  expect((await readState(page)).sessions.map(s => s.easy)).toEqual([undefined, true]);

  // Monday: normal again.
  await page.clock.setFixedTime(new Date('2026-12-28T09:00:00'));
  await page.reload();
  await expect(easier(page)).not.toBeChecked();
  await workout(page).selectOption('Upper body 1');
  expect(await sets(page, BENCH)).toEqual(normal);
  expect(errors).toEqual([]);
});

test('an exercise added to an easier workout is easier too', async ({ page }) => {
  await seed(page);
  await easier(page).check();
  await page.getByRole('button', { name: '+ Add exercise' }).click();
  await page.locator('#dx').selectOption('Leg press');
  await page.getByRole('button', { name: 'OK' }).click();
  expect((await sets(page, 'Leg press')).map(s => s[1])).toEqual([6, 6]);
  await easier(page).uncheck();
  expect((await sets(page, 'Leg press')).map(s => s[1])).toEqual([8, 8, 8]);
});

test('8 weeks in a row with 3 sessions bring up an easier week on Today', async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  const list = [];
  for (let w = 0; w < 8; w++)
    for (const d of [1, 3, 5]) list.push(one(`${w}-${d}`, daysAgo(7 * w + d, MONDAY), 'Upper body 1', BENCH, [30, 8]));
  await seed(page, list);
  await expect(page.locator('.next')).toContainText('8 weeks in a row with 3 or more sessions');
  await tab(page, 'progress');
  await expect(page.locator('.todo b')).toHaveText([
    '8 weeks in a row with 3 or more sessions',
    'Weight and waist: not logged yet',
  ]);
});

test('new controls are at least 44 px high and nothing scrolls sideways at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.install({ time: MONDAY });
  const st = JSON.parse(
    await seed(page, [one('a', daysAgo(3, MONDAY), 'Lower body 2', BENCH, [30, 9], [30, 9], [30, 8])]),
  );
  st.settings.addWeight = 'first';
  st.draft = null;
  await startWith(page, JSON.stringify(st));
  const tall = async loc => expect((await loc.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await tick(page, BENCH, 0);
  await tall(page.locator('.roomy'));
  await tall(page.getByRole('button', { name: 'Use 32.5' }));
  await fits();
  await tab(page, 'plan');
  await tall(page.getByLabel('Add weight when'));
  await fits();
  await page.getByRole('button', { name: 'Start from a template' }).click();
  await tall(page.locator('#dlg').getByRole('button', { name: 'Full body' }));
  await tall(page.getByRole('button', { name: 'Use this plan' }));
  expect(await page.locator('#dlg').evaluate(d => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
});
