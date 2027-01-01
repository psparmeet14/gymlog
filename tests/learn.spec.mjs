// Phase 6: the Learn tab and page, the "Your numbers" calculator, and the goal on the Body card.
import { test, expect } from '@playwright/test';
import { seed, tab, readState, startWith, watchErrors, daysAgo } from './helpers.mjs';

const NOW = new Date('2026-12-26T09:00:00');
/** Opens the app with these body entries and settings on top of a normal log. */
async function open(page, { body = [], ...settings } = {}) {
  await page.clock.install({ time: NOW });
  const st = JSON.parse(await seed(page));
  st.body = body;
  Object.assign(st.settings, settings);
  await startWith(page, JSON.stringify(st));
}
/** Weigh-ins on `n` days, the last one `ago` days before today. */
const weighIns = (ago, n, weight, waist = null) =>
  Array.from({ length: n }, (_, i) => ({ date: daysAgo(ago + i, NOW), weight, waist, protein: true }));
const field = (page, label) => page.locator('#numbers').getByLabel(label);
const result = page => page.locator('#result');
async function openCalculator(page) {
  await tab(page, 'learn');
  await page.locator('#numbers > summary').click();
}
/** Types into a box and leaves it. */
async function type(page, label, text) {
  await field(page, label).fill(text);
  await field(page, label).blur();
}
const numbers = page => result(page).locator('.stats b').allTextContents();

test('Learn: the short version is open, and every other section opens with one tap', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await tab(page, 'learn');
  await expect(page.locator('h1')).toHaveText('The basics');
  await expect(page.locator('#tabs [aria-current="page"]')).toHaveText('Learn');
  await expect(page.getByText('Sleep 7–9 hours.', { exact: true })).toBeVisible();
  const sections = page.locator('#view > details');
  await expect(sections).toHaveCount(11); // the ten of the page, and the calculator
  for (const s of await sections.all()) {
    const inside = s.locator(':scope > :not(summary)').first();
    await expect(inside).toBeHidden();
    expect((await s.locator('summary').first().boundingBox()).height).toBeGreaterThanOrEqual(44);
    await s.locator('summary').first().click();
    await expect(inside).toBeVisible();
  }
  await expect(page.locator('footer')).toContainText('General information for healthy adults, not medical advice.');
  expect(errors).toEqual([]);
});

test('Learn: says so when the page cannot be loaded, and Try again loads it', async ({ page }) => {
  await open(page);
  await page.route('**/learn.html', r => r.abort());
  await tab(page, 'learn');
  await expect(page.locator('#view')).toContainText("This page couldn't be loaded");
  await page.unroute('**/learn.html');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('The short version')).toBeVisible();
});

for (const [how, finish] of [
  ['arrives', r => r.continue()],
  ['fails', r => r.abort()],
])
  test(`Learn: a page that ${how} late leaves the tab opened since alone`, async ({ page }) => {
    await open(page);
    let send;
    const held = new Promise(r => (send = r));
    await page.route('**/learn.html', async r => {
      await held;
      await finish(r);
    });
    await tab(page, 'learn');
    await expect(page.locator('#view')).toContainText('Loading…');
    await tab(page, 'progress');
    await page.locator('#bw').fill('80.4'); // typed, not saved yet
    const done = Promise.race([page.waitForEvent('requestfinished'), page.waitForEvent('requestfailed')]);
    send();
    await done;
    await page.waitForTimeout(100);
    await expect(page.locator('h1')).toHaveText('Progress');
    await expect(page.locator('#bw')).toHaveValue('80.4');
  });

