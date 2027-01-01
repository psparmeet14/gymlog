// Two devices on one account, through the screens: the "Done when" list of Phase 7 in docs/ROADMAP.md, and the rows of its table a person meets.
import { test, expect } from '@playwright/test';
import { readState, seed, tab, logOneSet, sampleSessions, listSnapshots, getSnapshot, daysAgo } from '../helpers.mjs';
import {
  device,
  newEmail,
  signIn,
  syncNow,
  syncAll,
  expectSame,
  expectNoErrors,
  log,
  line,
  stored,
  uidOf,
  accountExists,
  fillAccount,
  PASSWORD,
  SERVERS,
} from './helpers.mjs';

const addSessions = (page, ids, more = {}) =>
  page.evaluate(
    ([list, x]) =>
      window.gymlog.importData({
        format: 'gymlog-history',
        sessions: list.map(id => ({
          id,
          date: '2026-06-01',
          name: 'Upper body 1',
          entries: [{ ex: 'Barbell bench press', sets: [[40, 6]] }],
          ...x,
        })),
      }),
    [ids, more],
  );
/** Opens a session in History. */
async function open(page, id) {
  await tab(page, 'history');
  const inside = page.locator(`.sess[data-id="${id}"] + :is(.entry, .hint-box)`);
  if (!(await inside.count())) await page.locator(`.sess[data-id="${id}"]`).click();
  await expect(inside).toBeVisible();
}
/** Changes the reps of a session's first set, through Edit. */
async function editReps(page, id, reps) {
  await open(page, id);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('[data-inp="r"]').first().fill(String(reps));
  await page.getByRole('button', { name: /^(Save|Finish)/ }).click();
}
const reps = async (page, id) => (await readState(page)).sessions.find(s => s.id === id)?.entries[0].sets[0][1];
async function remove(page, id) {
  await open(page, id);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
}
/** Two devices that agree. */
async function pair(browser, sessions = sampleSessions(4)) {
  const email = newEmail(),
    phone = await device(browser),
    laptop = await device(browser);
  await seed(phone, sessions);
  await signIn(phone, email, { isNew: true });
  await signIn(laptop, email);
  await expectSame(phone, laptop);
  return { email, phone, laptop };
}

test('edits on both devices, a delete and an edit made offline: both end up with the same log', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  expect((await readState(laptop)).sessions).toHaveLength(4);

  // On the phone: a workout, a changed setting and a deleted session.
  await logOneSet(phone);
  await remove(phone, 's-test-4');
  await tab(phone, 'plan');
  await phone.getByLabel('Protein (g)').fill('175');
  await phone.getByLabel('Protein (g)').blur();
  // Meanwhile on the laptop, without a network: an edit and today's weight.
  await laptop.context().setOffline(true);
  await editReps(laptop, 's-test-2', 12);
  await tab(laptop, 'progress');
  await laptop.locator('#bw').fill('81.5');
  await laptop.getByRole('button', { name: 'Save today' }).click();
  await tab(laptop, 'plan');
  await expect(line(laptop)).toContainText('Offline, will sync later.');
  await syncNow(phone);
  expect(await reps(laptop, 's-test-4')).toBe(8); // not yet

  await laptop.context().setOffline(false); // it syncs by itself now
  await expect.poll(() => reps(laptop, 's-test-4')).toBe(undefined);
  await expect(line(laptop)).toHaveText('Synced just now');
  await syncNow(phone);
  const same = await expectSame(phone, laptop);
  expect(same.sessions).toHaveLength(4); // 4 + 1 - 1
  expect(same.sessions.find(s => s.id === 's-test-2').entries[0].sets[0][1]).toBe(12);
  expect(same.body.map(b => b.weight)).toEqual([81.5]);
  expect(same.settings.protein).toBe(175);
  expectNoErrors(phone, laptop);
});

