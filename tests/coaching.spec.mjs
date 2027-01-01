// Phase 3: the advice, the labels on Progress and the plan check.
import { test, expect } from '@playwright/test';
import { seed, tab, readState, startWith, daysAgo } from './helpers.mjs';

const NOW = new Date('2026-12-21T09:00:00'); // a Monday, so the last 4 full weeks end yesterday
const NAMES = ['Upper body 1', 'Lower body 1', 'Upper body 2', 'Lower body 2'];
/** `perWeek` sessions in each of the last 4 full weeks, from the default plan in rotation, every planned set done and a little better each time. */
async function train(page, perWeek, change = st => st) {
  await page.clock.install({ time: NOW });
  const st = JSON.parse(await seed(page, []));
  st.sessions.push({ id: 'before', date: daysAgo(30, NOW), name: 'Before', entries: [] }); // the log covers all 4 weeks
  let n = 0;
  for (let week = 4; week >= 1; week--)
    for (let i = 0; i < perWeek; i++, n++) {
      const p = st.plan.find(w => w.name === NAMES[n % 4]);
      st.sessions.push({
        id: 's' + n,
        date: daysAgo((week - 1) * 7 + 1 + 2 * (perWeek - 1 - i), NOW), // every other day up to Sunday
        name: p.name,
        entries: p.items.map(it => ({
          ex: it.ex,
          sets: Array.from({ length: it.sets }, () => [20 + 2.5 * n, it.min + Math.floor(n / 4)]),
        })),
      });
    }
  st.body = [1, 2, 3, 4, 5, 6].map(d => ({ date: daysAgo(d, NOW), weight: 80, waist: 84, protein: true }));
  st.draft = null;
  await startWith(page, JSON.stringify(change(st)));
}
const items = page => page.locator('.todo');

test('low attendance: one item, with the way to act on it and how it was worked out', async ({ page }) => {
  await train(page, 1);
  await tab(page, 'progress');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).toContainText('1.0 sessions a week over the last 4 full weeks');
  const why = items(page).locator('.why p');
  await expect(why).toBeHidden();
  await items(page).getByText('Why?').click();
  await expect(why).toContainText('You trained on 4 days in the last 4 full weeks');
  await items(page).getByRole('button', { name: "Start today's workout" }).click();
  await expect(page.locator('h1')).toHaveText('Today');
});

test('three sessions on a plan of four: the sessions are named, not every muscle', async ({ page }) => {
  await train(page, 3);
  await tab(page, 'progress');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).toContainText('3.0 of 4 planned sessions a week');
  // Doing what it suggests clears it.
  await tab(page, 'plan');
  await page.getByLabel('Sessions / week').fill('3');
  await page.getByLabel('Sessions / week').blur();
  await tab(page, 'progress');
  await expect(items(page)).toContainText('On track: 3.0 sessions a week');
});

test('the first item also shows on Today, under the heading, but not while editing a past session', async ({
  page,
}) => {
  await train(page, 4, st => ({ ...st, body: [] }));
  const card = page.locator('h1 ~ .next');
  await expect(card).toContainText('Weight and waist: not logged yet');
  await card.getByRole('button', { name: 'Log weight' }).click();
  await expect(page.locator('h1')).toHaveText('Progress');
  await expect(page.locator('#bw')).toBeFocused();
  await expect(page.locator('#bw')).toBeInViewport();
  await tab(page, 'history');
  await page.locator('.sess').first().click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('h1')).toHaveText('Edit session');
  await expect(page.locator('.next')).toHaveCount(0);
});

test('the day after a first workout, Today says nothing about sessions a week', async ({ page }) => {
  await seed(page, [
    { id: 'a', date: daysAgo(1), name: 'Upper body 1', entries: [{ ex: 'Back squat', sets: [[40, 8]] }] },
  ]);
  await expect(page.locator('.next')).toContainText('Weight and waist: not logged yet');
  await tab(page, 'progress');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).not.toContainText(/sessions a week|planned/);
});

test('Today has no button for the workout it already shows', async ({ page }) => {
  await seed(page, []);
  await expect(page.locator('.next')).toContainText('No workouts logged yet');
  await expect(page.locator('.next [data-act="advice"]')).toHaveCount(0);
});

