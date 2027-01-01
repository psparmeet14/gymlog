// Shared helpers for the browser tests.
export const KEY = 'gymlog.v1';

const pad = n => String(n).padStart(2, '0');
export const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const daysAgo = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() - n); return isoDay(d); };

/** A few plausible sessions, newest last. */
export function sampleSessions(count = 6, from = new Date()) {
  const names = ['Upper body 1', 'Lower body 1', 'Upper body 2', 'Lower body 2'];
  const out = [];
  for (let i = count; i >= 1; i--) {
    const date = daysAgo(i * 2, from);
    out.push({
      id: `s-test-${i}`, date, name: names[i % 4],
      entries: [
        { ex: 'Barbell bench press', sets: [[30, 8], [30, 8], [30, 7]] },
        { ex: 'Seated machine row', sets: [[9, 10], [9, 10], [9, 9]] },
      ],
    });
  }
  return out;
}

/** Opens the app with an empty store and adds the given sessions through the app's own import. */
export async function seed(page, sessions = sampleSessions()) {
  await page.goto('/');
  await page.evaluate(k => localStorage.removeItem(k), KEY);
  await page.reload();
  await page.evaluate(async s => { await window.gymlog.importData({ format: 'gymlog-history', sessions: s }); window.gymlog.render(); }, sessions);
  return readRaw(page);
}

export const readRaw = page => page.evaluate(k => localStorage.getItem(k), KEY);
export const readState = async page => JSON.parse(await readRaw(page));
/** What the log says, without when each thing was last changed and what was deleted (that is for sync, and differs after a restore). @param {string|object} saved */
export function content(saved) {
  const { deleted, edited, ...state } = typeof saved === 'string' ? JSON.parse(saved) : structuredClone(saved);
  for (const r of [...state.sessions, ...state.body]) delete r.updatedAt;
  return state;
}

/** Writes raw text to the main key, then reloads so the app starts from it. */
export async function startWith(page, raw) {
  await page.goto('/');
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, raw]);
  await page.reload();
}

/** Collects uncaught page errors and console errors. */
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

/** Says yes to every question in a sheet. Returns a list that fills with the questions and the messages (toasts), in order. */
export async function acceptDialogs(page) {
  const seen = [];
  await page.exposeFunction('__said', text => { seen.push(text); });
  const watch = () => {
    new MutationObserver(changes => {
      const ask = document.querySelector('#ask');
      if (ask && ask.open && !ask.querySelector('input')) {
        window.__said([...ask.querySelectorAll('h2, p')].map(x => x.textContent).join(' '));
        ask.querySelector('button.primary').click();
      }
      const said = changes.find(c => c.target.id === 'toast' && c.addedNodes.length);
      if (said) window.__said(said.target.querySelector('span').textContent);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  };
  await page.addInitScript(watch);
  await page.evaluate(watch);
  return seen;
}

export const tab = (page, name) => page.locator(`#tabs [data-tab="${name}"]`).click();

/** Picks a file in the app's hidden file input. */
export const chooseFile = (page, name, obj) =>
  page.setInputFiles('#file', { name, mimeType: 'application/json', buffer: Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)) });

/** Snapshots as stored in IndexedDB, newest first (metadata only). */
export const listSnapshots = page => page.evaluate(() => Snapshots.list());
export const getSnapshot = (page, id) => page.evaluate(i => Snapshots.get(i), id);

/** Opens Plan → Backup → Earlier versions and restores the newest copy with this reason. */
export async function restoreSnapshot(page, reason) {
  await tab(page, 'plan');
  const box = page.locator('details.snaps');
  if (!(await box.evaluate(d => d.open))) await box.locator('summary').click();
  await box.locator('.snap', { hasText: reason }).first().getByRole('button', { name: 'Restore' }).click();
}

/** Plan → Erase all data, saying yes (needs acceptDialogs). */
export async function eraseAll(page) {
  await tab(page, 'plan');
  await page.getByRole('button', { name: 'Erase all data' }).click();
}

/** Clicks an export button and returns the downloaded text. */
export async function exportText(page, buttonName = 'Export') {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: buttonName }).click()]);
  const { readFile } = await import('node:fs/promises');
  return { name: dl.suggestedFilename(), text: await readFile(await dl.path(), 'utf8') };
}

/** On Today: enters and ticks the first set, then finishes the workout. */
export async function logOneSet(page) {
  await tab(page, 'today');
  const row = page.locator('.set').first();
  const w = row.locator('[data-inp="w"]');
  if (await w.count()) await w.fill('40');
  await row.locator('[data-inp="r"]').fill('8');
  await row.locator('[data-act="done"]').click();
  await page.getByRole('button', { name: /^Finish/ }).click();
  await expect(page.locator('.flash')).toBeVisible();
}
import { expect } from '@playwright/test';
