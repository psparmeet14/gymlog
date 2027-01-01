// @ts-check
/* The screen shown instead of the app when the saved data can't be used completely. */
import * as GymlogData from '../core/data.js';
import { fresh } from '../core/defaults.js';
import * as store from '../store.js';
import { commit, startFrom } from '../store.js';
import { today } from '../clock.js';
import { esc, plural, capitalize, download, view, render } from './common.js';
import { snapsHtml, leaveRecovery } from './backup.js';
import { ask } from './ask.js';
import { status } from '../sync.js';
import { syncLine } from './sync.js';
import { reloadWithUpdate } from './update.js';

export function renderRecovery() {
  const r = store.recovery;
  if (r.kind === 'newer') {
    view.innerHTML = `<section id="recovery"><h1>Saved by a newer version of Gymlog</h1>
      <p class="sub">Your data is safe and hasn't been changed.</p>
      <section class="card"><p>It was saved by version ${esc(r.version)} of the app, and this copy only understands version ${GymlogData.VERSION}. Reload to get the newer app.</p></section>
      <button class="primary" data-act="rcreload">Reload</button>
      <button class="btn wide" data-act="rcdownload">Download the saved data</button></section>`;
    return;
  }
  const partial = r.kind === 'partial';
  view.innerHTML = `<section id="recovery"><h1>${partial ? "Some of your saved data can't be read" : "Your saved data can't be read"}</h1>
    <p class="sub">Nothing has been changed, and a copy is kept on this device.</p>
    <section class="card"><p>${partial ? `${esc(capitalize(GymlogData.describeDropped(r.dropped)))} can't be read. Everything else is fine.` : "The saved data is damaged or isn't Gymlog data."} Choose what to do.</p></section>
    ${partial ? `<button class="primary" data-act="rckeep">Continue with what can be read</button><p class="small muted center">${plural(r.repaired.sessions.length, 'session')}. The unreadable part stays in the kept copy.</p>` : ''}
    <button class="btn wide" data-act="rcdownload">Download the saved data</button>
    <button class="btn wide" data-act="import">Restore a backup file</button>
    <section class="card"><h3>Earlier versions</h3><div id="snaplist">${snapsHtml()}</div></section>
    ${status().on ? `<p class="small ink2 center">Your account has a copy too. ${esc(syncLine())} It comes back after you choose Start fresh.</p>` : ''}
    <button class="link danger" data-act="rcfresh">Start fresh</button></section>`;
}

export const actions = {
  rcreload() {
    reloadWithUpdate();
  },
  rcdownload() {
    const r = store.recovery;
    let json = true;
    try {
      JSON.parse(r.raw);
    } catch (e) {
      json = false;
    }
    download(`gymlog-saved-data-${today()}.${json ? 'json' : 'txt'}`, r.raw, json ? 'application/json' : 'text/plain');
  },
  async rckeep() {
    const st = store.recovery.repaired;
    if (!(await leaveRecovery())) return;
    startFrom(st);
    commit();
    render();
  },
  async rcfresh() {
    // Without a kept copy, leaveRecovery() asks a stronger question instead.
    if (
      store.rescued(store.recovery.raw) &&
      !(await ask({
        title: 'Start with an empty log?',
        text: 'The unreadable data stays in the kept copy, which you can download later from Plan → Backup.',
        ok: 'Start fresh',
        danger: true,
      }))
    )
      return;
    if (!(await leaveRecovery())) return;
    startFrom(fresh());
    commit();
    render();
  },
};
