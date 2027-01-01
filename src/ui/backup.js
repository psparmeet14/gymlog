// @ts-check
/* The backup card on the Plan screen, and everything that replaces or brings in data: import, restore, erase. */
import * as GymlogData from '../core/data.js';
import { fresh } from '../core/defaults.js';
import { iso } from '../core/dates.js';
import { doneCount } from '../core/progression.js';
import * as store from '../store.js';
import { forget, status } from '../sync.js';
import {
  S,
  commit,
  setState,
  startFrom,
  rescueKeys,
  rescued,
  snapshotNow,
  readBackup,
  NOT_GYMLOG,
  backupInfo,
} from '../store.js';
import { today } from '../clock.js';
import { $, esc, fmtDate, fmtStamp, plural, download, saveFile, isIOS, isStandalone, ui, render } from './common.js';
import { toast } from './toast.js';
import { ask } from './ask.js';
import { syncHtml, syncLine } from './sync.js';

/** @type {'protected'|'installed'|'at-risk'|null} */
let storageState = null;
/** @type {any} the browser's install prompt, when it offers one */
let installEvt = null;

store.onChange(what => {
  if (what === 'snaps') {
    const el = $('#snaplist'),
      n = $('#snapcount');
    if (el) el.innerHTML = snapsHtml();
    if (n) n.textContent = store.snaps.length ? `(${store.snaps.length})` : '';
  } else if (what === 'storage') {
    storageState = store.persisted ? 'protected' : isIOS() && isStandalone() ? 'installed' : 'at-risk';
    const el = $('#storage');
    if (el) el.innerHTML = storageHtml();
  } else if (what === 'saveFailed') toast('Could not save: storage is full or blocked.', 'OK', undefined, 0);
});

/**
 * Replaces all data (restore), keeping a copy of what was there. Leaves the recovery screen if it was showing.
 * @param {import('../core/data.js').State} state @param {string} reason
 */
export async function replaceAll(state, reason) {
  if (store.recovery) {
    if (!(await leaveRecovery())) return false;
    startFrom(state); // not a change of today: what the account has may be newer
  } else {
    await snapshotNow(reason);
    // What was deleted here before stays deleted, also when the account hasn't heard of it yet.
    const deleted = {
      sessions: { ...state.deleted.sessions, ...S.deleted.sessions },
      body: { ...state.deleted.body, ...S.deleted.body },
    };
    setState({ ...state, deleted });
  }
  ui.open = null;
  ui.detail = null;
  ui.flash = null;
  ui.flashBackup = false;
  commit();
  return true;
}
/** Asks before leaving the recovery screen when no copy of the unreadable data could be kept. */
export async function leaveRecovery() {
  if (
    !rescued(store.recovery.raw) &&
    !(await ask({
      title: 'Continue without a copy?',
      text: 'There was no room to keep a copy of the unreadable data on this device. To keep it, press Cancel and use Download first.',
      ok: 'Continue',
      danger: true,
    }))
  )
    return false;
  store.clearRecovery();
  return true;
}

/** @param {import('../core/data.js').Dropped} dropped */
export const leftOut = dropped => {
  const n = GymlogData.droppedCount(dropped);
  return n ? ` ${GymlogData.describeDropped(dropped)} couldn't be read and ${n === 1 ? 'was' : 'were'} left out.` : '';
};
/** What restoring this data deletes from the account, and so from every device. @param {import('../core/data.js').State} state */
function goneEverywhere(state) {
  const stays = new Set(state.sessions.map(s => s.id)),
    n = status().linked ? S.sessions.filter(s => !stays.has(s.id)).length : 0;
  return n
    ? ` ${plural(n, 'session')} that ${n === 1 ? "isn't" : "aren't"} in it will be deleted on all your devices.`
    : '';
}
/** How the last sync went, or else when the last file was exported. */
export const backupLine = () => (status().on ? syncLine().replace(/\.$/, '') : exportLine());
/** "Last backup 3 Nov · 2 sessions since". */
function exportLine() {
  const b = backupInfo();
  if (!b.at) return b.since ? `No backup yet · ${plural(b.since, 'session')} not backed up` : 'No backup yet';
  const d = iso(new Date(b.at));
  return `Last backup ${d === today() ? 'today' : fmtDate(d)} · ${b.since ? `${plural(b.since, 'session')} since` : 'nothing new since'}`;
}

