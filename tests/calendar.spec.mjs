// Training days: the calendar file, saved from the page or opened from the site on an iPhone.
import { test, expect, devices } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { seed, tab } from './helpers.mjs';

const text = async download => readFile(await download.path(), 'utf8');
const day = (page, name) => page.locator('#training').getByRole('button', { name, exact: true });
/** The days that are on. */
const on = page => page.locator('#training [aria-pressed="true"]').allTextContents();

test.describe('on a computer or Android', () => {
  test.use({ timezoneId: 'America/Toronto' });
  test('pick days and a time, and save a weekly event with an alert', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-26T12:00:00-05:00') });
    await seed(page);
    await tab(page, 'plan');
    expect(await on(page)).toEqual(['Mon', 'Tue', 'Thu', 'Fri']); // 4 sessions a week in Settings
    await day(page, 'Tue').click();
    await expect(day(page, 'Tue')).toBeFocused();
    await day(page, 'Sun').click();
    expect(await on(page)).toEqual(['Mon', 'Thu', 'Fri', 'Sun']);
    await page.locator('#training').getByLabel('Time').selectOption('06:30');
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save calendar file' }).click(),
    ]);
    expect(file.suggestedFilename()).toBe('gymlog-training-days.ics');
    const ics = await text(file);
    expect(ics).toContain('DTSTART;TZID=America/Toronto:20261227T063000\r\n'); // Sunday, the first of the days
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,TH,FR,SU\r\n');
    expect(ics).toContain('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\r\n');
    expect(ics).toContain('TRIGGER:-PT30M\r\n');
  });
  test('with no day picked there is nothing to save', async ({ page }) => {
    await seed(page);
    await tab(page, 'plan');
    for (const name of await on(page)) await day(page, name).click();
    await expect(page.getByRole('button', { name: 'Save calendar file' })).toBeDisabled();
    await expect(page.locator('#training')).toContainText('Pick at least one day.');
  });
});

test.describe('on an iPhone', () => {
  // The service worker runs here: it must leave these files to the site.
  test.use({ userAgent: devices['iPhone 15'].userAgent, serviceWorkers: 'allow' });
  test('Add to Calendar opens a real file on the site for the chosen days', async ({ page, context }) => {
    await seed(page);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await tab(page, 'plan');
    const add = page.getByRole('link', { name: 'Add to Calendar' });
    await day(page, 'Fri').click();
    await page.locator('#training').getByLabel('Time').selectOption('17:30');
    await expect(add).toHaveAttribute('href', 'calendar/mo-tu-th-1730.ics');
    const answer = await page.evaluate(
      async href => {
        const r = await fetch(href);
        return { type: r.headers.get('Content-Type'), text: await r.text() };
      },
      await add.getAttribute('href'),
    );
    expect(answer.type).toBe('text/calendar');
    expect(answer.text).toMatch(/DTSTART:\d{8}T173000\r\n/);
    const [file] = await Promise.all([page.waitForEvent('download'), add.click()]); // Chromium saves what an iPhone offers to add
    expect(await text(file)).toBe(answer.text);

    await context.setOffline(true);
    await add.click();
    await expect(page.locator('#toast')).toContainText('Adding to Calendar needs a connection.');
    await expect(page.locator('#training')).toBeVisible();
  });
});
