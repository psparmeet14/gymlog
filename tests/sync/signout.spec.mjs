// Signing out: the log stays on the device, or goes once the account has everything.
import { test, expect } from '@playwright/test';
import { readState, seed, tab, logOneSet, sampleSessions, listSnapshots } from '../helpers.mjs';
import {
  device,
  newEmail,
  signIn,
  syncNow,
  expectSame,
  expectNoErrors,
  fillAccount,
  line,
  log,
  stored,
  uidOf,
  PASSWORD,
  SERVERS,
} from './helpers.mjs';

const dlg = page => page.locator('#dlg');
const press = (page, name) => dlg(page).getByRole('button', { name }).click();
const isSignedIn = page => page.evaluate(() => !!JSON.parse(localStorage.getItem('gymlog.sync'))?.session);
const keys = page => page.evaluate(() => Object.keys(localStorage));
/** A signed-in device with four sessions, showing the Backup card. */
async function signedIn(browser) {
  const email = newEmail(),
    page = await device(browser);
  await seed(page, sampleSessions(4));
  await signIn(page, email, { isNew: true });
  return { email, page };
}
async function signOut(page) {
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Sign out' }).click();
}
const add = (page, id) =>
  page.evaluate(
    x =>
      window.gymlog.importData({
        format: 'gymlog-history',
        sessions: [
          {
            id: x,
            date: '2026-06-01',
            name: 'Upper body 1',
            entries: [{ ex: 'Barbell bench press', sets: [[40, 6]] }],
          },
        ],
      }),
    id,
  );
/** Nothing of the person is left on the device. */
async function expectClean(page, email) {
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.locator('.sub')).toHaveText('No sessions yet');
  await expect(page.locator('#havelog')).toBeVisible();
  const s = await readState(page);
  expect([s.sessions, s.body, s.deleted]).toEqual([[], [], { sessions: {}, body: {} }]);
  expect(await keys(page)).toEqual(['gymlog.v1']);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(email);
  expect(await listSnapshots(page)).toEqual([]);
}

test('remove from this device: the last change is sent first, then nothing is left here and signing in brings it all back', async ({
  browser,
}) => {
  const { email, page } = await signedIn(browser),
    other = await device(browser);
  await signIn(other, email);
  // Something only in memory, something to undo, and earlier versions.
  await tab(page, 'learn');
  await page.locator('#numbers > summary').click();
  await page.locator('#numbers').getByLabel('Weight (kg)').fill('83');
  await page.locator('#numbers').getByLabel('Weight (kg)').blur();
  await add(other, 'from-other');
  await syncNow(other);
  await add(page, 'just-now');
  expect((await listSnapshots(page)).length).toBeGreaterThan(0);
  await tab(page, 'history');
  await page.locator('.sess[data-id="s-test-1"]').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#toast')).toContainText('Undo');

  await signOut(page);
  await expect(dlg(page)).toContainText(`You are signed in as ${email}.`);
  await press(page, 'Remove from this device');
  await expect(page.locator('#toast')).toHaveText('Signed out. Your log is removed from this device.');
  await expectClean(page, email);
  await tab(page, 'learn');
  await page.locator('#numbers > summary').click();
  await expect(page.locator('#numbers').getByLabel('Weight (kg)')).toHaveValue('');
  await page.reload();
  await expectClean(page, email);

  await syncNow(other);
  const ids = (await log(other)).sessions.map(s => s.id);
  expect(ids).toEqual(['from-other', 'just-now', 's-test-2', 's-test-3', 's-test-4']);
  await page.locator('#havelog').getByRole('button', { name: 'Sign in' }).click();
  await fillAccount(page, email);
  await expect(page.locator('.sub')).toContainText('Last session');
  const same = await expectSame(page, other);
  expect(JSON.stringify(same)).not.toContain('"versions":['); // and nothing to choose between
  expectNoErrors(page, other);
});

test('offline: it says what would be lost, and removes it only when told to', async ({ browser }) => {
  const { email, page } = await signedIn(browser),
    uid = await uidOf(page);
  await page.context().setOffline(true);
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText("Can't check your account");
  await expect(dlg(page)).toContainText(
    'As far as this device knows, your account has everything. Last synced just now.',
  );
  await press(page, 'Cancel');

  await add(page, 'offline-1');
  await tab(page, 'progress');
  await page.locator('#bw').fill('80');
  await page.getByRole('button', { name: 'Save today' }).click();
  const before = await log(page);
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText("Can't reach the server.");
  await expect(dlg(page)).toContainText('Only on this device: 1 new or changed session, 1 body entry.');
  await press(page, 'Cancel');
  expect(await log(page)).toEqual(before);
  expect(await isSignedIn(page)).toBe(true);

  await signOut(page);
  await press(page, 'Remove from this device');
  await press(page, 'Remove anyway');
  await expectClean(page, email);
  await page.context().setOffline(false);
  await page.waitForTimeout(500);
  expect(Object.keys(await stored(uid))).toHaveLength(5); // four sessions and the profile: untouched
});

