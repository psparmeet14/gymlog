// @ts-check
/* History: every session, newest first, grouped by month. */
import { toDate, MON } from '../core/dates.js';
import { fmtSets } from '../core/strength.js';
import { doneCount } from '../core/progression.js';
import { S, save, commit } from '../store.js';
import { today } from '../clock.js';
import { esc, fmtDate, plural, ui, view, render } from './common.js';
import { idx, exInfo } from './log.js';
import { toast } from './toast.js';
import { ask } from './ask.js';

export function renderHistory() {
  const ss = [...idx().sorted].reverse();
  let h = `<h1>History</h1><p class="sub">${ss.length} sessions${ss.length ? `, since ${fmtDate(ss[ss.length - 1].date, true)}` : ''}</p>`;
  if (!ss.length) h += '<p class="empty">Nothing yet. Import your old logs in Plan → Backup.</p>';
  let month = '';
  for (const s of ss.slice(0, ui.shown)) {
    const d = toDate(s.date),
      m = `${MON[d.getMonth()]} ${d.getFullYear()}`;
    if (m !== month) {
      if (month) h += '</section>';
      h += `<h3 class="month">${m}</h3><section class="card">`;
      month = m;
    }
    const nsets = s.entries.reduce((a, e) => a + e.sets.length, 0),
      open = ui.open === s.id;
    h += `<button class="sess" data-act="open" data-id="${esc(s.id)}"><div class="between"><span class="d">${s.approx ? '≈ ' : ''}${d.getDate()} ${MON[d.getMonth()]} · ${esc(s.name)}</span><span class="small muted">${s.easy ? 'easier · ' : ''}${nsets} sets</span></div></button>`;
    if (open) {
      h +=
        s.entries
          .map(
            e =>
              `<div class="entry"><b>${esc(e.ex)}</b> <span>${esc(fmtSets(exInfo(e.ex), e.sets))}</span>${e.raw ? `<div class="raw">as logged: ${esc(e.raw)}</div>` : ''}</div>`,
          )
          .join('') || '<div class="entry muted">No exercises recorded.</div>';
      h += `<div class="between"><button class="link" data-act="edit" data-id="${esc(s.id)}">Edit</button><button class="link danger" data-act="del" data-id="${esc(s.id)}">Delete</button></div>`;
    }
  }
  if (month) h += '</section>';
  if (ss.length > ui.shown) h += `<button class="ghost" data-act="more">Show older</button>`;
  view.innerHTML = h;
}

export const actions = {
  open(b) {
    ui.open = ui.open === b.dataset.id ? null : b.dataset.id;
    render();
  },
  more() {
    ui.shown += 60;
    render();
  },
  del(b) {
    const i = S.sessions.findIndex(s => s.id === b.dataset.id);
    if (i < 0) return;
    const [gone] = S.sessions.splice(i, 1);
    ui.open = null;
    commit();
    render();
    toast(`Deleted ${fmtDate(gone.date)} · ${gone.name}`, 'Undo', () => {
      if (S.sessions.some(s => s.id === gone.id)) return;
      S.sessions.splice(Math.min(i, S.sessions.length), 0, gone);
      commit();
      render();
    });
  },
  async edit(b) {
    const ticked = S.draft ? doneCount(S.draft) : 0;
    if (
      ticked &&
      !(await ask({
        title: 'Replace the workout in progress?',
        text: `It has ${plural(ticked, 'ticked set')}. Editing this session takes its place on Today.`,
        ok: 'Edit session',
        danger: true,
      }))
    )
      return;
    const s = S.sessions.find(x => x.id === b.dataset.id);
    S.draft = {
      editId: s.id,
      made: today(),
      date: s.date,
      name: s.name,
      items: s.entries.map(e => ({
        ex: e.ex,
        min: 1,
        max: 99,
        note: '',
        sets: e.sets.map(([w, r]) => ({ w, r, done: true })),
      })),
      ...(s.easy && { easy: true }),
    };
    save();
    ui.tab = 'today';
    render();
    window.scrollTo(0, 0);
  },
};