test('a new device: "Sign in" on the empty Today brings the log, and then goes away', async ({ browser }) => {
  const { email } = await pair(browser),
    other = await device(browser),
    line = other.locator('#havelog');
  await line.getByRole('button', { name: 'Sign in' }).click();
  await fillAccount(other, email);
  await expect(other.locator('.sub')).toContainText('Last session');
  await expect(line).toHaveCount(0);
  expect((await readState(other)).sessions).toHaveLength(4);
  expectNoErrors(other);

  // Also when the account has no sessions yet, so nothing else on the screen changes.
  const empty = newEmail(),
    [first, second] = [await device(browser), await device(browser)];
  await signIn(first, empty, { isNew: true });
  await second.locator('#havelog').getByRole('button', { name: 'Sign in' }).click();
  await fillAccount(second, empty);
  await expect(second.locator('#dlg')).toBeHidden();
  await expect(second.getByText('Already have an account?')).toBeHidden();
  await expect(second.locator('.sub')).toHaveText('No sessions yet');
});

test('changes reach the account by themselves, and the other device when it is opened', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  await logOneSet(phone);
  await expect.poll(async () => Object.keys(await stored(await uidOf(phone))).length, { timeout: 10_000 }).toBe(6); // 5 sessions and the profile
  await laptop.reload();
  await expect.poll(async () => (await readState(laptop)).sessions.length).toBe(5);
  await expectSame(phone, laptop);
  await expect(laptop.locator('.sub')).toContainText('today'); // Today was drawn again
  expectNoErrors(phone, laptop);
});

test('the next workout follows what was trained on the other device, but one that was started stays', async ({
  browser,
}) => {
  const { phone, laptop } = await pair(browser);
  await tab(laptop, 'today');
  const workout = laptop.getByLabel('Workout', { exact: true }),
    before = await workout.inputValue();
  await logOneSet(phone);
  await syncNow(phone);
  await syncNow(laptop);
  await tab(laptop, 'today');
  await expect(workout).not.toHaveValue(before);

  await laptop.locator('[data-inp="w"]').first().fill('33');
  const started = await workout.inputValue();
  await logOneSet(phone);
  await syncNow(phone);
  await syncNow(laptop);
  await tab(laptop, 'today');
  await expect(workout).toHaveValue(started);
  await expect(laptop.locator('[data-inp="w"]').first()).toHaveValue('33');
});

