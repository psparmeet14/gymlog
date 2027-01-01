// Export and import, the backup status line and the weekly reminder.
import { test, expect } from '@playwright/test';
import { seed, readRaw, content, acceptDialogs, tab, chooseFile, exportText, eraseAll, logOneSet, sampleSessions } from './helpers.mjs';

test('export, erase, import gives identical data', async ({ page }) => {
  await acceptDialogs(page);
  const before = await seed(page);
  await tab(page, 'plan');
  const file = await exportText(page);
  expect(file.name).toMatch(/^gymlog-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const obj = JSON.parse(file.text);
  expect(obj.app).toBe('gymlog');
  expect(Date.parse(obj.exportedAt)).not.toBeNaN();
  await eraseAll(page);
  await expect.poll(async () => JSON.parse(await readRaw(page)).sessions.length).toBe(0);
  await chooseFile(page, file.name, file.text);
  await expect.poll(async () => content(await readRaw(page))).toEqual(content(before));
});

test('the backup card shows when the last backup was and what is new since', async ({ page }) => {
  await seed(page, sampleSessions(3));
  await tab(page, 'plan');
  await expect(page.locator('#backupline')).toHaveText('No backup yet · 3 sessions not backed up');
  await exportText(page);
  await expect(page.locator('#backupline')).toHaveText('Last backup today · nothing new since');
  await logOneSet(page);
  await tab(page, 'plan');
  await expect(page.locator('#backupline')).toHaveText('Last backup today · 1 session since');
});

test('a week after the last backup, finishing a workout offers a backup once a day', async ({ page }) => {
  await acceptDialogs(page);
  const start = new Date('2026-11-01T09:00:00');
  await page.clock.install({ time: start });
  await seed(page, sampleSessions(4, start));
  await tab(page, 'plan');
  await exportText(page);

  await logOneSet(page);                                         // same day as the backup: no reminder
  await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCount(0);

  await page.clock.setSystemTime(new Date('2026-11-09T09:00:00'));
  await page.reload();
  await logOneSet(page);
  await expect(page.getByRole('button', { name: 'Back up now' })).toBeVisible();
  await expect(page.locator('.flash')).toContainText('Last backup 1 Nov · 2 sessions since');      // one logged on 1 Nov after the backup, one today

  await page.reload();                                           // once a day: a second workout today doesn't ask again
  await logOneSet(page);
  await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCount(0);

  await page.clock.setSystemTime(new Date('2026-11-10T09:00:00'));
  await page.reload();
  await logOneSet(page);
  await exportText(page, 'Back up now');                         // after an export the reminder is gone
  await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCount(0);
  await expect(page.locator('.flash')).toBeVisible();
});

test('files that are not Gymlog backups are refused and nothing changes', async ({ page }) => {
  const seen = await acceptDialogs(page);
  const before = await seed(page);
  await tab(page, 'plan');
  const cases = [
    ['photo.json', 'not json at all', "This file isn't a Gymlog backup, so nothing was changed."],
    ['other.json', { hello: 'world' }, "This file isn't a Gymlog backup, so nothing was changed."],
    ['other-app.json', { app: 'something-else', v: 1, sessions: [] }, "This file isn't a Gymlog backup, so nothing was changed."],
    ['future.json', { app: 'gymlog', v: 9, sessions: [] }, 'This backup was made by a newer version of Gymlog. Reload the app to update it, then try again.'],
  ];
  for (const [name, content, message] of cases) {
    await chooseFile(page, name, content);
    await expect.poll(() => seen.at(-1)).toBe(message);
    seen.length = 0;
  }
  expect(await readRaw(page)).toBe(before);
});

test('a backup with some unreadable records restores the rest and says what was left out', async ({ page }) => {
  const seen = await acceptDialogs(page);
  await seed(page);
  await tab(page, 'plan');
  await chooseFile(page, 'mixed.json', {
    v: 1,
    sessions: [
      { id: 'a', date: '2026-10-01', name: 'Upper body 1', entries: [{ ex: 'Barbell bench press', sets: [[40, 6], ['x', 6]] }] },
      { id: 'b', date: 'yesterday', name: 'Upper body 2', entries: [] },
    ],
  });
  await expect.poll(() => seen.at(-1)).toBe("Restored 1 session. 1 session and 1 set couldn't be read and were left out.");
  const s = JSON.parse(await readRaw(page));
  expect(content(s).sessions).toEqual([{ id: 'a', date: '2026-10-01', name: 'Upper body 1', entries: [{ ex: 'Barbell bench press', sets: [[40, 6]] }] }]);
});
