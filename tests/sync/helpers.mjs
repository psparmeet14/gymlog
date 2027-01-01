// Devices and accounts for the sync tests. A device is a browser of its own; the accounts live in the emulators, one per test.
import { expect } from '@playwright/test';
import { readState, tab, watchErrors } from '../helpers.mjs';

const AUTH = 'http://127.0.0.1:9099',
  STORE = 'http://127.0.0.1:8080';
const PROJECT = 'demo-gymlog';
export const PASSWORD = 'correct horse';
export const SERVERS = new RegExp(`^(${AUTH}|${STORE})/`);
/** src/firebase-config.js, pointing at the emulators. */
const CONFIG = `export const FIREBASE = ${JSON.stringify({
  apiKey: 'test',
  projectId: PROJECT,
  accounts: `${AUTH}/identitytoolkit.googleapis.com/v1`,
  tokens: `${AUTH}/securetoken.googleapis.com/v1`,
  documents: `${STORE}/v1`,
})};`;

let n = 0;
/** An address nobody has used yet. */
export const newEmail = () => `person-${process.pid}-${Date.now()}-${++n}@example.com`;

/** A new device with the app open. Its errors are checked with expectNoErrors(). */
export async function device(browser, options = {}) {
  const context = await browser.newContext(options),
    page = await context.newPage();
  await context.route('**/src/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: CONFIG }));
  /** @type {any} */ (page).errors = watchErrors(page);
  await page.goto('/');
  return page;
}
/** Nothing went wrong in the page; being offline is fine. */
export const expectNoErrors = (...pages) => {
  for (const p of pages) expect(p.errors.filter(e => !/ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(e))).toEqual([]);
};

const dlg = page => page.locator('#dlg');
/** Fills in the account form and sends it. */
export async function fillAccount(page, email, password = PASSWORD) {
  await dlg(page).getByLabel('Email').fill(email);
  await dlg(page).getByLabel('Password').fill(password);
  await dlg(page).locator('button.primary').click();
}
/** Creates the account on this device, or signs in to it, and waits for the first sync. */
export async function signIn(page, email, { isNew = false } = {}) {
  await tab(page, 'plan');
  await page.getByRole('button', { name: isNew ? 'Turn on automatic backup' : 'Sign in' }).click();
  await dlg(page)
    .getByRole('button', { name: isNew ? 'New account' : 'Sign in', exact: true })
    .first()
    .click();
  await fillAccount(page, email);
  await expect(dlg(page)).toBeHidden();
  await expect(line(page)).toHaveText('Synced just now');
}
export const line = page => page.locator('#syncbox [role="status"]');
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('gymlog.sync')));
/** Syncs now and waits until it is done. */
export async function syncNow(page) {
  await tab(page, 'plan');
  const before = (await saved(page)).syncedAt;
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(async () => (await saved(page)).syncedAt).toBeGreaterThan(before);
  await expect(line(page)).toHaveText('Synced just now');
}
/** Brings all devices together: everyone sends, then everyone gets what the others sent. */
export async function syncAll(...pages) {
  for (const p of pages) await syncNow(p);
  for (const p of pages) await syncNow(p);
}

/** What the log says, in an order that is the same on every device. */
export async function log(page) {
  const { draft, deleted, edited, ...s } = await readState(page);
  const list = (items, key) => items.map(({ updatedAt, ...x }) => x).sort((a, b) => (a[key] < b[key] ? -1 : 1));
  return { ...s, sessions: list(s.sessions, 'id'), body: list(s.body, 'date') };
}
/** All devices hold the same log. Gives it back. */
export async function expectSame(...pages) {
  const logs = await Promise.all(pages.map(log));
  for (const l of logs.slice(1)) expect(l).toEqual(logs[0]);
  return logs[0];
}

/* ---------- the servers, past the app ---------- */
const post = async (url, body, token) => {
  const r = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
/** A signed-in person, as an attacker with their own account would be. */
export async function person() {
  const r = await post(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=test`, {
    email: newEmail(),
    password: PASSWORD,
    returnSecureToken: true,
  });
  return { uid: r.body.localId, token: r.body.idToken };
}
/** @param {string} path  below the documents, like users/ann/sessions/s1 @param {any} [body] @param {string} [token] 'owner' is the emulator's administrator */
export const documents = (path, body, token) => post(`${STORE}/v1/${ROOT}${path}`, body, token);
export const docName = path => `${ROOT}/${path}`;
/** Everything stored for a person, as the administrator sees it: { 'sessions/s1': fields }. */
export async function stored(uid) {
  const out = {};
  for (const kind of ['sessions', 'body', 'profile']) {
    const r = await documents(`/users/${uid}/${kind}?pageSize=300`, undefined, 'owner');
    for (const d of r.body.documents || []) out[`${kind}/${d.name.split('/').at(-1)}`] = d.fields;
  }
  return out;
}
export const uidOf = async page => (await saved(page)).uid;
/** True while the account exists. */
export async function accountExists(email) {
  const r = await post(
    `${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`,
    { email: [email] },
    'owner',
  );
  return !!(r.body.users || []).length;
}
