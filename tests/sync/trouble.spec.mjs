// Automatic backup when something goes wrong: lost answers, old tokens, limits, full storage, other versions. The log is never harmed, and the card says what is up.
import { test, expect } from '@playwright/test';
import { readState, seed, tab, sampleSessions, startWith, readRaw } from '../helpers.mjs';
import {
  device,
  newEmail,
  signIn,
  syncNow,
  expectSame,
  line,
  log,
  stored,
  uidOf,
  documents,
  docName,
} from './helpers.mjs';

const COMMIT = '**/documents:commit',
  QUERY = '**/users/*:runQuery',
  TOKEN = '**/v1/token?key=*';
const add = (page, id) =>
  page.evaluate(
    x =>
      window.gymlog.importData({
        format: 'gymlog-history',
        sessions: [{ id: x, date: '2026-06-01', name: 'Upper body 1', entries: [] }],
      }),
    id,
  );
const tryNow = async page => {
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Sync now' }).click();
};
const ids = async page => (await readState(page)).sessions.map(s => s.id).sort();
async function signedIn(browser, sessions = sampleSessions(2)) {
  const page = await device(browser),
    email = newEmail();
  await seed(page, sessions);
  await signIn(page, email, { isNew: true });
  return { page, email };
}

test('an upload whose answer is lost is not sent twice or taken for a conflict', async ({ browser }) => {
  const { page, email } = await signedIn(browser);
  await add(page, 'x');
  await page.route(COMMIT, async route => {
    await route.fetch(); // it arrives
    await route.abort();
  });
  await tryNow(page);
  await expect(line(page)).toContainText('will sync later');
  await page.unroute(COMMIT);
  let commits = 0;
  page.on('request', r => (commits += r.url().endsWith(':commit') ? 1 : 0));
  await syncNow(page);
  expect(commits).toBe(0);
  const other = await device(browser);
  await signIn(other, email);
  const same = await expectSame(page, other);
  expect(same.sessions).toHaveLength(3);
  expect(JSON.stringify(same)).not.toContain('"versions":[');
});

test('another device gets in between the download and the upload: nothing is overwritten', async ({ browser }) => {
  const { page, email } = await signedIn(browser),
    other = await device(browser);
  await signIn(other, email);
  await add(page, 'mine');
  await add(other, 'theirs');
  const change = (p, protein, bar) =>
    p.evaluate(
      ([a, b]) => {
        const s = window.gymlog.state();
        if (a) s.settings.protein = a;
        if (b) s.settings.bar = b;
      },
      [protein, bar],
    );
  await change(page, 160, 0);
  await change(other, 0, 15);
  for (const p of [page, other]) await add(p, 'both');
  let first = true;
  await page.route(COMMIT, async route => {
    if (first) {
      first = false;
      await syncNow(other);
    }
    await route.continue();
  });
  await syncNow(page);
  await syncNow(other);
  const same = await expectSame(page, other);
  expect(same.sessions.map(s => s.id)).toEqual(['both', 'mine', 's-test-1', 's-test-2', 'theirs']);
  expect([same.settings.protein, same.settings.bar]).toEqual([160, 15]);
});

test('the same new session on two devices at once is stored once', async ({ browser }) => {
  const { page, email } = await signedIn(browser),
    other = await device(browser);
  await signIn(other, email);
  for (const p of [page, other]) await add(p, 'both');
  await page.route(
    COMMIT,
    async route => {
      await syncNow(other);
      await route.continue();
    },
    { times: 1 },
  );
  await syncNow(page);
  const same = await expectSame(page, other);
  expect(same.sessions.filter(s => s.id === 'both')).toEqual([
    expect.not.objectContaining({ versions: expect.anything() }),
  ]);
  // A change can be stored a moment after its own time, so the next download starts a little before the last one ended.
  const since = await page.evaluate(() => JSON.parse(localStorage.getItem('gymlog.sync')).since);
  expect(Date.now() - Date.parse(since)).toBeGreaterThan(115_000);
});

test('a token that ran out is renewed; one that is refused signs this device out and keeps the log', async ({
  browser,
}) => {
  const { page } = await signedIn(browser);
  let renewed = 0;
  page.on('request', r => (renewed += r.url().includes('/v1/token') ? 1 : 0));
  const session = patch =>
    page.evaluate(p => {
      const s = JSON.parse(localStorage.getItem('gymlog.sync'));
      Object.assign(s.session, p);
      localStorage.setItem('gymlog.sync', JSON.stringify(s));
    }, patch);
  await session({ expires: 0 });
  await add(page, 'a');
  await syncNow(page);
  expect(renewed).toBe(1);

  // Refused before its time: a new one is fetched, once.
  let refusals = 0;
  await page.route(QUERY, route =>
    refusals++ < 3
      ? route.fulfill({ status: 401, json: [{ error: { status: 'UNAUTHENTICATED' } }] })
      : route.continue(),
  );
  await syncNow(page);
  expect(renewed).toBe(2);

  await page.route(TOKEN, route => route.fulfill({ status: 400, json: { error: { message: 'TOKEN_EXPIRED' } } }));
  await session({ expires: 0 });
  await add(page, 'b');
  const before = await log(page);
  await tryNow(page);
  await expect(page.locator('#toast')).toContainText('Automatic backup has stopped. Sign in again under Plan, Backup.');
  await expect(page.locator('#syncbox')).toContainText('You are signed out of');
  expect(await log(page)).toEqual(before);
});