/* ---------- storage status ---------- */
function storageHtml() {
  const text =
    {
      protected: 'Storage: protected',
      installed: 'Storage: installed app, not cleared for being unused',
      'at-risk': 'Storage: the browser may clear it',
    }[storageState] || 'Storage: checking…';
  return `<span class="small ${storageState === 'at-risk' ? 'warn' : 'ink2'}">${text}</span>${installEvt ? '<button class="link" data-act="install">Install app</button>' : ''}`;
}
function iosHint() {
  return `<div class="hint-box"><p class="small">On iPhone and iPad, Safari deletes a site's data after 7 days of using Safari without visiting it. To keep your log, add Gymlog to your Home Screen: tap Share, then Add to Home Screen.</p>
    <p class="small ink2">The Home Screen app starts empty, so export a backup here first and import it there.</p></div>`;
}
function snapsBox() {
  return `<details class="snaps"><summary>Earlier versions <span class="muted" id="snapcount">${store.snaps && store.snaps.length ? `(${store.snaps.length})` : ''}</span></summary><div id="snaplist">${snapsHtml()}</div></details>`;
}
export function snapsHtml() {
  if (store.snapsOk === false)
    return '<p class="small muted">Earlier versions can\'t be kept in this browser, so export a backup regularly.</p>';
  if (!store.snaps) return '<p class="small muted">Loading…</p>';
  if (!store.snaps.length)
    return '<p class="small muted">A copy is kept each day you make changes, and before every restore, import or erase.</p>';
  return store.snaps
    .map(
      s =>
        `<div class="snap"><div><b>${fmtStamp(s.at)}</b><div class="small muted">${esc(s.reason)} · ${plural(s.sessions, 'session')}</div></div><button class="btn" data-act="snaprestore" data-id="${s.id}">Restore</button></div>`,
    )
    .join('');
}
function rescueHtml() {
  const keys = rescueKeys();
  if (!keys.length) return '';
  return `<div class="rescue"><p class="small ink2">Data that couldn't be read, kept untouched:</p>${keys.map(k => `<div class="snap"><span class="small">${fmtStamp(Number(k.slice(store.RESCUE.length)))}</span><span><button class="link" data-act="rescuedl" data-k="${esc(k)}">Download</button><button class="link danger" data-act="rescuerm" data-k="${esc(k)}">Delete</button></span></div>`).join('')}</div>`;
}

/** The backup card. */
export function backupCard() {
  return `<section class="card" id="backup"><h3>Backup</h3><div id="syncbox">${syncHtml()}</div>
    <p class="small ink2" style="margin:8px 0 10px">Export a backup now and then; import brings in a backup or your converted old logs (history.json).</p>
    <p class="status" id="backupline"${status().on ? ' hidden' : ''}>${esc(exportLine())}</p>
    <p class="status" id="storage">${storageHtml()}</p>
    ${isIOS() && !isStandalone() ? iosHint() : ''}
    <div class="row"><button class="btn" data-act="export">Export</button><button class="btn" data-act="import">Import</button></div>
    ${snapsBox()}
    ${rescueHtml()}
    <button class="link danger" data-act="reset" style="margin-top:8px">Erase all data</button></section>`;
}

/**
 * Brings in a parsed file: a backup replaces everything (after keeping a copy), a history file adds the sessions it doesn't already have.
 * Resolves to a message for the person, or null if they cancelled. Throws with a plain message for files it can't use.
 * @param {any} obj
 * @returns {Promise<string|null>}
 */
