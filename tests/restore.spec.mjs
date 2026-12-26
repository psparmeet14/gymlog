// Problem 2: restoring an incomplete backup must not break the app or lose the current data.
import { test, expect } from '@playwright/test';
import { seed, readState, watchErrors, acceptDialogs, tab, chooseFile } from './helpers.mjs';

test('a backup missing settings, body and exercises restores cleanly and every tab opens', async ({ page }) => {
  const errors = watchErrors(page);
  await acceptDialogs(page);
  await seed(page);
  await tab(page, 'plan');
  await chooseFile(page, 'thin.json', { v: 1, sessions: [{ id: 'b1', date: '2026-10-01', name: 'Upper body 1', entries: [{ ex: 'Barbell bench press', sets: [[40, 6]] }] }], plan: [] });
  await expect.poll(async () => (await readState(page)).sessions.map(s => s.id)).toEqual(['b1']);
  for (const name of ['today', 'progress', 'history', 'plan']) {
    await tab(page, name);
    await expect(page.locator('#view h1')).toBeVisible();
  }
  const s = await readState(page);
  expect(s.settings.bar).toBe(20);
  expect(Array.isArray(s.body)).toBe(true);
  expect(s.exercises['Barbell bench press']).toBeTruthy();
  expect(errors).toEqual([]);
});