test('limits and server problems are said in plain words, and the log stays as it is', async ({ browser }) => {
  const { page } = await signedIn(browser);
  await add(page, 'x');
  const before = await log(page);
  const answers = [
    [{ status: 429, json: [{ error: { status: 'RESOURCE_EXHAUSTED' } }] }, "Today's free limit is used up."],
    [{ status: 503, json: [{ error: { status: 'UNAVAILABLE' } }] }, 'The server has a problem.'],
    [{ status: 403, json: [{ error: { status: 'PERMISSION_DENIED' } }] }, "Your account didn't accept the changes."],
    [{ status: 400, json: [{ error: { status: 'INVALID_ARGUMENT' } }] }, 'Something went wrong. Your log is safe'],
    [
      { status: 200, contentType: 'text/html', body: '<h1>Hotel Wi-Fi</h1>' },
      "Can't reach the server, will sync later.",
    ],
  ];
  for (const [answer, text] of answers) {
    await page.route(QUERY, route => route.fulfill(answer));
    await tryNow(page);
    await expect(line(page)).toContainText(text);
    await expect(line(page)).toContainText('Last synced just now.');
    await page.unroute(QUERY);
  }
  expect(await log(page)).toEqual(before);
  await syncNow(page);
  expect(Object.keys(await stored(await uidOf(page)))).toHaveLength(4);
});

test('after a failure it tries again by itself', async ({ browser }) => {
  const { page } = await signedIn(browser);
  await page.clock.install();
  await add(page, 'x');
  await page.route(QUERY, route => route.abort());
  await tryNow(page);
  await expect(line(page)).toContainText('will sync later');
  await page.unroute(QUERY);
  await page.clock.runFor(31_000);
  await expect(line(page)).toHaveText('Synced just now');
  expect(Object.keys(await stored(await uidOf(page)))).toContain('sessions/x');
});

test('back online it syncs at once', async ({ browser }) => {
  const { page } = await signedIn(browser);
  await page.clock.install();
  await page.context().setOffline(true);
  await add(page, 'x');
  await page.clock.runFor(4000);
  await tab(page, 'plan');
  await expect(line(page)).toContainText('Offline, will sync later.');
  await page.context().setOffline(false); // and no timer runs out
  await expect(line(page)).toHaveText('Synced just now');
  expect(Object.keys(await stored(await uidOf(page)))).toContain('sessions/x');
});

test('when this device is full, nothing is lost and the rest comes once there is room', async ({ browser }) => {
  const { page, email } = await signedIn(browser),
    other = await device(browser);
  await signIn(other, email);
  await add(other, 'x');
  await syncNow(other);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'gymlog.v1') throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, k, v);
    };
    window.__room = () => (Storage.prototype.setItem = set);
  });
  const before = await readRaw(page);
  await tryNow(page);
  await expect(line(page)).toContainText('Could not save: storage is full or blocked.');
  expect(await readRaw(page)).toBe(before);
  await page.evaluate(() => window.__room());
  await syncNow(page);
  expect(await ids(page)).toEqual(['s-test-1', 's-test-2', 'x']);
  await expectSame(page, other);
});

test('data from a newer version of the app stops the sync and offers Reload', async ({ browser }) => {
  const { page } = await signedIn(browser);
  const before = await log(page);
  await documents(
    ':commit',
    {
      writes: [
        {
          update: {
            name: docName(`users/${await uidOf(page)}/sessions/new`),
            fields: {
              json: { stringValue: '{"shape":"unknown"}' },
              deleted: { booleanValue: false },
              v: { integerValue: '99' },
            },
          },
          updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    },
    'owner',
  );
  await tryNow(page);
  await expect(line(page)).toContainText('Another device has a newer version of Gymlog.');
  await expect(page.locator('#syncbox').getByRole('button', { name: 'Reload' })).toBeVisible();
  expect(await log(page)).toEqual(before);
});

test('years of sessions go up and come down whole', async ({ browser }) => {
  const many = Array.from({ length: 450 }, (_, i) => ({ ...sampleSessions(1)[0], id: `old/${i}.`, name: `Day ${i}` }));
  const { page, email } = await signedIn(browser, many),
    other = await device(browser);
  await signIn(other, email);
  expect((await expectSame(page, other)).sessions).toHaveLength(450); // ids with a slash and a dot too
});

test('data saved by version 5 is upgraded, backed up and reaches the other device', async ({ browser }) => {
  const page = await device(browser),
    other = await device(browser),
    email = newEmail();
  const { versions, deleted, edited, ...state } = JSON.parse(await seed(page, sampleSessions(3)));
  for (const s of state.sessions) delete s.updatedAt;
  const old = { ...state, v: 5, body: [{ date: '2026-11-02', weight: 80, waist: null, protein: true }] };
  await startWith(page, JSON.stringify(old));
  await signIn(page, email, { isNew: true });
  await signIn(other, email);
  const same = await expectSame(page, other);
  expect({ ...same, versions: undefined }).toEqual({
    v: 6,
    settings: old.settings,
    exercises: old.exercises,
    plan: old.plan,
    sessions: [...old.sessions].sort((a, b) => (a.id < b.id ? -1 : 1)),
    body: old.body,
    versions: undefined,
  });
  void [versions, deleted, edited];
});