test('changed on both devices at about the same time: both versions are kept until one is picked', async ({
  browser,
}) => {
  const { phone, laptop } = await pair(browser);
  await editReps(phone, 's-test-1', 11);
  await editReps(laptop, 's-test-1', 12);
  await syncAll(phone, laptop);
  await expect(laptop.locator('#toast')).toContainText('pick the right version under History');
  const same = await expectSame(phone, laptop);
  expect(same.sessions).toHaveLength(4); // counted once
  await laptop.locator('#toast').getByRole('button', { name: 'OK' }).click();

  await tab(phone, 'history');
  await expect(phone.locator('.sess', { hasText: 'two versions' })).toHaveCount(1);
  await open(phone, 's-test-1');
  await expect(phone.locator('.version')).toHaveCount(2);
  await expect(phone.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await phone.locator('.version', { hasText: '30×12' }).getByRole('button', { name: 'Keep this' }).click();
  await expect(phone.locator('.version')).toHaveCount(0);
  await expect(phone.locator('.entry').first()).toContainText('30×12');
  // Undo brings the choice back.
  await phone.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect(phone.locator('.version')).toHaveCount(2);
  await phone.locator('.version', { hasText: '30×12' }).getByRole('button', { name: 'Keep this' }).click();
  await syncAll(phone, laptop);
  const settled = await expectSame(phone, laptop);
  expect(settled.sessions.find(s => s.id === 's-test-1').entries[0].sets[0][1]).toBe(12);
  expect(JSON.stringify(settled)).not.toContain('"versions":[');
  expectNoErrors(phone, laptop);
});

test("two weights for one day are shown on the Body card, and saving today's again doesn't hide that", async ({
  browser,
}) => {
  const { phone, laptop } = await pair(browser);
  for (const [p, w] of [
    [phone, '80'],
    [laptop, '81'],
  ]) {
    await tab(p, 'progress');
    await p.locator('#bw').fill(w);
    await p.getByRole('button', { name: 'Save today' }).click();
  }
  await syncAll(phone, laptop);
  await laptop.locator('#toast').getByRole('button', { name: 'OK' }).click();
  await tab(laptop, 'progress');
  const box = laptop.locator('#body .version');
  await expect(box).toHaveCount(2);
  await laptop.locator('#bwaist').fill('90');
  await laptop.getByRole('button', { name: 'Save today' }).click();
  await expect(box).toHaveCount(2);
  await box.filter({ hasText: '81 kg' }).getByRole('button', { name: 'Keep this' }).click();
  await expect(box).toHaveCount(0);
  await expect(laptop.locator('#bw')).toHaveValue('81');
  await syncAll(laptop, phone);
  await expectSame(phone, laptop);
});

test('changed on both, a while apart: the newer edit wins and the older is under Earlier versions', async ({
  browser,
}) => {
  const { phone, laptop } = await pair(browser);
  await editReps(phone, 's-test-1', 11);
  // Made ten minutes ago, as far as the log knows.
  await phone.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('gymlog.v1'));
    s.sessions.find(x => x.id === 's-test-1').updatedAt -= 10 * 60e3;
    localStorage.setItem('gymlog.v1', JSON.stringify(s));
  });
  await phone.reload();
  await expect.poll(async () => (await readState(phone)).sessions.length).toBe(4);
  await editReps(laptop, 's-test-1', 12);
  await syncAll(laptop, phone);
  await expectSame(phone, laptop);
  expect(await reps(phone, 's-test-1')).toBe(12);
  const copies = await Promise.all([phone, laptop].map(listSnapshots));
  expect(copies.flat().map(c => c.reason)).toContain('Changes replaced by newer ones');
});

test('deleted on one device and changed on the other: the change stays, and the app says so', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  await remove(phone, 's-test-1');
  await editReps(laptop, 's-test-1', 12);
  await syncNow(phone);
  await syncNow(laptop);
  await expect(laptop.locator('#toast')).toContainText('so it was kept');
  await syncNow(phone);
  expect(await reps(phone, 's-test-1')).toBe(12);
  await expectSame(phone, laptop);
});

test("first sign-in with a log on both sides: a copy first, then both, with the account's plan and a way to this phone's", async ({
  browser,
}) => {
  const email = newEmail(),
    phone = await device(browser),
    laptop = await device(browser);
  await seed(phone, sampleSessions(3));
  await tab(phone, 'plan');
  await phone.locator('[data-chg="plan"][data-f="sets"]').first().fill('5');
  await phone.locator('[data-chg="plan"][data-f="sets"]').first().blur();
  await signIn(phone, email, { isNew: true });

  await addSessions(laptop, ['own-1', 'own-2']);
  await laptop.evaluate(() => window.gymlog.render());
  await tab(laptop, 'plan');
  await laptop.locator('[data-chg="plan"][data-f="sets"]').first().fill('2');
  await laptop.locator('[data-chg="plan"][data-f="sets"]').first().blur();
  const before = await log(laptop);
  await signIn(laptop, email);
  expect((await readState(laptop)).sessions).toHaveLength(5);
  expect((await readState(laptop)).plan[0].items[0].sets).toBe(5);
  const copy = (await listSnapshots(laptop)).find(s => s.reason === 'Before the first sync');
  expect(copy.sessions).toBe(2);
  await syncNow(phone);
  await expectSame(phone, laptop);

  const card = laptop.locator('#parts');
  await expect(card).toContainText('Your devices had different plans or settings');
  await card.getByRole('button', { name: 'Use the other' }).click();
  await expect(card).toHaveCount(0);
  expect((await readState(laptop)).plan).toEqual(before.plan);
  await syncAll(laptop, phone);
  const same = await expectSame(phone, laptop);
  expect(same.plan).toEqual(before.plan);
  expectNoErrors(phone, laptop);
});

