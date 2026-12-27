// Problem 5: a crafted backup must not be able to run script.
import { test, expect } from '@playwright/test';
import { seed, readRaw, acceptDialogs, tab, chooseFile } from './helpers.mjs';

const XSS = '"><img src=x onerror="window.__xss=1">';

test('values from a crafted backup are checked and escaped, and no script runs', async ({ page }) => {
  await acceptDialogs(page);
  await seed(page);
  await tab(page, 'plan');
  const today = await page.evaluate(() => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  await chooseFile(page, 'evil.json', {
    v: 1,
    settings: { bar: XSS, target: 4, protein: XSS, key: ['Barbell bench press'], goal: XSS, sex: XSS, age: XSS, height: XSS, daily: XSS },
    plan: [{ name: `Upper ${XSS}`, items: [{ ex: 'Barbell bench press', sets: XSS, min: 6, max: 10 }, { ex: `Bench ${XSS}`, sets: 3, min: 6, max: 10 }] }],
    sessions: [
      { id: XSS, date: '2026-10-01', name: `Upper ${XSS}`, entries: [{ ex: `Bench ${XSS}`, sets: [[40, 6]], raw: XSS }] },
      { id: 'x2', date: `2026-10-02${XSS}`, name: 'x', entries: [] },
    ],
    body: [{ date: today, weight: XSS, waist: 80, protein: true }],
    draft: { made: today, date: `${today}${XSS}`, name: 'x', items: [] },
  });
  await expect.poll(async () => JSON.parse(await readRaw(page)).sessions.length).toBe(1);
  for (const name of ['today', 'progress', 'history', 'plan', 'learn']) {
    await tab(page, name);
    if (name === 'history') await page.locator('.sess').first().click();
    await expect(page.locator('#view h1')).toBeVisible();
  }
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  const s = JSON.parse(await readRaw(page));
  expect(s.settings.bar).toBe(20);
  expect(s.settings.protein).toBe(130);
  expect(s.body[0].weight).toBe(null);
  expect(s.plan[0].items.map(i => i.ex)).toEqual([`Bench ${XSS}`]);
  expect(await page.locator('img').count()).toBe(0);
});