export async function importData(obj) {
  if (GymlogData.fileKind(obj) === 'history') {
    const h = store.readHistory(obj);
    if (store.recovery) {
      if (!(await leaveRecovery())) return null;
    } else await snapshotNow('Before importing');
    store.addHistory(h, doneCount);
    return `Imported ${plural(h.sessions.length, 'session')}.` + leftOut(h.dropped);
  }
  const r = readBackup(obj);
  if (!r.ok) throw new Error(r.message);
  const n = r.state.sessions.length;
  if (
    !store.recovery &&
    S.sessions.length &&
    !(await ask({
      title: `Replace everything with this backup (${plural(n, 'session')})?`,
      text: `Your current data is kept under Earlier versions first.${goneEverywhere(r.state)}`,
      ok: 'Replace',
    }))
  )
    return null;
  if (!(await replaceAll(r.state, 'Before restoring a backup'))) return null;
  return `Restored ${plural(n, 'session')}.` + leftOut(r.dropped);
}

export const actions = {
  async export() {
    if (!(await saveFile(`gymlog-backup-${today()}.json`, store.backupText()))) return;
    store.markBackedUp();
    ui.flashBackup = false;
    render();
  },
  import() {
    $('#file').click();
  },
  async reset() {
    const yes = await ask({
      title: 'Erase all data?',
      text: `This erases every session, body entry and plan change on this device. ${
        status().linked ? `It also signs you out of ${status().email}, which keeps its copy. ` : ''
      }${
        store.snapsOk
          ? 'You can bring it back from Earlier versions on this page.'
          : "It can't be undone, because this browser can't keep earlier versions. Export a backup first."
      }`,
      ok: 'Erase',
      danger: true,
    });
    if (!yes) return;
    await snapshotNow('Before erasing');
    forget();
    startFrom(fresh());
    ui.flash = null;
    ui.flashBackup = false;
    commit();
    render();
  },
  async snaprestore(b) {
    const snap = await store.getSnapshot(+b.dataset.id);
    if (!snap) {
      toast('That copy is no longer there.');
      store.refreshSnaps();
      return;
    }
    let obj = null;
    try {
      obj = JSON.parse(snap.data);
    } catch (e) {
      /* reported below */
    }
    const r = readBackup(obj);
    if (!r.ok) {
      toast(r.message === NOT_GYMLOG ? "That copy can't be read, so nothing was changed." : r.message);
      return;
    }
    if (
      !store.recovery &&
      !(await ask({
        title: `Go back to the copy from ${fmtStamp(snap.at)} (${plural(r.state.sessions.length, 'session')})?`,
        text: `Your current data is kept under Earlier versions first.${goneEverywhere(r.state)}`,
        ok: 'Restore',
      }))
    )
      return;
    if (await replaceAll(r.state, 'Before restoring an earlier version')) {
      render();
      toast(`Restored the copy from ${fmtStamp(snap.at)}.` + leftOut(r.dropped));
    }
  },
  rescuedl(b) {
    const k = b.dataset.k,
      raw = store.readRescue(k);
    if (raw === null) return;
    let json = true;
    try {
      JSON.parse(raw);
    } catch (e) {
      json = false;
    }
    download(
      `gymlog-unreadable-${iso(new Date(Number(k.slice(store.RESCUE.length))))}.${json ? 'json' : 'txt'}`,
      raw,
      json ? 'application/json' : 'text/plain',
    );
  },
  async rescuerm(b) {
    const k = b.dataset.k;
    const yes = await ask({
      title: 'Delete this copy of the unreadable data?',
      text: "It can't be brought back.",
      ok: 'Delete',
      danger: true,
    });
    if (!yes) return;
    store.removeRescue(k);
    render();
  },
  async install() {
    const e = installEvt;
    if (!e) return;
    installEvt = null;
    e.prompt();
    try {
      await e.userChoice;
    } catch (err) {
      /* dismissed */
    }
    store.checkStorage();
  },
};

$('#file').addEventListener('change', async e => {
  const inp = /** @type {HTMLInputElement} */ (e.target),
    f = inp.files[0];
  inp.value = '';
  if (!f) return;
  let obj;
  try {
    obj = JSON.parse(await f.text());
  } catch (err) {
    toast(NOT_GYMLOG);
    return;
  }
  try {
    const msg = await importData(obj);
    if (msg) {
      render();
      toast(msg);
    }
  } catch (err) {
    toast(err.message);
  }
});

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvt = e;
  const el = $('#storage');
  if (el) el.innerHTML = storageHtml();
});
window.addEventListener('appinstalled', () => {
  installEvt = null;
  store.checkStorage();
});