test('a phone that lost its data gets everything back, and nothing is deleted', async ({ browser }) => {
  const { email, phone, laptop } = await pair(browser);
  await tab(laptop, 'plan');
  await laptop.getByLabel('Protein (g)').fill('175');
  await laptop.getByLabel('Protein (g)').blur();
  await syncNow(laptop);
  await syncNow(phone);
  const before = await log(laptop);
  // The browser cleared the log but not the rest.
  await phone.evaluate(() => localStorage.removeItem('gymlog.v1'));
  await phone.reload();
  await expect.poll(async () => (await readState(phone)).sessions.length).toBe(4);
  // And everything.
  await laptop.evaluate(() => localStorage.clear());
  await laptop.reload();
  await expect(laptop.locator('.sub')).toHaveText('No sessions yet');
  await signIn(laptop, email);
  await syncNow(phone);
  expect(await expectSame(phone, laptop)).toEqual(before);
});

test('a log that can not be read comes back from the account after Start fresh', async ({ browser }) => {
  const { phone } = await pair(browser);
  await phone.evaluate(() => localStorage.setItem('gymlog.v1', '{"v":6,"sessions":['));
  const sent = [];
  phone.on('request', r => SERVERS.test(r.url()) && sent.push(r.url()));
  await phone.reload();
  await expect(phone.locator('#recovery')).toContainText('Your account has a copy too.');
  await phone.waitForTimeout(500);
  expect(sent).toEqual([]); // nothing is synced while this screen is up
  await phone.getByRole('button', { name: 'Start fresh' }).click();
  await phone.locator('#ask').getByRole('button', { name: 'Start fresh' }).click();
  await expect.poll(async () => (await readState(phone))?.sessions.length, { timeout: 10_000 }).toBe(4);
});

test('restoring a backup says how many sessions it deletes everywhere, and does', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  const backup = await phone.evaluate(() => localStorage.getItem('gymlog.v1'));
  await addSessions(phone, ['new-1', 'new-2']);
  await syncAll(phone, laptop);
  expect((await readState(laptop)).sessions).toHaveLength(6);
  await tab(phone, 'plan');
  await phone.setInputFiles('#file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  const ask = phone.locator('#ask');
  await expect(ask).toContainText("2 sessions that aren't in it will be deleted on all your devices.");
  await ask.getByRole('button', { name: 'Replace' }).click();
  await expect(ask).toBeHidden();
  await syncAll(phone, laptop);
  expect((await readState(laptop)).sessions).toHaveLength(4);
  await expectSame(phone, laptop);
});

test('Erase all data clears this phone and signs out; the account keeps its copy', async ({ browser }) => {
  const { email, phone, laptop } = await pair(browser);
  const before = await log(laptop);
  await tab(phone, 'plan');
  await phone.getByRole('button', { name: 'Erase all data' }).click();
  await expect(phone.locator('#ask')).toContainText(`It also signs you out of ${email}, which keeps its copy.`);
  await phone.locator('#ask').getByRole('button', { name: 'Erase' }).click();
  await expect(phone.getByRole('button', { name: 'Turn on automatic backup' })).toBeVisible();
  const { sessions, deleted } = await readState(phone);
  expect([sessions, deleted]).toEqual([[], { sessions: {}, body: {} }]); // gone from here, which isn't the same as deleted
  await syncNow(laptop);
  expect(await log(laptop)).toEqual(before);
  await signIn(phone, email);
  await expectSame(phone, laptop);
});

