// The recovery screen: every choice keeps the unreadable data, and the main key changes only when the person chooses.
import { test, expect } from '@playwright/test';
import { readRaw, startWith, acceptDialogs, chooseFile, tab, seed, sampleSessions } from './helpers.mjs';

const rescueKeys = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('gymlog.rescue.')));
const rescueValues = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('gymlog.rescue.')).map(k => localStorage.getItem(k)));

test('partly readable data: nothing changes until "Continue with what can be read"', async ({ page }) => {
  await acceptDialogs(page);
  await seed(page, sampleSessions(3));
  const state = JSON.parse(await readRaw(page));
  state.sessions.push({ id: 'bad', date: 'not a date', entries: [] });
  const raw = JSON.stringify(state);
  await startWith(page, raw);
  await expect(page.getByRole('heading', { name: "Some of your saved data can't be read" })).toBeVisible();
  await expect(page.locator('#recovery')).toContainText("1 session can't be read");
  await expect(page.locator('#tabs')).toBeHidden();
  expect(await readRaw(page)).toBe(raw);
  await page.getByRole('button', { name: 'Continue with what can be read' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect(JSON.parse(await readRaw(page)).sessions.map(s => s.id)).toEqual(state.sessions.slice(0, 3).map(s => s.id));
  expect(await rescueValues(page)).toEqual([raw]);
});

test('start fresh asks once and keeps the unreadable data aside, downloadable from Backup', async ({ page }) => {
  const seen = await acceptDialogs(page);
  const damaged = '{"v":1,"sessions":[{"id":"s1"';
  await startWith(page, damaged);
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect(seen).toEqual([expect.stringMatching(/^Start with an empty log\? The unreadable data stays/)]);
  expect(JSON.parse(await readRaw(page)).sessions).toEqual([]);
  expect(await rescueValues(page)).toEqual([damaged]);
  await tab(page, 'plan');
  await expect(page.locator('.rescue')).toContainText("Data that couldn't be read");
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.rescue').getByRole('button', { name: 'Download' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/\.txt$/);
});

test('download the saved data gives back exactly what is stored', async ({ page }) => {
  const damaged = '{"v":1,"sessions":[{"id":"s1"';
  await startWith(page, damaged);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download the saved data' }).click()]);
  const { readFile } = await import('node:fs/promises');
  expect(await readFile(await dl.path(), 'utf8')).toBe(damaged);
});

test('a backup file can be restored from the recovery screen', async ({ page }) => {
  await acceptDialogs(page);
  await startWith(page, 'garbage');
  await chooseFile(page, 'backup.json', { app: 'gymlog', v: 1, sessions: [{ id: 'k', date: '2026-10-01', name: 'Upper body 1', entries: [] }] });
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect(JSON.parse(await readRaw(page)).sessions.map(s => s.id)).toEqual(['k']);
  expect(await rescueValues(page)).toEqual(['garbage']);
});

test('opening the app again does not pile up copies of the same unreadable data', async ({ page }) => {
  await startWith(page, 'garbage');
  await page.reload();
  await page.reload();
  expect(await rescueKeys(page)).toHaveLength(1);
  expect(await readRaw(page)).toBe('garbage');
});

test('a workout in progress that cannot be read is named in a full sentence', async ({ page }) => {
  await seed(page, sampleSessions(2));
  const state = JSON.parse(await readRaw(page));
  state.draft = { made: 'nope', items: 'nope' };
  await startWith(page, JSON.stringify(state));
  await expect(page.locator('#recovery')).toContainText("The workout in progress can't be read. Everything else is fine.");
});