test('learn.html reads on its own, without scripts, and links to the calculator', async ({ browser, page }) => {
  const plain = await browser.newContext({ javaScriptEnabled: false, baseURL: 'http://localhost:4173' });
  const alone = await plain.newPage();
  await alone.goto('/learn.html');
  await expect(alone).toHaveTitle(/The basics/);
  await expect(alone.getByText('Walk every day. 7,000–10,000 steps is a good target.')).toBeVisible();
  await alone.locator('summary', { hasText: 'Myths' }).click();
  await expect(alone.getByText('"Sweat means fat loss." It is water.')).toBeVisible();
  expect(await alone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await plain.close();

  await open(page);
  await page.goto('/learn.html');
  await page.getByRole('link', { name: 'Open the calculator in Gymlog' }).click();
  await expect(field(page, 'Goal')).toBeInViewport();
  await expect(page.locator('#tabs [aria-current="page"]')).toHaveText('Learn');
  await page.reload(); // the link was for that visit only
  await expect(page.locator('h1')).toHaveText('Today');
});

test('calculator: the targets for a goal, how they were worked out, and what is remembered', async ({ page }) => {
  await open(page, { body: [{ date: daysAgo(3, NOW), weight: 80, waist: null, protein: false }] });
  await openCalculator(page);
  await expect(field(page, 'Weight (kg)')).toHaveValue('80');
  await expect(field(page, 'Sessions / week')).toHaveValue('4');
  await expect(result(page)).toHaveText('Still needed: sex, age, height and goal.');
  await field(page, 'Sex').selectOption('Male');
  await type(page, 'Age', '30');
  await type(page, 'Height (cm)', '180');
  await expect(result(page)).toHaveText('Still needed: goal.');
  await field(page, 'Goal').selectOption('Lose fat');
  expect(await numbers(page)).toEqual(['2,200', '175 g', '60 g', '240 g']);
  await expect(result(page)).toContainText(
    'An estimate. Follow it for two weeks, then let your weekly average decide. Change by 100–200 calories if you are off pace.',
  );
  await result(page).getByText('How is this worked out?').click();
  await expect(result(page).locator('.why')).toContainText('about 1,780 calories a day');
  await expect(result(page).locator('.why')).toContainText('Times 1.55, for 4 sessions a week');
  await expect(result(page).locator('.why')).toContainText('that makes about 2,760. Losing fat takes off 20%.');

  // Trying other numbers changes neither the log nor the plan.
  await type(page, 'Weight (kg)', '82,5');
  await type(page, 'Sessions / week', '3');
  await field(page, 'Goal').selectOption('Gain muscle');
  await field(page, 'Daily life').selectOption('On your feet'); // 1805 × 1.475 × 1.1 = 2928.6; 1.8 × 82.5 = 148.5; (2950 − 600 − 720) ÷ 4 = 407.5
  expect(await numbers(page)).toEqual(['2,950', '150 g', '80 g', '410 g']);
  const st = await readState(page);
  expect(st.body).toHaveLength(1);
  expect(st.body[0].weight).toBe(80);
  expect(st.settings).toMatchObject({ target: 4, protein: 130, goal: 'gain', sex: 'male', age: 30, height: 180 });

  await page.reload();
  await openCalculator(page);
  await expect(field(page, 'Age')).toHaveValue('30');
  await expect(field(page, 'Weight (kg)')).toHaveValue('80');
  await expect(field(page, 'Daily life')).toHaveValue('feet');
  expect(await numbers(page)).toHaveLength(4); // worked out straight away
});

test('calculator: "Use this protein target" saves it, and Undo puts the old one back', async ({ page }) => {
  await open(page, { body: weighIns(0, 1, 80), sex: 'male', age: 30, height: 180, goal: 'lose' });
  await openCalculator(page);
  const use = page.getByRole('button', { name: 'Use this protein target' });
  expect((await use.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await use.click();
  await expect(page.locator('#toast')).toContainText('Protein target set to 175 g');
  await expect(use).toBeHidden();
  await expect(result(page)).toContainText('175 g is your protein target.');
  expect((await readState(page)).settings.protein).toBe(175);
  await tab(page, 'progress');
  await expect(page.locator('#body')).toContainText('Hit 175 g protein today');
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#body')).toContainText('Hit 130 g protein today');
  expect((await readState(page)).settings.protein).toBe(130);
});

test('calculator: under 18, underweight, the calorie floor and slips', async ({ page }) => {
  await open(page, { body: weighIns(0, 1, 50), target: 1, sex: 'female', age: 60, height: 155, goal: 'lose' });
  await openCalculator(page);
  await type(page, 'Sessions / week', '0');
  expect((await numbers(page))[0]).toBe('1,200');
  const note = result(page).locator('.hint-box');
  await expect(note).toHaveText(
    'This is the lowest target Gymlog shows for women. A slower loss is safer. But you burn about 1,210 calories a day, so on this target you will lose very little.',
  );
  const last = 'An estimate. Follow it for two weeks, then let your weekly average decide. ';
  await expect(result(page)).toContainText(
    `${last}If you are off pace, eat 100–200 calories more or walk more, but don't eat less.`,
  );
  await type(page, 'Age', '100');
  await expect(note).toContainText('But you burn about 970 calories a day, so you will not lose fat on this target.');
  await type(page, 'Age', '60');
  await type(page, 'Sessions / week', '1'); // burns 1386, so 1,200 is 13% less
  await expect(note).toHaveText('This is the lowest target Gymlog shows for women. A slower loss is safer.');

  await type(page, 'Age', '17');
  await expect(result(page).locator('.stats')).toHaveCount(0);
  await expect(result(page)).toHaveText(/If you are under 18, talk to a doctor or coach/);

  await type(page, 'Age', '35');
  await type(page, 'Height (cm)', '170'); // 50 kg is BMI 17.3
  await expect(result(page).locator('.stats')).toHaveCount(0);
  await expect(result(page)).toHaveText(/^Your weight is low for your height, .* Talk to a doctor/);
  await field(page, 'Goal').selectOption('Gain muscle');
  await expect(result(page).locator('.stats')).toHaveCount(1);

  for (const [label, text, say] of [
    ['Height (cm)', '1.7', 'Enter your height in cm, like 175.'],
    ['Age', 'old', 'Enter your age in years, like 35.'],
    ['Weight (kg)', '5', 'Enter your weight in kg, like 75.'],
  ]) {
    const before = await field(page, label).inputValue();
    await type(page, label, text);
    await expect(result(page)).toHaveText(say);
    expect((await readState(page)).settings).toMatchObject({ age: 35, height: 170 }); // a slip isn't saved
    await type(page, label, before);
  }
});

test('calculator: a typed weight stays until it is cleared or there is a new weigh-in', async ({ page }) => {
  await open(page, { body: weighIns(1, 1, 80) });
  await openCalculator(page);
  await type(page, 'Weight (kg)', '78');
  await tab(page, 'today');
  await openCalculator(page);
  await expect(field(page, 'Weight (kg)')).toHaveValue('78');
  await type(page, 'Weight (kg)', '');
  await expect(result(page)).toContainText('weight');
  await tab(page, 'today');
  await openCalculator(page);
  await expect(field(page, 'Weight (kg)')).toHaveValue('80');
  await type(page, 'Weight (kg)', '78');
  await tab(page, 'progress');
  await page.locator('#bw').fill('81');
  await page.getByRole('button', { name: 'Save today' }).click();
  await openCalculator(page);
  await expect(field(page, 'Weight (kg)')).toHaveValue('81');
});

test('Body: the weekly average, its change and one line about the goal', async ({ page }) => {
  await open(page, { body: [...weighIns(1, 4, 79.4), ...weighIns(7, 5, 80)] });
  await tab(page, 'progress');
  const pace = page.locator('#pace');
  await expect(pace.locator('p').first()).toHaveText(
    '79.4 kg on average over the last 7 days, down 0.6 kg (0.8%) from the 7 days before.',
  );
  await expect(pace).toContainText('Choose a goal to see whether this is on pace.');
  await page.locator('#bw').fill('79.1'); // typed, not saved yet
  const goal = page.locator('#body').getByLabel('Goal');
  await goal.selectOption('Lose fat');
  await expect(pace).toContainText('On pace to lose fat: 0.5–1% a week.');
  await expect(page.locator('#bw')).toHaveValue('79.1');
  await goal.selectOption('Maintain');
  await expect(pace).toContainText('Going down by more than 0.25% a week.');
  await goal.selectOption('Gain muscle');
  await expect(pace).toContainText('Too early to judge.');
  await pace.getByText('How is this worked out?').click();
  await expect(pace).toContainText('your 4 weigh-ins in the last 7 days with your 5 in the 7 days before');
  expect((await readState(page)).settings.goal).toBe('gain');
  await openCalculator(page);
  await expect(field(page, 'Goal')).toHaveValue('gain'); // the same setting
});

test('Body: someone close to the lowest target is told to walk more, not to eat less', async ({ page }) => {
  const who = { sex: 'female', age: 60, height: 155, goal: 'lose', target: 1 };
  await open(page, { body: [...weighIns(0, 5, 50), ...weighIns(7, 5, 50)], ...who });
  await tab(page, 'progress');
  await expect(page.locator('#pace')).toContainText(
    'Not going down yet. Aim for 0.5–1% a week. If next week is the same, walk more. Eating less would take you under the lowest target Gymlog shows.',
  );
});

test('Body: with fewer than 4 weigh-ins in a week it is as before', async ({ page }) => {
  await open(page, { body: [...weighIns(0, 3, 79.4), ...weighIns(7, 7, 80)], goal: 'lose' });
  await tab(page, 'progress');
  await expect(page.locator('#body .stats b')).toHaveText(['79.4', '–', '3/7']);
  await expect(page.locator('#pace')).toBeEmpty();
  // The next day's weigh-in is the fourth of the last 7 days.
  await page.clock.setFixedTime(new Date('2026-12-27T09:00:00'));
  await page.locator('#bw').fill('79.4');
  await page.getByRole('button', { name: 'Save today' }).click();
  await expect(page.locator('#pace')).toContainText('79.4 kg on average');
  // The same weight as yesterday, typed on a screen drawn yesterday, is still a weigh-in.
  expect((await readState(page)).body.find(b => b.date === '2026-12-27')).toMatchObject({
    weight: 79.4,
    protein: true,
  });
});

test('Body: waist against height, once the height is known', async ({ page }) => {
  await open(page, { body: weighIns(0, 1, 80, 93.6) });
  await tab(page, 'progress');
  await expect(page.locator('#body')).not.toContainText('of your height');
  await openCalculator(page);
  await type(page, 'Height (cm)', '180');
  await tab(page, 'progress');
  await expect(page.locator('#body')).toContainText(
    'Your waist is 0.52 of your height. Under 0.5 is the health target.',
  );
});

test('the five tabs, the calculator and the Body card fit a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, { body: [...weighIns(0, 7, 80, 90), ...weighIns(7, 7, 81)], sex: 'male', age: 30, height: 180, goal: 'lose' }); // prettier-ignore
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  for (const b of await page.locator('#tabs button').all())
    expect(await b.evaluate(x => x.scrollWidth <= x.clientWidth)).toBe(true);
  await openCalculator(page);
  expect(await fits()).toBe(true);
  await page.locator('#view > details:last-of-type > summary').click(); // the table of sources
  expect(await fits()).toBe(true);
  await tab(page, 'progress');
  expect(await fits()).toBe(true);
});