test('signed out, changes stay here; signing in again sends them, deletions too', async ({ browser }) => {
  const { email, phone, laptop } = await pair(browser);
  await tab(phone, 'plan');
  await expect(phone.locator('#backupline')).toBeHidden();
  await phone.getByRole('button', { name: 'Sign out' }).click();
  await phone.getByRole('button', { name: 'Keep on this device' }).click();
  await expect(phone.locator('#backupline')).toBeVisible();
  const sent = [];
  phone.on('request', r => SERVERS.test(r.url()) && sent.push(r.url()));
  await remove(phone, 's-test-1');
  await phone.reload();
  await tab(phone, 'plan');
  await expect(phone.locator('#syncbox')).toContainText(`You are signed out of ${email}`);
  await expect(phone.locator('#backupline')).toBeVisible(); // files count again
  await phone.waitForTimeout(3500); // past the moment a change would be sent
  expect(sent).toEqual([]);
  await syncNow(laptop);
  expect((await readState(laptop)).sessions).toHaveLength(4);
  await signIn(phone, email);
  await syncNow(laptop);
  expect((await readState(laptop)).sessions).toHaveLength(3);
  await expectSame(phone, laptop);
});

test('deleting the account removes everything in it, keeps the log here, and stops the other device', async ({
  browser,
}) => {
  const { email, phone, laptop } = await pair(browser);
  await tab(phone, 'progress');
  await phone.locator('#bw').fill('80');
  await phone.getByRole('button', { name: 'Save today' }).click();
  await syncNow(phone);
  const uid = await uidOf(phone),
    before = await log(phone);
  expect(Object.keys(await stored(uid))).toHaveLength(6);
  await tab(phone, 'plan');
  await phone.getByRole('button', { name: 'Delete my account and cloud data' }).click();
  const dlg = phone.locator('#dlg');
  await dlg.getByLabel('Password').fill('not it');
  await dlg.locator('button.primary').click();
  await expect(dlg.getByRole('alert')).toHaveText('The email or the password is wrong.');
  expect(await accountExists(email)).toBe(true);
  await dlg.getByLabel('Password').fill(PASSWORD);
  await dlg.locator('button.primary').click();
  await expect(dlg).toBeHidden();
  await expect(phone.locator('#toast')).toContainText('Your log is still on this phone.');
  expect(await stored(uid)).toEqual({});
  expect(await accountExists(email)).toBe(false);
  expect(await log(phone)).toEqual(before);
  expect(await phone.evaluate(() => localStorage.getItem('gymlog.sync'))).toBe(null);
  await expect(phone.getByRole('button', { name: 'Turn on automatic backup' })).toBeVisible();

  await addSessions(laptop, ['later']);
  await tab(laptop, 'plan');
  await laptop.getByRole('button', { name: 'Sync now' }).click();
  await expect(laptop.locator('#toast')).toContainText('Automatic backup has stopped.');
  expect((await readState(laptop)).sessions).toHaveLength(5);
  expect(await stored(uid)).toEqual({}); // nothing was put back
});

test('another account on a device that has a log asks first', async ({ browser }) => {
  const { email, phone } = await pair(browser),
    other = newEmail();
  await tab(phone, 'plan');
  await phone.getByRole('button', { name: 'Sign out' }).click();
  await phone.getByRole('button', { name: 'Keep on this device' }).click();
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await phone.locator('#dlg').getByRole('button', { name: 'New account' }).click();
  await fillAccount(phone, other);
  await expect(phone.locator('#ask')).toContainText(`was kept in another account, ${email}`);
  await phone.locator('#ask').getByRole('button', { name: 'Cancel' }).click();
  await expect(phone.locator('#toast')).toContainText('Not signed in.');
  await expect(phone.locator('#syncbox')).toContainText(`You are signed out of ${email}`);
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await fillAccount(phone, other);
  await phone.locator('#ask').getByRole('button', { name: 'Add it' }).click();
  await expect(line(phone)).toHaveText('Synced just now');
  expect(Object.keys(await stored(await uidOf(phone)))).toHaveLength(5);
});

