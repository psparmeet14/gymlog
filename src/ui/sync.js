// @ts-check
/* Automatic backup on the Backup card: signing in, how the last sync went, signing out and deleting the account. */
import * as sync from '../sync.js';
import { status } from '../sync.js';
import { iso, pad } from '../core/dates.js';
import { doneCount } from '../core/progression.js';
import { S, clearDevice, rescueKeys } from '../store.js';
import { today, now } from '../clock.js';
import { $, esc, fmtStamp, plural, ui, render } from './common.js';
import { aroundChange, ready } from './refresh.js';
import { dlg } from './dialog.js';
import { ask } from './ask.js';
import { toast, clearToasts } from './toast.js';

const MINUTE = 60e3,
  WEEK = 7 * 24 * 60 * MINUTE;
const SHORTEST = 8; // characters in a new password

/** Why something didn't work, by SyncError's code. */
const WHY = {
  offline: "Can't reach the server. Check your connection and try again.",
  later: 'The server has a problem. Try again in a few minutes.',
  exists: 'There is already an account with this email. Sign in instead.',
  password: 'The email or the password is wrong.',
  email: 'Enter your email address, like you@example.com.',
  weak: `Use a password of at least ${SHORTEST} characters.`,
  closed: "This copy of Gymlog doesn't take new accounts.",
  attempts: 'Too many tries. Wait a few minutes and try again.',
  signin: 'Sign in again to go on.',
  quota: "Today's free limit is used up. It will try again later.",
  busy: 'Another device is syncing too. It will try again.',
  tab: 'Gymlog is syncing in another tab. Close that tab and try again.',
  newer: 'Another device has a newer version of Gymlog. Reload to update this one.',
  refused: "Your account didn't accept the changes. They are safe on this device, so export a backup.",
  full: 'Could not save: storage is full or blocked.',
  other: 'Something went wrong. Your log is safe on this device.',
};
const why = e => WHY[e && e.code] || WHY.other;

/** "2 min ago", "today, 14:05" or "3 Nov, 14:05". @param {number} ms */
function ago(ms) {
  const min = Math.floor((now() - ms) / MINUTE),
    d = new Date(ms);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  return iso(d) === today() ? `today, ${pad(d.getHours())}:${pad(d.getMinutes())}` : fmtStamp(ms);
}
/** How the last sync went, in a few words. */
export function syncLine() {
  const { busy, problem, syncedAt } = status(),
    last = syncedAt ? ` Last synced ${ago(syncedAt)}.` : '';
  if (busy) return 'Syncing…';
  if (problem === 'offline')
    return `${navigator.onLine ? "Can't reach the server" : 'Offline'}, will sync later.${last}`;
  if (problem) return `${why({ code: problem })}${last}`;
  return syncedAt ? `Synced ${ago(syncedAt)}` : 'Not synced yet';
}
/** Whether an account has a copy of the log that is less than a week old, so no reminder to back up is needed. */
export const isSynced = () => status().on && now() - (status().syncedAt || 0) < WEEK;

const PRIVACY = '<p class="small"><a class="link" href="privacy.html">What is stored, and who can see it</a></p>';
/** The top of the Backup card. */
export function syncHtml() {
  const s = status();
  if (!sync.isOffered()) return '<p class="small ink2">Everything is stored on this phone only.</p>';
  if (!s.on)
    return `<p class="small ink2">${s.linked ? `You are signed out of ${esc(s.email)}. Changes stay on this phone until you sign in.` : 'Everything is stored on this phone only. Automatic backup also keeps your log in an account, so it survives a lost phone and is the same on all your devices.'}</p>
      <div class="row">${s.linked ? '' : '<button class="btn go" data-act="syncup">Turn on automatic backup</button>'}<button class="btn go" data-act="syncin">Sign in</button></div>${PRIVACY}`;
  return `<p class="small ink2">Your log is on this phone and in your account, ${esc(s.email)}.</p>
    <p class="status"><span class="${s.problem && s.problem !== 'offline' && !s.busy ? 'warn' : ''}" role="status">${esc(syncLine())}</span>${s.problem === 'newer' ? '<button class="link tall" data-act="rcreload">Reload</button>' : `<button class="link tall" data-act="syncnow"${s.busy ? ' disabled' : ''}>Sync now</button>`}</p>
    <div class="between mid"><button class="link tall" data-act="syncout">Sign out</button><button class="link tall danger" data-act="syncdelete">Delete my account and cloud data</button></div>${PRIVACY}`;
}
/** On a screen without a log: where someone with an account finds theirs. */
export const haveLog = () =>
  sync.isOffered() && !status().on
    ? '<p class="small ink2" id="havelog">Already have an account? <button class="link tall" data-act="syncin">Sign in</button></p>'
    : '';
/** Draws only this part of the card again. */
function redraw() {
  if (status().on) $('#havelog')?.remove();
  const box = $('#syncbox');
  if (!box) return;
  $('#backupline').hidden = status().on; // only files count there
  const html = syncHtml(),
    had = box.contains(document.activeElement) && /** @type {HTMLElement} */ (document.activeElement).dataset.act;
  if (box.dataset.html === html) return;
  box.dataset.html = html;
  box.innerHTML = html;
  if (had && $(`[data-act="${had}"]:enabled`, box)) $(`[data-act="${had}"]`, box).focus();
}

