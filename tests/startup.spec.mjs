// Problem 1: saved data the app can't read must never be replaced at startup.
import { test, expect } from '@playwright/test';
import { KEY, readRaw, startWith, watchErrors, seed } from './helpers.mjs';

test('damaged data is left untouched and the recovery screen appears', async ({ page }) => {
  const damaged = '{"v":1,"sessions":[{"id":"s1","date":"2026-11-01","name":"Upper body 1","entries":[';
  await startWith(page, damaged);
  await expect(page.getByRole('heading', { name: "Your saved data can't be read" })).toBeVisible();
  expect(await readRaw(page)).toBe(damaged);
  await page.reload();
  expect(await readRaw(page)).toBe(damaged);
});

test('data from a newer version is left untouched and the app says so', async ({ page }) => {
  const newer = JSON.stringify({ v: 99, sessions: [{ id: 's1', date: '2026-11-01', name: 'X', entries: [] }], plan: [], future: { kept: true } });
  await startWith(page, newer);
  await expect(page.getByRole('heading', { name: 'Saved by a newer version of Gymlog' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
  expect(await readRaw(page)).toBe(newer);
});

test('data that is not Gymlog data at all is left untouched', async ({ page }) => {
  for (const raw of ['[]', '42', '{"hello":"world"}', '{"v":1,"sessions":"none"}']) {
    await startWith(page, raw);
    await expect(page.getByRole('heading', { name: "Your saved data can't be read" })).toBeVisible();
    expect(await readRaw(page)).toBe(raw);
  }
});

test('good data opens normally with no errors', async ({ page }) => {
  const errors = watchErrors(page);
  const raw = await seed(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect(JSON.parse(await readRaw(page)).sessions).toHaveLength(JSON.parse(raw).sessions.length);
  expect(errors).toEqual([]);
  void KEY;
});