test('the account form explains what is wrong, and can send a link for a new password', async ({ browser }) => {
  const email = newEmail(),
    phone = await device(browser);
  await signIn(phone, email, { isNew: true });
  const other = await device(browser),
    dlg = other.locator('#dlg'),
    problem = dlg.getByRole('alert');
  await tab(other, 'plan');
  await other.getByRole('button', { name: 'Turn on automatic backup' }).click();
  await fillAccount(other, 'nope');
  await expect(problem).toHaveText('Enter your email address, like you@example.com.');
  await fillAccount(other, email, 'short');
  await expect(problem).toHaveText('Use a password of at least 8 characters.');
  await fillAccount(other, email, 'another password');
  await expect(problem).toHaveText('There is already an account with this email. Sign in instead.');
  await dlg.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dlg.getByLabel('Email')).toHaveValue(email); // what was typed stays
  await fillAccount(other, email, 'another password');
  await expect(problem).toHaveText('The email or the password is wrong.');
  await dlg.getByRole('button', { name: 'Forgot your password?' }).click();
  await expect(problem).toContainText('an email with a link for a new password is on its way');
  await other.context().setOffline(true);
  await fillAccount(other, email);
  await expect(problem).toHaveText("Can't reach the server. Check your connection and try again.");
  await other.context().setOffline(false);
  await fillAccount(other, email);
  await expect(dlg).toBeHidden();
  await expect(line(other)).toHaveText('Synced just now');
});

test('what is being typed survives a sync, and the plan waits for it', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  await addSessions(phone, ['more']);
  await syncNow(phone);
  await tab(laptop, 'progress');
  await laptop.locator('#bw').fill('79.9');
  await laptop.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(async () => (await readState(laptop)).sessions.length).toBe(5);
  await expect(laptop.locator('#bw')).toBeFocused();
  await expect(laptop.locator('.sub')).toHaveText('4 training days logged'); // not drawn again yet
  await laptop.locator('#bw').blur();
  await expect(laptop.locator('.sub')).toHaveText('5 training days logged');
  await expect(laptop.locator('#bw')).toHaveValue('79.9');

  // On Plan, rows are known by their place, so nothing changes under an open field.
  await tab(phone, 'plan');
  await phone.locator('[data-p="0"] [data-act="rmworkout"]').click();
  await syncNow(phone);
  await tab(laptop, 'plan');
  const field = laptop.locator('[data-p="0"] [data-chg="plan"]').first();
  await field.focus();
  await laptop.evaluate(() => window.dispatchEvent(new Event('online')));
  await laptop.waitForTimeout(1200);
  expect((await readState(laptop)).plan).toHaveLength(4);
  await field.blur();
  await expect(laptop.locator('[data-p]')).toHaveCount(3);
  await expectSame(phone, laptop);
});

test('two tabs of one browser stay together, and an old tab never undoes what another one did', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  const second = await phone.context().newPage();
  await second.goto('/');
  await remove(phone, 's-test-1');
  await tab(second, 'history');
  await expect(second.locator('.sess')).toHaveCount(3); // the other tab follows
  await logOneSet(second);
  await expect.poll(async () => (await readState(phone)).sessions.length).toBe(4);
  await syncNow(second);
  await syncNow(laptop);
  const same = await expectSame(phone, second, laptop);
  expect(same.sessions.map(s => s.id)).not.toContain('s-test-1');
  expect(same.sessions).toHaveLength(4);
});

const body = async page => (await readState(page)).body.map(b => [b.weight, b.waist]);
const online = page => page.evaluate(() => window.dispatchEvent(new Event('online')));