test('numbers on Progress have labels: est. 1-rep max, and done and planned hard sets', async ({ page }) => {
  await train(page, 4);
  await tab(page, 'progress');
  await expect(page.locator('.lift', { hasText: 'Back squat' }).locator('.val')).toContainText(
    /\d+ kg\s*est\. 1-rep max/,
  );
  await expect(page.locator('.lift', { hasText: 'Pull-ups' }).locator('.val')).toContainText(/\d+ reps\s*best set/);
  const card = page.locator('.card', { hasText: 'Hard sets a week' });
  await expect(card.locator('.vol.hd span')).toHaveText(['', '', 'last 7 days', '4-week average', 'planned']);
  const chest = card.locator('.vol', { hasText: 'Chest' });
  await expect(chest.locator('> :nth-child(n + 3)')).toHaveText(['3', '9', '9']); // Upper body 1 was 7 days ago
  await expect(card.locator('.vol', { hasText: 'Triceps' }).locator('> :last-child')).toHaveText('9'); // 3 direct, 6 as a helper
  await expect(page.locator('#view')).not.toContainText(/aim for 10|10 or more/i);
});

test('leg curl on Lower body 1, after Lower body 2: "Same weight, one more rep"', async ({ page }) => {
  await seed(page, [
    { id: 'a', date: daysAgo(4), name: 'Lower body 2', entries: [{ ex: 'Leg curl', sets: [[6, 11], [6, 10]] }] }, // prettier-ignore
    { id: 'b', date: daysAgo(2), name: 'Upper body 1', entries: [{ ex: 'Barbell curl', sets: [[10, 8]] }] }, // prettier-ignore
  ]);
  const card = page.locator('.ex', { hasText: 'Leg curl' });
  await expect(card.locator('.goal')).toContainText('Same weight, one more rep.');
  await expect(card.locator('[data-inp="r"]')).toHaveCount(3);
  expect(await card.locator('[data-inp="r"]').evaluateAll(els => els.map(e => e.value))).toEqual(['12', '10', '8']);
});

test('the plan check follows edits to the plan, the sessions a week and helper muscles', async ({ page }) => {
  await seed(page, []);
  await tab(page, 'plan');
  const row = m => page.locator('#plancheck .chk', { hasText: m });
  await expect(row('Chest')).toHaveText(/Chest\s*9\s*9\s*under 10/);
  await expect(row('Quads')).toHaveText(/Quads\s*11\s*11\s*$/);
  await expect(row('Hamstrings & glutes')).toHaveText(/8\s*12\s*$/);

  const bench = page.locator('.pl', { hasText: 'Barbell bench press' }).first();
  await bench.getByLabel('sets').fill('4');
  await bench.getByLabel('sets').blur();
  await expect(row('Chest')).toHaveText(/Chest\s*10\s*10\s*$/);
  await expect(row('Triceps')).toHaveText(/3\s*9\.5\s*under 10/);

  await page.getByLabel('Sessions / week').fill('2');
  await page.getByLabel('Sessions / week').blur();
  await expect(row('Chest')).toHaveText(/Chest\s*5\s*5\s*under 10/);
  await expect(page.locator('#plancheck')).toContainText('at 2 sessions a week');
  expect((await readState(page)).settings.target).toBe(2);
});

test('everything new fits a 360 px screen, and its buttons are at least 44 px tall', async ({ page }) => {
  await train(page, 1);
  await page.setViewportSize({ width: 360, height: 780 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const tall = async (where, sel) => {
    const boxes = await page.locator(`${where} :is(${sel})`).evaluateAll(els => els.map(e => [e.textContent, e.getBoundingClientRect().height])); // prettier-ignore
    expect(boxes.length).toBeGreaterThan(0);
    for (const [text, height] of boxes) expect(height, text).toBeGreaterThanOrEqual(44);
  };
  await page.reload();
  expect(await fits()).toBe(true);
  await tall('.next', 'summary');
  await tab(page, 'progress');
  expect(await fits()).toBe(true);
  await tall('#view', '.why summary, .go, [data-act="lifts"]');
  await tab(page, 'plan');
  expect(await fits()).toBe(true);
  await tall('#view', '.exname, .links button, [data-act="reorder"], .why summary');
  await page.getByRole('button', { name: 'Change order' }).first().click();
  expect(await fits()).toBe(true);
  await tall('#view', '.mv button');
  await page.locator('.exname').first().click();
  await tall('#dlg', '.picks label:not([hidden]), button');
});
