// Without an account the app is what it was: nothing leaves the device, and nothing of automatic backup is loaded. Sync itself is tested in tests/sync/.
import { test, expect } from '@playwright/test';
import { seed, tab, logOneSet, readState, watchErrors, sampleSessions } from './helpers.mjs';

const config = (page, apiKey) =>
  page.route('**/src/firebase-config.js', r =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `export const FIREBASE = ${JSON.stringify({ apiKey, projectId: 'p', accounts: 'https://a.example', tokens: 'https://t.example', documents: 'https://d.example' })};`,
    }),
  );

for (const [name, key] of [
  ['this copy has no Firebase project', ''],
  ['nobody signed in', 'key'],
])
  test(`${name}: logging, body, plan and a reload stay on the device`, async ({ page }) => {
    await config(page, key);
    const errors = watchErrors(page),
      asked = [];
    page.on('request', r => asked.push(r.url()));
    await seed(page, sampleSessions(3));
    await logOneSet(page);
    await tab(page, 'progress');
    await page.locator('#bw').fill('80');
    await page.getByRole('button', { name: 'Save today' }).click();
    await tab(page, 'history');
    await page.locator('.sess').nth(1).click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await tab(page, 'plan');
    const card = page.locator('#backup');
    await expect(card).toContainText('Everything is stored on this phone only.');
    await expect(card.getByRole('button', { name: 'Turn on automatic backup' })).toHaveCount(key ? 1 : 0);
    await expect(page.locator('#backupline')).toBeVisible();
    await page.context().setOffline(true);
    await page.context().setOffline(false); // coming back online is when a signed-in device syncs
    await page.waitForTimeout(3500); // past the moment a change would be sent
    await page.reload();
    await page.waitForTimeout(300);
    expect((await readState(page)).sessions).toHaveLength(3);
    expect(asked.filter(u => !u.startsWith('http://localhost:4173/'))).toEqual([]);
    expect(asked.filter(u => u.endsWith('/firebase.js'))).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('gymlog.sync'))).toBe(null);
    expect(errors).toEqual([]);
  });

test('the account form opens and closes, and needs no network to do so', async ({ page }) => {
  await config(page, 'key');
  await page.goto('/');
  await tab(page, 'plan');
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Turn on automatic backup' }).click();
  const dlg = page.locator('#dlg');
  await expect(dlg.getByLabel('Email')).toHaveAttribute('autocomplete', 'username');
  await expect(dlg.getByLabel('Password')).toHaveAttribute('autocomplete', 'new-password');
  await dlg.getByRole('button', { name: 'Sign in' }).click();
  await expect(dlg.getByLabel('Password')).toHaveAttribute('autocomplete', 'current-password');
  for (const b of await dlg.locator('button, input').all())
    expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toBeHidden();
});

test('with an account already: "Sign in" on an empty Today, and next to "Turn on automatic backup"', async ({
  page,
}) => {
  await config(page, 'key');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  const line = page.locator('#havelog'),
    password = page.locator('#dlg').getByLabel('Password'),
    fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await expect(line).toHaveText('Already have an account? Sign in');
  expect((await line.getByRole('button').boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await fits()).toBe(true);
  await line.getByRole('button', { name: 'Sign in' }).click();
  await expect(password).toHaveAttribute('autocomplete', 'current-password'); // not the form for a new account
  await page.getByRole('button', { name: 'Cancel' }).click();

  await tab(page, 'plan');
  const boxes = [];
  for (const name of ['Turn on automatic backup', 'Sign in']) {
    const button = page.locator('#backup').getByRole('button', { name });
    boxes.push(await button.boundingBox());
    expect(await button.evaluate(b => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight)).toBe(true);
  }
  expect(boxes[0].y).toBe(boxes[1].y); // side by side
  expect(Math.min(...boxes.map(b => b.height))).toBeGreaterThanOrEqual(44);
  expect(await fits()).toBe(true);
  await page.setViewportSize({ width: 300, height: 740 }); // too narrow for both
  const narrow = name => page.locator('#backup').getByRole('button', { name }).boundingBox();
  expect((await narrow('Sign in')).y).toBeGreaterThan((await narrow('Turn on automatic backup')).y + 44);
  await page.locator('#backup').getByRole('button', { name: 'Sign in' }).click();
  await expect(password).toHaveAttribute('autocomplete', 'current-password');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await logOneSet(page);
  await expect(page.locator('.next')).toBeVisible();
  await expect(line).toHaveCount(0); // there is a log now
});

test('without a Firebase project an empty Today offers no sign-in', async ({ page }) => {
  await config(page, '');
  await page.goto('/');
  await expect(page.locator('.next')).toContainText('No workouts logged yet');
  await expect(page.getByText('Already have an account?')).toHaveCount(0);
});

test('the privacy page reads on its own and leads back to the app', async ({ page }) => {
  const asked = [];
  page.on('request', r => asked.push(new URL(r.url()).pathname));
  await page.goto('/privacy.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What is stored, and who can see it');
  expect(asked.filter(p => p.endsWith('.js'))).toEqual([]);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole('link', { name: 'Back to Gymlog' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});

test('two tabs: each follows what the other saves, and an old tab stops when a newer app saved the log', async ({
  page,
  context,
}) => {
  await seed(page, sampleSessions(3));
  const second = await context.newPage();
  await second.goto('/');
  await logOneSet(page);
  await tab(second, 'history');
  await expect(second.locator('.sess')).toHaveCount(4);
  await logOneSet(second); // used to put back the log as this tab knew it
  await expect.poll(async () => (await readState(page)).sessions.length).toBe(5);

  const newer = await page.evaluate(() => {
    const raw = JSON.stringify({ ...JSON.parse(localStorage.getItem('gymlog.v1')), v: 99 });
    localStorage.setItem('gymlog.v1', raw);
    return raw;
  });
  await expect(second.getByRole('heading', { name: 'Saved by a newer version of Gymlog' })).toBeVisible();
  expect(await second.evaluate(() => localStorage.getItem('gymlog.v1'))).toBe(newer);
});