test("one device's weight and the other's waist for the same day: both stay, also when saving from an older screen", async ({
  browser,
}) => {
  const { phone, laptop } = await pair(browser);
  await tab(laptop, 'progress');
  await laptop.locator('#bwaist').fill('90');
  await laptop.getByRole('button', { name: 'Save today' }).click();
  await syncNow(laptop);
  await tab(phone, 'progress');
  await phone.locator('#bw').fill('80');
  await phone.getByRole('button', { name: 'Save today' }).click();
  await online(phone);
  await expect.poll(() => body(phone)).toEqual([[80, 90]]);
  await expect(phone.locator('#bwaist')).toHaveValue('90'); // drawn again
  await expect
    .poll(async () => (await stored(await uidOf(phone)))[`body/${daysAgo(0)}`].json.stringValue)
    .toContain('"weight":80');

  // The laptop gets the weight while a waist is being typed, and saves before the screen is drawn again.
  await tab(laptop, 'progress');
  await laptop.locator('#bwaist').fill('91');
  await online(laptop);
  await expect.poll(() => body(laptop)).toEqual([[80, 90]]);
  await laptop.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('[data-act="savebody"]')).click());
  expect(await body(laptop)).toEqual([[80, 91]]);
});

test("restoring an old file on the recovery screen doesn't beat newer edits in the account", async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  const old = JSON.parse(await phone.evaluate(() => localStorage.getItem('gymlog.v1')));
  for (const r of old.sessions) r.updatedAt -= 24 * 3600e3; // yesterday's file
  await editReps(laptop, 's-test-1', 12);
  await syncAll(laptop, phone);
  expect(await reps(phone, 's-test-1')).toBe(12);
  await phone.evaluate(() => localStorage.setItem('gymlog.v1', '{"v":6,"sessions":['));
  await phone.reload();
  const file = { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) };
  await phone.setInputFiles('#file', file);
  await expect(phone.getByRole('heading', { name: 'Today' })).toBeVisible();
  await syncAll(phone, laptop);
  expect(await reps(phone, 's-test-1')).toBe(12);
  const same = await expectSame(phone, laptop);
  expect(JSON.stringify(same)).not.toContain('"versions":['); // and isn't taken for a change either
});

test('a plan in the account survives a phone that lost its log, also before the first session', async ({ browser }) => {
  const { phone, laptop } = await pair(browser, []);
  await tab(phone, 'plan');
  for (const n of [3, 2]) await phone.locator(`[data-p="${n}"] [data-act="rmworkout"]`).click();
  await syncAll(phone, laptop);
  await phone.evaluate(() => localStorage.removeItem('gymlog.v1'));
  await phone.reload();
  await tab(phone, 'plan');
  await expect(phone.locator('[data-p]')).toHaveCount(2);
  await syncAll(phone, laptop);
  expect((await expectSame(phone, laptop)).plan).toHaveLength(2);
});

test('a session changed on another device while it is being edited here: that version is kept as a copy', async ({
  browser,
}) => {
  const { phone, laptop } = await pair(browser);
  await open(phone, 's-test-1');
  await phone.getByRole('button', { name: 'Edit', exact: true }).click();
  await editReps(laptop, 's-test-1', 12);
  await syncNow(laptop);
  await online(phone);
  await expect.poll(() => reps(phone, 's-test-1')).toBe(12);
  await expect(phone.getByRole('heading', { name: 'Edit session' })).toBeVisible();
  await phone.locator('[data-inp="r"]').first().fill('15');
  await phone.getByRole('button', { name: /^(Save|Finish)/ }).click();
  await syncNow(phone);
  expect(await reps(phone, 's-test-1')).toBe(15);
  const copies = await listSnapshots(phone),
    kept = copies.find(c => c.reason === 'Changed on another device during an edit');
  expect(
    JSON.parse((await getSnapshot(phone, kept.id)).data).sessions.find(s => s.id === 's-test-1').entries[0].sets[0][1],
  ).toBe(12);
});

