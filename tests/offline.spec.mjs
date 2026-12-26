// Offline support and updates, with the service worker running (the other specs block it).
import { test, expect } from '@playwright/test';
import { KEY, seed, tab, watchErrors } from './helpers.mjs';

test.use({ serviceWorkers: 'allow' });

const controlled = page => page.waitForFunction(() => navigator.serviceWorker.controller !== null);
const cacheNames = page => page.evaluate(() => caches.keys());
/** From now on the server has a new version for this browser context: sw.js comes with another VERSION, like after a deploy (see tests/server.mjs). */
const shipNewVersion = (context, v = 'next') =>
  context.addCookies([{ name: 'test-sw-version', value: v, url: 'http://localhost:4173' }]);
const checkForUpdate = page => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));

test('after one online load, the app opens and works with the network off', async ({ page, context }) => {
  const errors = watchErrors(page),
    failed = [];
  page.on('requestfailed', r => failed.push(r.url()));
  await seed(page);
  await controlled(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Today');
  for (const [name, title] of [
    ['progress', 'Progress'],
    ['history', 'History'],
    ['plan', 'Plan'],
    ['learn', 'The basics'],
    ['today', 'Today'],
  ]) {
    await tab(page, name);
    await expect(page.locator('h1')).toHaveText(title);
  }
  await tab(page, 'history');
  await expect(page.locator('.sess')).toHaveCount(6);
  await tab(page, 'learn'); // the whole page and the calculator, not only the heading
  await expect(page.locator('#view details')).toHaveCount(11);
  await page.locator('#numbers > summary').click();
  await expect(page.locator('#result')).toContainText('Still needed');

  const other = await context.newPage(); // a fresh start, not a reload
  await other.goto('/');
  await expect(other.locator('h1')).toHaveText('Today');
  await other.goto('/learn.html'); // the page on its own is itself, not the app
  await expect(other.locator('h1')).toHaveText('The basics');
  await expect(other.locator('#tabs')).toHaveCount(0);
  expect(failed).toEqual([]);
  expect(errors).toEqual([]);
});

test('the first install shows no update notice', async ({ page }) => {
  await page.goto('/');
  await controlled(page);
  await checkForUpdate(page);
  await expect(page.locator('#toast')).toBeHidden();
  expect((await cacheNames(page)).length).toBe(1);
});

test('a new version downloads in the background, shows "Update ready" until tapped, and Reload switches to it', async ({
  page,
  context,
}) => {
  await page.clock.install();
  await page.goto('/');
  await controlled(page);
  const [first] = await cacheNames(page);
  await page.evaluate(k => localStorage.setItem(k + '.probe', 'kept'), KEY);

  await shipNewVersion(context);
  await checkForUpdate(page);
  const notice = page.locator('#toast');
  await expect(notice).toContainText('Update ready');
  expect((await notice.getByRole('button', { name: 'Reload' }).boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.clock.runFor(10 * 60_000);
  await expect(notice).toBeVisible(); // it stays until tapped
  expect(await cacheNames(page)).toEqual(expect.arrayContaining([first, 'gymlog-next'])); // downloaded, not yet in use

  await Promise.all([page.waitForEvent('load'), notice.getByRole('button', { name: 'Reload' }).click()]);
  await expect.poll(() => cacheNames(page)).toEqual(['gymlog-next']);
  await expect(page.locator('h1')).toHaveText('Today');
  await expect(page.locator('#toast')).toBeHidden();
  expect(await page.evaluate(k => localStorage.getItem(k + '.probe'), KEY)).toBe('kept');
});

test('until Reload is tapped, the page keeps running the version it started with', async ({ page, context }) => {
  await page.goto('/');
  await controlled(page);
  const [first] = await cacheNames(page);
  await shipNewVersion(context);
  await checkForUpdate(page);
  await expect(page.locator('#toast')).toContainText('Update ready');
  await page.reload(); // the new version waits while this tab is open
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!r.waiting))).toBe(true);
  expect(await cacheNames(page)).toContain(first);
  await expect(page.locator('#toast')).toContainText('Update ready');
});

test('Reload works in every open tab, also after another tab has switched to the new version', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await controlled(page);
  const other = await context.newPage();
  await other.goto('/');
  await controlled(other);
  await shipNewVersion(context);
  await checkForUpdate(page);
  await expect(other.locator('#toast')).toContainText('Update ready');

  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reload' }).click()]);
  await expect.poll(() => cacheNames(page)).toEqual(['gymlog-next']);
  await expect(other.locator('#toast')).toContainText('Update ready'); // this tab still runs the old version
  await Promise.all([other.waitForEvent('load'), other.getByRole('button', { name: 'Reload' }).click()]);
  await expect(other.locator('h1')).toHaveText('Today');
  await expect(other.locator('#toast')).toBeHidden();
});

test('Reload works when the new version took over on its own, as it does after the network-first version', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await controlled(page);
  await page.evaluate(() => caches.open('gymlog-v2')); // what the network-first version leaves behind
  await shipNewVersion(context);
  await checkForUpdate(page);
  await expect(page.locator('#toast')).toContainText('Update ready');
  await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then(r => !r.waiting && !r.installing));

  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reload' }).click()]);
  await expect.poll(() => cacheNames(page)).toEqual(['gymlog-next']);
  await expect(page.locator('#toast')).toBeHidden();
});

test('Reload on the "saved by a newer version" screen switches to a newer app when there is one', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await controlled(page);
  await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ v: 99, sessions: [] })), KEY);
  await page.reload();
  await expect(page.locator('#recovery h1')).toHaveText('Saved by a newer version of Gymlog');

  await shipNewVersion(context);
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reload' }).click()]);
  await expect.poll(() => cacheNames(page)).toEqual(['gymlog-next']);
  expect(JSON.parse(await page.evaluate(k => localStorage.getItem(k), KEY))).toEqual({ v: 99, sessions: [] }); // untouched
});
