// Earlier versions: a copy is kept before every restore, erase, import and update, and once a day; each brings back exactly what was there.
import { test, expect } from '@playwright/test';
import { seed, readRaw, content, startWith, acceptDialogs, tab, chooseFile, listSnapshots, getSnapshot, restoreSnapshot, eraseAll, sampleSessions, KEY } from './helpers.mjs';

test('restoring a backup keeps a copy that brings back the previous data exactly', async ({ page }) => {
  await acceptDialogs(page);
  const before = await seed(page);
  await tab(page, 'plan');
  await chooseFile(page, 'other.json', { v: 1, sessions: [] });
  await expect.poll(() => readRaw(page)).not.toBe(before);
  await restoreSnapshot(page, 'Before restoring a backup');
  await expect.poll(async () => content(await readRaw(page))).toEqual(content(before));
});

test('erasing keeps a copy that brings back the previous data exactly', async ({ page }) => {
  await acceptDialogs(page);
  const before = await seed(page);
  await eraseAll(page);
  await expect.poll(async () => JSON.parse(await readRaw(page)).sessions.length).toBe(0);
  await restoreSnapshot(page, 'Before erasing');
  await expect.poll(async () => content(await readRaw(page))).toEqual(content(before));
  await expect(page.locator('#toast')).toContainText('Restored the copy');
});

test('importing history keeps a copy first, and importing the same file twice adds nothing', async ({ page }) => {
  await acceptDialogs(page);
  const before = await seed(page, sampleSessions(3));
  await tab(page, 'plan');
  const file = { format: 'gymlog-history', sessions: sampleSessions(5) };
  await chooseFile(page, 'history.json', file);
  await expect.poll(async () => JSON.parse(await readRaw(page)).sessions.length).toBe(5);
  await chooseFile(page, 'history.json', file);
  await page.waitForTimeout(300);
  expect(JSON.parse(await readRaw(page)).sessions).toHaveLength(5);
  const snaps = await listSnapshots(page);
  const first = snaps.filter(s => s.reason === 'Before importing').at(-2);
  expect((await getSnapshot(page, first.id)).data).toBe(before);
});

test('data saved by version 1 is upgraded on opening, with a copy of the old data kept first', async ({ page }) => {
  const { versions, ...st } = content(await seed(page));
  // The same log as version 1 saved it: no edit times, helper muscles, Romanian deadlift or newer settings.
  for (const e of Object.values(st.exercises)) delete e.also;
  delete st.exercises['Romanian deadlift'];
  for (const k of ['addWeight', 'sound', 'awake', 'goal', 'sex', 'age', 'height', 'daily']) delete st.settings[k];
  const old = JSON.stringify({ ...st, v: 1 });
  await startWith(page, old);
  await expect.poll(async () => JSON.parse(await readRaw(page)).v).toBe(6);
  const now = JSON.parse(await readRaw(page));
  expect(now.exercises['Barbell bench press'].also).toEqual(['Triceps']);
  expect(now.exercises['Romanian deadlift']).toBeTruthy();
  expect(now.settings).toEqual({ ...st.settings, addWeight: 'all', sound: true, awake: true, goal: null, sex: null, age: null, height: null, daily: 'sit' });
  expect([now.versions, now.deleted, now.edited]).toEqual([versions, { sessions: {}, body: {} }, { plan: 0, exercises: 0, settings: 0, versions: 0 }]);
  expect(now.sessions.every(x => x.updatedAt === 0)).toBe(true); // not known, so never taken for newer
  expect({ ...content(now), v: 1, versions: undefined, exercises: st.exercises, settings: st.settings }).toEqual({ ...st, v: 1 }); // nothing else changed
  const snap = (await listSnapshots(page)).find(s => s.reason === 'Before update');
  expect((await getSnapshot(page, snap.id)).data).toBe(old);
});

test('the first change of a day keeps a daily copy; later changes that day and a new day\'s draft do not', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-01T08:00:00') });
  const day1 = await seed(page, sampleSessions(4, new Date('2026-11-01T08:00:00')));
  await page.clock.setSystemTime(new Date('2026-11-02T08:00:00'));
  await page.reload();                                   // a new day's draft is made and saved: not a data change
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  expect((await listSnapshots(page)).filter(s => s.kind === 'auto')).toHaveLength(0);
  await tab(page, 'progress');
  await page.fill('#bw', '81');
  await page.getByRole('button', { name: 'Save today' }).click();
  await expect.poll(async () => (await listSnapshots(page)).filter(s => s.kind === 'auto').length).toBe(1);
  await page.fill('#bw', '82');
  await page.getByRole('button', { name: 'Save today' }).click();
  await page.waitForTimeout(300);
  const autos = (await listSnapshots(page)).filter(s => s.kind === 'auto');
  expect(autos).toHaveLength(1);
  const data = JSON.parse((await getSnapshot(page, autos[0].id)).data);
  expect({ ...data, draft: null }).toEqual({ ...JSON.parse(day1), draft: null });
  expect(autos[0].reason).toBe('Daily copy');
});

test('only the newest 10 daily copies and 5 other copies are kept', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    for (let i = 0; i < 12; i++) await Snapshots.add({ kind: 'auto', reason: 'Daily copy', data: '{}', sessions: 0, at: 1000 + i });
    for (let i = 0; i < 7; i++) await Snapshots.add({ kind: 'event', reason: 'Before erasing', data: '{}', sessions: 0, at: 2000 + i });
  });
  const all = await listSnapshots(page);
  const autos = all.filter(s => s.kind === 'auto'), events = all.filter(s => s.kind === 'event');
  expect(autos).toHaveLength(10);
  expect(events).toHaveLength(5);
  expect(Math.min(...autos.map(s => s.at))).toBe(1002);
  expect(Math.min(...events.map(s => s.at))).toBe(2002);
});

test('without IndexedDB the app still works and says earlier versions are not kept', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true }));
  const seen = await acceptDialogs(page);
  await seed(page);
  await tab(page, 'plan');
  await page.locator('details.snaps summary').click();
  await expect(page.locator('#snaplist')).toContainText("can't be kept in this browser");
  await eraseAll(page);
  await expect.poll(async () => JSON.parse(await readRaw(page)).sessions.length).toBe(0);
  expect(seen[0]).toContain("It can't be undone, because this browser can't keep earlier versions.");
});

test('a damaged saved state can be replaced from an earlier version on the recovery screen', async ({ page }) => {
  await acceptDialogs(page);
  const good = await seed(page);
  await page.evaluate(() => window.gymlog.importData({ v: 1, sessions: [] }));   // leaves "Before restoring a backup" = good
  await startWith(page, '{"v":1,"sessions":[');
  const row = page.locator('#recovery .snap', { hasText: 'Before restoring a backup' }).first();
  await row.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect.poll(async () => content(await readRaw(page))).toEqual(content(good));
  void KEY;
});