test('a workout in progress is never in the account, so it asks; keeping the log leaves everything', async ({
  browser,
}) => {
  const { page } = await signedIn(browser);
  await tab(page, 'today');
  await page.locator('[data-inp="w"]').first().fill('40');
  await page.locator('[data-act="done"]').first().click();
  const before = await readState(page);
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText('Only on this device: the workout in progress (1 set done).');
  await expect(dlg(page)).not.toContainText("Can't");
  await press(page, 'Keep on this device');
  await expect(page.locator('#toast')).toContainText('Signed out. Your log stays on this device.');
  expect(await isSignedIn(page)).toBe(false);
  expect(await readState(page)).toEqual(before);
  await tab(page, 'today');
  await expect(page.locator('.set.done')).toHaveCount(1);

  // The same for a session that is being edited.
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await dlg(page).getByLabel('Password').fill(PASSWORD);
  await dlg(page).locator('button.primary').click();
  await expect(line(page)).toHaveText('Synced just now');
  await tab(page, 'today');
  await page.locator('[data-act="done"]').first().click(); // not done after all
  await tab(page, 'history');
  await page.locator('.sess[data-id="s-test-1"]').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText('Only on this device: your changes to the session you are editing.');
});

test('while it syncs, Cancel still works, and then nothing is removed', async ({ browser }) => {
  const { page } = await signedIn(browser),
    before = await log(page);
  let release;
  const go = new Promise(r => (release = r));
  await page.route(SERVERS, async route => {
    await go;
    await route.continue();
  });
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText('Syncing first…');
  await press(page, 'Cancel');
  release();
  await expect(line(page)).toHaveText('Synced just now');
  await page.waitForTimeout(300);
  await expect(dlg(page)).toBeHidden();
  expect(await log(page)).toEqual(before);
  expect(await isSignedIn(page)).toBe(true);
});

test('an account that is gone: the log is not removed without asking', async ({ browser }) => {
  const { email, page } = await signedIn(browser),
    other = await device(browser),
    before = await log(page);
  await signIn(other, email);
  await other.getByRole('button', { name: 'Delete my account and cloud data' }).click();
  await dlg(other).getByLabel('Password').fill(PASSWORD);
  await dlg(other).locator('button.primary').click();
  await expect(other.getByRole('button', { name: 'Turn on automatic backup' })).toBeVisible();
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText("Can't check your account");
  await expect(dlg(page)).toContainText('Sign in again to go on.');
  await press(page, 'Cancel');
  expect(await log(page)).toEqual(before);
});

test('with a second tab open: it is emptied too, and does not put the log back', async ({ browser }) => {
  const { email, page } = await signedIn(browser),
    second = await page.context().newPage();
  await second.goto('/');
  await tab(second, 'history');
  await expect(second.locator('.sess')).toHaveCount(4);
  await page.bringToFront();
  await signOut(page);
  await press(page, 'Remove from this device');
  await expectClean(page, email);
  await expect(second.locator('.sess')).toHaveCount(0);
  await logOneSet(second); // saves
  expect((await readState(page)).sessions).toHaveLength(1);
  expect(await keys(page)).not.toContain('gymlog.sync');
});

test('a sync that is already under way is waited for, and a change made meanwhile is sent too', async ({ browser }) => {
  const { email, page } = await signedIn(browser),
    uid = await uidOf(page);
  let release, arrived;
  const asked = new Promise(r => (arrived = r)),
    go = new Promise(r => (release = r));
  await page.route(
    SERVERS,
    async route => {
      arrived();
      await go;
      await route.continue();
    },
    { times: 3 }, // the three questions a sync begins with
  );
  await page.getByRole('button', { name: 'Sync now' }).click();
  await asked;
  await add(page, 'meanwhile');
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText('Syncing first…');
  release();
  await expectClean(page, email);
  expect(Object.keys(await stored(uid))).toContain('sessions/meanwhile');
});

test("text that couldn't be read is named before it goes, and an old message doesn't come back", async ({
  browser,
}) => {
  const { email, page } = await signedIn(browser);
  await page.evaluate(async () => {
    localStorage.setItem('gymlog.rescue.1', '{"sessions":[');
    const { toast } = await import(new URL('src/ui/toast.js', location.href).href);
    toast('Pick the right version under History.', 'OK', undefined, 0); // stays until it's tapped
  });
  await signOut(page);
  await press(page, 'Remove from this device');
  await expect(dlg(page)).toContainText("Only on this device: saved data that couldn't be read.");
  await press(page, 'Remove anyway');
  await expectClean(page, email);
  await expect(page.locator('#toast')).toContainText('Signed out.');
  await expect(page.locator('#toast')).toBeHidden({ timeout: 8000 });
});