test("picking the other plan makes today's workout again", async ({ browser }) => {
  const { phone, laptop } = await pair(browser, []);
  const sets = async (p, n) => {
    await tab(p, 'plan');
    const field = p.locator('[data-chg="plan"][data-f="sets"]').first();
    await field.fill(String(n));
    await field.blur();
  };
  await sets(phone, 5);
  await sets(laptop, 2);
  await syncAll(phone, laptop);
  await tab(laptop, 'today');
  await expect(laptop.locator('.ex').first().locator('.set')).toHaveCount(5);
  await tab(laptop, 'plan');
  await expect(laptop.locator('#parts')).toContainText('5 × ');
  await expect(laptop.locator('#parts')).toContainText('2 × ');
  await laptop.getByRole('button', { name: 'Use the other' }).click();
  await tab(laptop, 'today');
  await expect(laptop.locator('.ex').first().locator('.set')).toHaveCount(2);
});

test('another account that has a log of its own: both end up in it', async ({ browser }) => {
  const { phone } = await pair(browser),
    friend = await device(browser),
    theirs = newEmail();
  await addSessions(friend, ['friend-1']);
  await signIn(friend, theirs, { isNew: true });
  await phone.getByRole('button', { name: 'Sign out' }).click();
  await phone.getByRole('button', { name: 'Keep on this device' }).click();
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await fillAccount(phone, theirs);
  await phone.locator('#ask').getByRole('button', { name: 'Add it' }).click();
  await expect(line(phone)).toHaveText('Synced just now');
  await syncNow(friend);
  expect((await expectSame(phone, friend)).sessions).toHaveLength(5);
});

test('erasing while a sync is under way: what it brings is not put back', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  await addSessions(laptop, ['new']);
  await syncNow(laptop);
  let release, arrived;
  const asked = new Promise(r => (arrived = r)),
    go = new Promise(r => (release = r));
  await phone.route('**/users/*:runQuery', async route => {
    arrived();
    await go;
    await route.continue();
  });
  await tab(phone, 'plan');
  await phone.getByRole('button', { name: 'Sync now' }).click();
  await asked;
  await phone.getByRole('button', { name: 'Erase all data' }).click();
  await phone.locator('#ask').getByRole('button', { name: 'Erase' }).click();
  await expect(phone.getByRole('button', { name: 'Turn on automatic backup' })).toBeVisible();
  release();
  await phone.waitForTimeout(1000);
  expect((await readState(phone)).sessions).toEqual([]);
  expect(await phone.evaluate(() => localStorage.getItem('gymlog.sync'))).toBe(null);
});

test('what came from another device keeps its edit time when something else is saved', async ({ browser }) => {
  const { phone, laptop } = await pair(browser);
  await editReps(phone, 's-test-1', 11);
  await syncNow(phone);
  await syncNow(laptop);
  await logOneSet(laptop); // saves
  const times = async p =>
    Object.fromEntries((await readState(p)).sessions.filter(x => /^s-test/.test(x.id)).map(x => [x.id, x.updatedAt]));
  expect(await times(laptop)).toEqual(await times(phone));
});

test('a session deleted here stays deleted when a backup without it is restored before the account knows', async ({
  browser,
}) => {
  const { phone, laptop } = await pair(browser);
  const backup = await phone.evaluate(() => localStorage.getItem('gymlog.v1'));
  await addSessions(phone, ['later']);
  await syncAll(phone, laptop);
  await phone.context().setOffline(true);
  await remove(phone, 'later');
  await tab(phone, 'plan');
  await phone.setInputFiles('#file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await phone.locator('#ask').getByRole('button', { name: 'Replace' }).click();
  await expect(phone.locator('#toast')).toContainText('Restored 4 sessions.');
  await phone.context().setOffline(false);
  await syncAll(phone, laptop);
  expect((await expectSame(phone, laptop)).sessions.map(x => x.id)).not.toContain('later');
});
