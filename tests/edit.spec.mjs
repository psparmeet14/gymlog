// Phase 3: renaming and changing exercises, renaming workouts, changing the order and choosing lifts.
import { test, expect } from '@playwright/test';
import { seed, tab, readState, content, startWith, watchErrors, acceptDialogs, daysAgo } from './helpers.mjs';

const OLD = 'Barbell bench press';
const openEditor = async (page, name) => {
  await tab(page, 'plan');
  await page.getByLabel('Edit an exercise').selectOption(name);
  await expect(page.locator('#dlg h2')).toHaveText('Edit exercise');
};
const save = page => page.locator('#dlg').getByRole('button', { name: 'Save' }).click();

test('renaming an exercise keeps every past session, the plan, key lifts and the workout in progress', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await seed(page);
  // A workout in progress with that exercise, one set ticked.
  await page.getByLabel('Workout', { exact: true }).selectOption('Upper body 1');
  await page.locator('.ex', { hasText: OLD }).locator('[data-act="done"]').first().click();
  const before = await readState(page);
  const uses = s => JSON.stringify(s).split(`"${OLD}"`).length - 1;
  expect(before.sessions.filter(s => s.entries.some(e => e.ex === OLD))).toHaveLength(6);

  await tab(page, 'plan');
  await page.locator('.exname', { hasText: OLD }).click();
  await page.locator('#dlg').getByLabel('Name').fill('  Flat bench ');
  await save(page);
  await expect(page.locator('#dlg')).toBeHidden();

  const after = await readState(page);
  expect(uses(after)).toBe(0);
  // The same data with only the name changed.
  expect(content(after)).toEqual(content(JSON.stringify(before).replaceAll(`"${OLD}"`, '"Flat bench"')));

  await page.reload();
  await expect(page.locator('.ex', { hasText: 'Flat bench' }).locator('.set.done')).toHaveCount(1);
  await tab(page, 'history');
  for (let i = 0; i < 6; i++) {
    await page.locator('.sess').nth(i).click();
    await expect(page.locator('.entry').first()).toContainText('Flat bench 30×8, 30×8, 30×7');
    await page.locator('.sess').nth(i).click();
  }
  await tab(page, 'progress');
  await expect(page.locator('.lift .name').first()).toHaveText('Flat bench');
  expect(errors).toEqual([]);
});

test('a name that is taken is refused, and nothing changes', async ({ page }) => {
  await seed(page);
  const before = await readState(page);
  await openEditor(page, OLD);
  const name = page.locator('#dlg').getByLabel('Name');
  await name.fill('leg curl');
  await save(page);
  await expect(page.locator('#dlg [role="alert"]')).toHaveText('You already have an exercise called Leg curl.');
  await name.fill('');
  await save(page);
  await expect(page.locator('#dlg [role="alert"]')).toHaveText('Enter a name.');
  await page.locator('#dlg').getByRole('button', { name: 'Cancel' }).click();
  expect(await readState(page)).toEqual(before);
});

test('saving the dialog without changes changes nothing', async ({ page }) => {
  await seed(page);
  const before = await readState(page);
  for (const name of [OLD, 'Plank', 'Leg curl']) {
    await openEditor(page, name);
    await save(page);
  }
  expect(await readState(page)).toEqual(before);
});

test('muscle, helper muscles, type and weight step can be changed; past sets keep their numbers', async ({ page }) => {
  await seed(page, [
    { id: 'a', date: daysAgo(2), name: 'Lower body 2', entries: [{ ex: OLD, sets: [[30, 10], [30, 10], [30, 10]] }] }, // prettier-ignore
  ]);
  const goal = page.locator('.ex', { hasText: OLD }).locator('[data-inp="w"]').first();
  await expect(goal).toHaveValue('32.5'); // every set at the top: up by the usual 2.5
  const sessions = (await readState(page)).sessions;

  await openEditor(page, OLD);
  const dlg = page.locator('#dlg');
  const helper = name => dlg.locator(`[name="also"][value="${name}"]`);
  await expect(helper('Triceps')).toBeChecked();
  await dlg.getByLabel('Logged as').selectOption('kg');
  await expect(dlg.locator('#etnote')).toHaveText(
    'Past sets keep the same numbers and will be read as: Dumbbell / machine (kg).',
  );
  await dlg.getByLabel('Weight goes up by').fill('x');
  await save(page);
  await expect(dlg.getByRole('alert')).toHaveText('Enter how much the weight goes up by, like 2.5.');
  await dlg.getByLabel('Weight goes up by').fill('1,25');
  await dlg.getByLabel('Main muscle').selectOption('Shoulders');
  await expect(helper('Shoulders')).toBeHidden(); // it can't help itself
  await helper('Triceps').uncheck();
  await helper('Chest').check();
  await save(page);

  const st = await readState(page);
  expect(st.exercises[OLD]).toEqual({ muscle: 'Shoulders', type: 'kg', inc: 1.25, also: ['Chest'] });
  expect(st.sessions).toEqual(sessions);
  await tab(page, 'today');
  await expect(goal).toHaveValue('31.25'); // today's target uses the new step
  await tab(page, 'plan');
  await expect(page.locator('#plancheck .chk', { hasText: 'Shoulders' })).toHaveText(/11\s*11\s*$/);
});