/** Says what a sync did that the person should know about. @param {import('../core/sync.js').News} news @param {boolean} first */
function tell(news, first) {
  const said = [];
  if (first)
    said.push(
      `Automatic backup is on.${news.added || news.changed ? ' What was in your account has been added to this log.' : ''}`,
    );
  if (news.kept) said.push('Something deleted on one device was changed on another, so it was kept.');
  const where = [S.sessions.some(s => s.versions) && 'History', S.body.some(b => b.versions) && 'Progress'].filter(
    Boolean,
  );
  if (news.two && where.length)
    said.push(`Changed on two devices at about the same time: pick the right version under ${where.join(' and ')}.`);
  if (news.parts && Object.keys(S.versions).length)
    said.push('Your devices had different plans or settings. Pick one under Plan.');
  if (!said.length) return;
  if (news.kept || news.two || news.parts)
    toast(said.join(' '), 'OK', undefined, 0); // stays until it's read
  else toast(said.join(' '));
}

/** Starts syncing and keeps the card up to date. Called once. */
export function start() {
  sync.startSync({
    ready,
    merging: aroundChange,
    status: redraw,
    done: tell,
    signedOut: () => toast('Automatic backup has stopped. Sign in again under Plan, Backup.', 'OK', undefined, 0),
  });
  setInterval(redraw, MINUTE / 2); // "2 min ago"
}

/* ---------- forms ---------- */
let sending = false;
/** @param {string} id @param {string} title @param {string} body  HTML @param {string} ok @param {boolean} [danger] */
const form = (id, title, body, ok, danger) =>
  `<form id="${id}" class="account" novalidate><h2 tabindex="-1" autofocus>${title}</h2>${body}
    <p class="small warn" id="accproblem" role="alert"></p>
    <div class="row"><button type="button" class="btn" data-act="dcancel">Cancel</button><button class="primary${danger ? ' stop' : ''}" style="height:44px">${ok}</button></div></form>`;
/** @param {'new-password'|'current-password'} kind */
const password = kind =>
  `<label class="f">Password<input type="password" name="password" autocomplete="${kind}" enterkeyhint="go"></label>`;
/** @param {boolean} isNew @param {string} [email] */
function openAccount(isNew, email = status().email) {
  dlg.innerHTML = form(
    'account',
    'Automatic backup',
    `<div class="seg wide">${[true, false].map(x => `<button type="button" data-act="${x ? 'syncup' : 'syncin'}" aria-pressed="${x === isNew}">${x ? 'New account' : 'Sign in'}</button>`).join('')}</div>
    <label class="f">Email<input type="email" name="email" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(email)}"></label>
    ${password(isNew ? 'new-password' : 'current-password')}
    ${isNew ? `<p class="small ink2">At least ${SHORTEST} characters. Your email is only for signing in and for a new password.</p>` : '<button type="button" class="link tall" data-act="syncforgot">Forgot your password?</button>'}`,
    isNew ? 'Create account' : 'Sign in',
  );
  if (!dlg.open) dlg.showModal();
}
/** @param {string} text */
const problem = text => ($('#accproblem').textContent = text);
/** Runs while the form waits for the server: it can't be sent twice or closed. @param {() => Promise<void>} work */
async function send(work) {
  if (sending) return;
  sending = true;
  problem('');
  const buttons = [...dlg.querySelectorAll('button')];
  for (const b of buttons) b.disabled = true;
  try {
    await work();
  } catch (e) {
    problem(why(e));
  }
  sending = false;
  for (const b of buttons) b.disabled = false;
}
const typedEmail = () => $('[name="email"]', dlg).value.trim();
const looksLikeEmail = text => /^\S+@\S+\.\S+$/.test(text);
/** @type {Record<string, (password: string) => any>} */
const SUBMIT = {
  account(word) {
    const email = typedEmail(),
      isNew = $('[name="password"]', dlg).autocomplete === 'new-password';
    if (!looksLikeEmail(email)) return problem(WHY.email);
    if (isNew && word.length < SHORTEST) return problem(WHY.weak);
    if (!word) return problem('Enter your password.');
    return send(async () => {
      const on = await sync.signIn(email, word, isNew, other =>
        ask({
          title: `Add this log to ${email}?`,
          text: `The log on this phone was kept in another account, ${other}. To keep the two apart, press Cancel, erase the data on this phone, then sign in again.`,
          ok: 'Add it',
        }),
      );
      dlg.close();
      if (!on) toast('Not signed in. Nothing was changed.');
    });
  },
  accountdelete(word) {
    if (!word) return problem('Enter your password.');
    return send(async () => {
      await sync.deleteAccount(word);
      dlg.close();
      toast('Your account and everything in it are deleted. Your log is still on this phone.');
    });
  },
};
dlg.addEventListener('submit', e => {
  const f = /** @type {HTMLFormElement} */ (e.target);
  if (!SUBMIT[f.id]) return;
  e.preventDefault();
  SUBMIT[f.id](/** @type {HTMLInputElement} */ ($('[name="password"]', f)).value);
});
dlg.addEventListener('cancel', e => {
  if (sending) e.preventDefault();
});