test('renaming a workout renames its past sessions, and the rotation keeps its place', async ({ page }) => {
  await seed(page); // the last session is Lower body 1, so Upper body 2 is next
  await expect(page.getByLabel('Workout', { exact: true })).toHaveValue('Upper body 2');
  await tab(page, 'plan');
  const rename = page.locator('.card', { hasText: 'Lower body 1' }).getByRole('button', { name: 'Rename' });
  await rename.click();
  const sheet = page.locator('#ask'),
    name = sheet.getByLabel('Name');
  await expect(name).toHaveValue('Lower body 1');
  await name.fill('Upper body 2');
  await sheet.getByRole('button', { name: 'Rename' }).click();
  await expect(sheet).toContainText('You already have a workout called Upper body 2.');
  await name.fill(' Legs ');
  await name.press('Enter');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Legs', exact: true })).toBeVisible();
  const st = await readState(page);
  expect(st.sessions.map(s => s.name)).not.toContain('Lower body 1');
  expect(st.sessions.at(-1).name).toBe('Legs');
  await tab(page, 'history');
  await expect(page.locator('.sess').first()).toContainText('Legs');
  await tab(page, 'today');
  await expect(page.getByLabel('Workout', { exact: true })).toHaveValue('Upper body 2');
});

test('exercises move up and down, and today follows unless it is under way', async ({ page }) => {
  await seed(page, []);
  const first = page.locator('.card.ex h2').first();
  await expect(first).toHaveText(OLD);
  await tab(page, 'plan');
  const card = page.locator('[data-p="0"]');
  await card.getByRole('button', { name: 'Change order' }).click();
  const names = () => card.locator('.mv span').allTextContents();
  await expect(card.getByRole('button', { name: `Move ${OLD} up` })).toBeDisabled();
  await card.getByRole('button', { name: `Move ${OLD} down` }).click();
  await expect(card.getByRole('button', { name: `Move ${OLD} down` })).toBeFocused(); // press again to go on
  await page.keyboard.press('Enter');
  expect((await names()).slice(0, 3)).toEqual(['Seated machine row', 'Incline DB press', OLD]);
  await card.getByRole('button', { name: 'Move Incline DB press up' }).click();
  expect((await names()).slice(0, 3)).toEqual(['Incline DB press', 'Seated machine row', OLD]);
  await card.getByRole('button', { name: 'Done' }).click();
  await expect(card.locator('.exname').first()).toHaveText('Incline DB press');
  await tab(page, 'today');
  await expect(first).toHaveText('Incline DB press');

  // With a set ticked, today's workout stays as it is.
  await page.locator('[data-inp="w"]').first().fill('20');
  await page.locator('[data-act="done"]').first().click();
  await tab(page, 'plan');
  await card.getByRole('button', { name: 'Change order' }).click();
  await card.getByRole('button', { name: 'Move Incline DB press down' }).click();
  await tab(page, 'today');
  await expect(first).toHaveText('Incline DB press');
  await expect(page.locator('.set.done')).toHaveCount(1);
});

test('the lifts under Strength can be chosen, and keep their order', async ({ page }) => {
  await seed(page);
  await tab(page, 'progress');
  await page.getByRole('button', { name: 'Choose lifts' }).click();
  const dlg = page.locator('#dlg');
  await dlg.getByLabel('Deadlift', { exact: true }).uncheck();
  await dlg.getByLabel('Seated machine row').check();
  await save(page);
  await expect(page.locator('.lift .name')).toHaveText([
    OLD,
    'Back squat',
    'Seated DB press',
    'Pull-ups',
    'Seated machine row',
  ]);
  await page.reload();
  await tab(page, 'progress');
  await expect(page.locator('.lift .name')).toHaveCount(5);
});

test('a crafted exercise name is only ever shown as text', async ({ page }) => {
  const XSS = '"><img src=x onerror="window.__xss=1">';
  await acceptDialogs(page);
  const st = JSON.parse(await seed(page));
  await startWith(
    page,
    JSON.stringify(st)
      .replaceAll(`"${OLD}"`, JSON.stringify(XSS))
      .replaceAll('"Upper body 1"', JSON.stringify('W' + XSS)),
  );
  await tab(page, 'plan');
  await page.locator('.exname').first().click();
  await expect(page.locator('#dlg').getByLabel('Name')).toHaveValue(XSS);
  await page.locator('#dlg').getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Change order' }).first().click();
  await tab(page, 'progress');
  await page.getByRole('button', { name: 'Choose lifts' }).click();
  await expect(page.locator('#dlg').getByLabel(XSS)).toBeChecked();
  expect(await page.locator('img').count()).toBe(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});