/* ---------- signing out ---------- */
const KEEP = '<button type="button" class="btn go" data-act="outkeep">Keep on this device</button>';
/** @param {string} title @param {string} body  HTML */
function leaving(title, body) {
  dlg.innerHTML = `<div id="signout" class="account"><h2 tabindex="-1" autofocus>${title}</h2>${body}
    <button type="button" class="btn" data-act="dcancel">Cancel</button></div>`;
  if (!dlg.open) dlg.showModal();
  $('h2', dlg).focus();
}
/** What would be lost with the log on this device, in words. @param {import('../core/sync.js').Change[]} left  what the account doesn't have */
function onlyHere(left) {
  const changed = kind => left.filter(c => c.kind === kind && !c.deleted).length,
    sessions = changed('sessions'),
    body = changed('body'),
    deleted = left.filter(c => c.deleted).length,
    d = S.draft,
    done = d ? doneCount(d) : 0;
  return [
    sessions && plural(sessions, 'new or changed session'),
    body && `${body} body ${body === 1 ? 'entry' : 'entries'}`,
    deleted && plural(deleted, 'deletion'),
    changed('profile') && 'changes to your plan, exercises or settings',
    d && d.editId
      ? 'your changes to the session you are editing'
      : done && `the workout in progress (${plural(done, 'set')} done)`,
    rescueKeys().length && "saved data that couldn't be read",
  ].filter(Boolean);
}
/** Signs out and leaves this device as if Gymlog had never been used on it. */
async function removeLog() {
  sync.forget();
  const all = await clearDevice();
  dlg.close();
  clearToasts();
  Object.assign(ui, { tab: 'today', open: null, detail: null, flash: null, flashBackup: false });
  render();
  window.scrollTo(0, 0);
  toast(
    `Signed out. Your log is removed from this device.${all ? '' : " Its earlier versions could not be removed: clear this site's data in the browser."}`,
  );
}

export const actions = {
  syncup() {
    openAccount(true, dlg.open ? typedEmail() : undefined);
  },
  syncin() {
    openAccount(false, dlg.open ? typedEmail() : undefined);
  },
  syncforgot() {
    const email = typedEmail();
    if (!looksLikeEmail(email)) return problem(WHY.email);
    return send(async () => {
      await sync.resetPassword(email);
      problem(`If ${email} has an account, an email with a link for a new password is on its way.`);
    });
  },
  syncnow() {
    sync.syncNow();
  },
  syncout() {
    leaving(
      'Sign out',
      `<p class="ink2">You are signed in as ${esc(status().email)}. What should happen to the log on this device?</p>
      <button type="button" class="btn go" data-act="outremove">Remove from this device</button>
      <p class="small ink2">For a shared or borrowed device. Syncs first, then clears the log and its earlier versions here. Your account keeps the log, and signing in brings it back.</p>
      ${KEEP}
      <p class="small ink2">For your own device. The log stays as it is. Changes are not synced until you sign in again.</p>
      <p class="small" id="outstatus" role="status"></p>`,
    );
  },
  outkeep() {
    dlg.close();
    sync.signOut();
    toast('Signed out. Your log stays on this device.');
  },
  async outremove() {
    const box = $('#signout', dlg);
    for (const b of box.querySelectorAll('.go')) b.disabled = true; // Cancel still works
    $('#outstatus', box).textContent = 'Syncing first…';
    const { problem, left } = await sync.syncLast();
    if (!dlg.open || !box.isConnected) return; // cancelled meanwhile
    const only = onlyHere(left);
    if (!problem && !only.length) return removeLog();
    leaving(
      only.length ? 'Not everything is in your account' : "Can't check your account",
      `${problem ? `<p class="ink2">${esc(why({ code: problem }))}</p>` : ''}
      <p class="ink2">${only.length ? `Only on this device: ${esc(only.join(', '))}. Removing the log now deletes that for good.` : `As far as this device knows, your account has everything.${status().syncedAt ? ` Last synced ${ago(status().syncedAt)}.` : ''}`}</p>
      ${KEEP}
      <button type="button" class="btn go danger" data-act="outanyway">Remove anyway</button>`,
    );
  },
  outanyway(b) {
    b.disabled = true;
    return removeLog();
  },
  syncdelete() {
    dlg.innerHTML = form(
      'accountdelete',
      'Delete your account?',
      `<p class="ink2">This deletes ${esc(status().email)} and everything in it. The log on this phone stays, and so does the one on any other device, but they no longer sync. Type your password to confirm.</p>
      <input type="email" autocomplete="username" value="${esc(status().email)}" hidden>${password('current-password')}`,
      'Delete account',
      true,
    );
    dlg.showModal();
  },
};
