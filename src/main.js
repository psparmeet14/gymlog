/* Gymlog: local-first workout log. All data stays in this browser (localStorage); nothing is sent anywhere. */
import * as GymlogData from './core/data.js';
import { Snapshots } from './snapshots.js';
import { MON, pad, iso, toDate, dayDiff, addDays, formatDay } from './core/dates.js';
import { num, clamp } from './core/numbers.js';
import { SET_TARGET, VOLUME_ROWS, planItem as P, fresh } from './core/defaults.js';
import { exInfo as exerciseInfo, bestSet as bestSetOf, series as seriesOf, fmtVal, valLabel, fmtLoad as fmtLoadOf, fmtSets } from './core/strength.js';
import { draftItem, nextPlan as nextWorkout, makeDraft as makeDraftOf, doneCount, isStaleDraft } from './core/progression.js';
import { indexSessions, lastDate as lastDay, weekCounts as weekCountsOf, hardSets as hardSetsOf, trend, bodyStats as bodyStatsOf, insights as insightsOf } from './core/analysis.js';

const KEY = 'gymlog.v1';              // the data itself (the name is fixed; the data's version is inside it)
const META_KEY = 'gymlog.meta';       // backup and snapshot bookkeeping; never part of a backup
const RESCUE = 'gymlog.rescue.';      // + time: saved text the app couldn't use, kept untouched
const RESCUE_KEEP = 3;
const MUSCLES = GymlogData.MUSCLES;
const UNIT = { barbell: 'kg per side', kg: 'kg', plates: 'plates', bw: 'added kg', time: '' };
const TYPE_LABEL = { barbell: 'Barbell (kg per side)', kg: 'Dumbbell / machine (kg)', plates: 'Stack (plates)', bw: 'Bodyweight', time: 'Timed (seconds)' };

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => iso(new Date());
const fmtDate = (s, year) => formatDay(s, new Date().getFullYear(), year);

/* ---------- state ---------- */
/* Bookkeeping kept beside the data: last backup, last daily snapshot, last reminder. */
function readMeta() { try { const m = JSON.parse(localStorage.getItem(META_KEY)); return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; } }
function writeMeta(patch) { try { localStorage.setItem(META_KEY, JSON.stringify({ ...readMeta(), ...patch })); } catch (e) { /* not worth stopping for */ } }

/* Saved text the app can't use is copied aside before anything could replace it. */
function rescueKeys() {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(RESCUE)) out.push(k); } } catch (e) { /* blocked */ }
  return out.sort((a, b) => Number(b.slice(RESCUE.length)) - Number(a.slice(RESCUE.length)));        // newest first
}
const rescued = raw => rescueKeys().some(k => localStorage.getItem(k) === raw);
function keepRescue(raw) {
  try {
    if (rescued(raw)) return;
    localStorage.setItem(RESCUE + Date.now(), raw);
    for (const k of rescueKeys().slice(RESCUE_KEEP)) localStorage.removeItem(k);
  } catch (e) { /* storage full: the recovery screen still offers a download, and leaving it asks first */ }
}

/**
 * Reads the saved data. It never writes the data key: anything it can't use completely goes to the recovery screen untouched.
 * @returns {{ state: object, recovery?: { kind: 'damaged'|'partial'|'newer', raw: string, version?: number, repaired?: object, dropped?: object }, migratedFrom?: string }}
 */
function load() {
  let raw;
  try { raw = localStorage.getItem(KEY); } catch (e) { return { state: fresh() }; }        // storage blocked: save() will say so
  if (raw === null) return { state: fresh() };
  const fail = (kind, extra) => { keepRescue(raw); return { state: fresh(), recovery: { kind, raw, ...extra } }; };
  let obj;
  try { obj = JSON.parse(raw); } catch (e) { return fail('damaged'); }
  const v = GymlogData.versionOf(obj);
  if (v === null) return fail('damaged');
  if (v > GymlogData.VERSION) return fail('newer', { version: v });
  let migratedFrom = null;
  if (v < GymlogData.VERSION) { try { obj = GymlogData.migrate(obj); migratedFrom = raw; } catch (e) { return fail('damaged'); } }
  const r = GymlogData.normalize(obj, fresh());
  if (!r.ok) return fail('damaged');
  if (GymlogData.droppedCount(r.dropped)) return fail('partial', { repaired: r.state, dropped: r.dropped });
  return { state: r.state, migratedFrom };
}
const boot = load();
let S = boot.state;
let _idx = null;
const ui = { tab: 'today', range: '1Y', detail: null, shown: 30, open: null, flash: null, flashBackup: false, recovery: boot.recovery || null, snaps: null };
let holdSaves = false, snapsOk = null;      // snapsOk: null until known, then whether earlier versions can be kept

function save() {
  if (ui.recovery) return;                  // the recovery screen decides what happens to the saved data
  if (holdSaves) return;                    // a copy is being taken first; saved right after
  const next = JSON.stringify(S);
  let prev = null;
  try { prev = localStorage.getItem(KEY); } catch (e) { /* blocked: setItem reports it */ }
  if (prev === next) return;
  dailySnapshot(prev);
  try { localStorage.setItem(KEY, next); } catch (e) { alert('Could not save: storage is full or blocked.'); }
}
function commit() { _idx = null; save(); }

/* ---------- earlier versions ---------- */
const countSessions = raw => { try { return JSON.parse(raw).sessions.length; } catch (e) { return 0; } };
function keepSnapshot(kind, reason, raw) {
  return Snapshots.add({ kind, reason, data: raw, sessions: countSessions(raw), at: Date.now() }).then(id => { refreshSnaps(); return id; });
}
/** On the first change of each day, keep the data as it was before it. Changes to the workout in progress alone don't count. */
function dailySnapshot(prev) {
  if (!prev || snapsOk === false) return;
  const day = today();
  if (readMeta().snapDay === day) return;
  let p;
  try { p = JSON.parse(prev); } catch (e) { return; }
  if (JSON.stringify({ ...p, draft: null }) === JSON.stringify({ ...S, draft: null })) return;
  writeMeta({ snapDay: day });
  keepSnapshot('auto', 'Daily copy', prev);
}
/** Keeps the saved data before something replaces it. Resolves once the copy is stored, or couldn't be. */
async function snapshotNow(reason) {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { /* blocked */ }
  if (raw === null) return null;
  writeMeta({ snapDay: today() });
  return keepSnapshot('event', reason, raw);
}
async function refreshSnaps() {
  const list = await Snapshots.list();
  if (list === null) snapsOk = false;
  ui.snaps = list || [];
  const el = $('#snaplist'), n = $('#snapcount');
  if (el) el.innerHTML = snapsHtml();
  if (n) n.textContent = ui.snaps.length ? `(${ui.snaps.length})` : '';
}

/** Replaces all data (restore), keeping a copy of what was there. Leaves the recovery screen if it was showing. */
async function replaceAll(state, reason) {
  if (ui.recovery) { if (!leaveRecovery()) return false; }
  else await snapshotNow(reason);
  S = state; ui.open = null; ui.detail = null; ui.flash = null; ui.flashBackup = false;
  commit();
  return true;
}
function leaveRecovery() {
  if (!rescued(ui.recovery.raw) && !confirm('There was no room to keep a copy of the unreadable data on this device. To keep it, press Cancel and use Download first. Press OK to continue without it.')) return false;
  ui.recovery = null;
  return true;
}

/* ---------- backups ---------- */
const NOT_GYMLOG = "This file isn't a Gymlog backup, so nothing was changed.";
/** A parsed backup as clean current-version data, or why it can't be used. */
function readBackup(obj) {
  const kind = GymlogData.fileKind(obj);
  if (kind === 'newer') return { ok: false, message: 'This backup was made by a newer version of Gymlog. Reload the app to update it, then try again.' };
  if (kind !== 'backup') return { ok: false, message: NOT_GYMLOG };
  let o = obj;
  try { if (o.v < GymlogData.VERSION) o = GymlogData.migrate(o); } catch (e) { return { ok: false, message: NOT_GYMLOG }; }
  const r = GymlogData.normalize(o, fresh());
  return r.ok ? { ok: true, state: r.state, dropped: r.dropped } : { ok: false, message: NOT_GYMLOG };
}
const leftOut = dropped => { const n = GymlogData.droppedCount(dropped); return n ? ` ${GymlogData.describeDropped(dropped)} couldn't be read and ${n === 1 ? 'was' : 'were'} left out.` : ''; };
function backupInfo() {
  const m = readMeta(), n = S.sessions.length;
  return { at: m.lastBackupAt || null, since: m.lastBackupAt ? Math.max(0, n - (m.sessionsAtBackup || 0)) : n };
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
function backupLine() {
  const b = backupInfo();
  if (!b.at) return b.since ? `No backup yet · ${plural(b.since, 'session')} not backed up` : 'No backup yet';
  const d = iso(new Date(b.at));
  return `Last backup ${d === today() ? 'today' : fmtDate(d)} · ${b.since ? `${plural(b.since, 'session')} since` : 'nothing new since'}`;
}
/** After a workout: suggest a backup when the last one is at least a week old and there's something new. At most once a day. */
function wantsBackupReminder() {
  const b = backupInfo(), t = today();
  if (!b.since || readMeta().reminderDay === t) return false;
  const first = idx().sorted[0], since = b.at ? iso(new Date(b.at)) : first ? first.date : t;
  return dayDiff(since, t) >= 7;
}
function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- storage status ---------- */
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
let storageState = null, installEvt = null;
async function checkStorage() {
  let kept = false;
  try { if (navigator.storage && navigator.storage.persisted) kept = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch (e) { /* unsupported */ }
  storageState = kept ? 'protected' : isIOS() && isStandalone() ? 'installed' : 'at-risk';
  const el = $('#storage'); if (el) el.innerHTML = storageHtml();
}
function storageHtml() {
  const text = { protected: 'Storage: protected', installed: 'Storage: installed app, not cleared for being unused', 'at-risk': 'Storage: the browser may clear it' }[storageState] || 'Storage: checking…';
  return `<span class="small ${storageState === 'at-risk' ? 'warn' : 'ink2'}">${text}</span>${installEvt ? '<button class="link" data-act="install">Install app</button>' : ''}`;
}

/* ---------- the log, through the pure functions in src/core ---------- */
const exInfo = name => exerciseInfo(S.exercises, name);
function idx() { return _idx || (_idx = indexSessions(S.sessions)); }
const lastDate = () => lastDay(idx());
const bestSet = (info, sets) => bestSetOf(info, sets, S.settings.bar);
const series = name => seriesOf(idx().byEx[name] || [], exInfo(name), S.settings.bar);
const fmtLoad = (info, w, r) => fmtLoadOf(info, w, r, S.settings.bar);
const draftCtx = () => ({ exercises: S.exercises, index: idx(), today: today() });
const mkItem = it => draftItem(it, draftCtx());
const nextPlan = () => nextWorkout(S.plan, idx().sorted);
const makeDraft = pi => makeDraftOf(S.plan[pi], draftCtx());
function getDraft() {
  let d = S.draft;
  if (d && isStaleDraft(d, today())) d = null;
  if (!d && S.plan.length) { d = S.draft = makeDraft(nextPlan()); save(); }
  return d;
}
const weekCounts = n => weekCountsOf(idx().dates, today(), n);
const hardSets = (from, to) => hardSetsOf(S.sessions, S.exercises, from, to);
const bodyStats = () => bodyStatsOf(S.body, today());
const insights = () => insightsOf(S, idx(), today());

/* ---------- charts ---------- */
let detailPts = [];
function lineChart(pts, o) {
  const W = o.w, H = o.h, d = o.detail, pl = d ? 34 : 4, pr = d ? 8 : 6, pt = d ? 8 : 5, pb = d ? 18 : 5;
  if (!pts.length) return `<div class="empty" style="height:${H}px">No sessions in this range</div>`;
  const t0 = toDate(o.from).getTime(), t1 = Math.max(toDate(o.to).getTime(), t0 + 864e5);
  let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  if (hi === lo) { hi += 1; lo -= 1; }
  const m = (hi - lo) * 0.1; lo -= m; hi += m;
  const X = p => pl + (toDate(p.date).getTime() - t0) / (t1 - t0) * (W - pl - pr), Y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  const xy = pts.map(p => ({ x: X(p), y: Y(p.v), p }));
  const path = xy.map((q, i) => (i ? 'L' : 'M') + q.x.toFixed(1) + ' ' + q.y.toFixed(1)).join('');
  const end = xy[xy.length - 1];
  let g = '';
  if (d) {
    detailPts = xy;
    for (const v of [lo + m, (lo + hi) / 2, hi - m]) g += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${pl - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${o.fmt(v)}</text>`;
    g += `<text x="${pl}" y="${H - 4}">${fmtDate(o.from, true)}</text><text x="${W - pr}" y="${H - 4}" text-anchor="end">${fmtDate(o.to, true)}</text>`;
    g += `<line class="xh" id="xh" y1="${pt}" y2="${H - pb}" x1="-9" x2="-9"/>`;
  }
  return `<svg ${d ? 'class="detail" ' : ''}width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'trend')}">${g}<path class="line" d="${path}"/>` +
    (xy.length === 1 || d ? '' : '') + `<circle class="dot" ${d ? 'id="xd" ' : ''}cx="${end.x.toFixed(1)}" cy="${end.y.toFixed(1)}" r="4"/></svg>`;
}
function rangeFrom() { const t = today(); return ui.range === '3M' ? addDays(t, -91) : ui.range === '1Y' ? addDays(t, -365) : null; }
function weeksChart(wk, W) {
  const H = 78, pt = 6, pb = 16, G = 46, step = (W - G) / wk.length, bw = Math.min(18, step - 4), max = Math.max(5, ...wk.map(w => w.n));
  const Y = n => pt + (1 - n / max) * (H - pt - pb);
  let g = `<line class="ref" x1="0" x2="${W - G + 4}" y1="${Y(3)}" y2="${Y(3)}"/><text x="${W}" y="${Y(3) + 3}" text-anchor="end">floor 3</text>`;
  wk.forEach((w, i) => {
    const x = i * step + (step - bw) / 2, h = Math.max(w.n ? 3 : 0, H - pb - Y(w.n)), lastBar = i === wk.length - 1;
    g += `<rect class="bar${lastBar ? '' : ' dim'}" data-tip="Week of ${fmtDate(w.start)}: ${w.n} session${w.n === 1 ? '' : 's'}" x="${x.toFixed(1)}" y="${(H - pb - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, h / 2)}"/>`;
    g += `<rect data-tip="Week of ${fmtDate(w.start)}: ${w.n} session${w.n === 1 ? '' : 's'}" x="${(i * step).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H - pb}" fill="transparent"/>`;
  });
  g += `<line class="grid" x1="0" x2="${W - G + 4}" y1="${H - pb}" y2="${H - pb}"/><text x="2" y="${H - 4}">${fmtDate(wk[0].start)}</text><text x="${W - G}" y="${H - 4}" text-anchor="end">this week</text>`;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sessions per week, last ${wk.length} weeks">${g}</svg>`;
}

/* ---------- views ---------- */
const view = $('#view');
const innerW = () => Math.min(560, document.documentElement.clientWidth) - 24 - 26;   // main padding + card padding/border

function exOptions(sel) {
  const by = {};
  for (const [n, e] of Object.entries(S.exercises)) (by[e.muscle] = by[e.muscle] || []).push(n);
  return MUSCLES.filter(m => by[m]).map(m => `<optgroup label="${esc(m)}">${by[m].sort().map(n => `<option${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
}
function stepper(f, v, ph) {
  return `<div class="stp"><button data-act="step" data-f="${f}" data-d="-1" aria-label="Less">−</button><input data-inp="${f}" inputmode="decimal" value="${v == null ? '' : esc(v)}" placeholder="${ph}" aria-label="${ph}"><button data-act="step" data-f="${f}" data-d="1" aria-label="More">+</button></div>`;
}
function itemHtml(it, i) {
  const info = exInfo(it.ex), h = idx().byEx[it.ex] || [], last = h[h.length - 1], t = info.type === 'time';
  return `<section class="card ex" data-i="${i}">
    <div class="exh"><h2>${esc(it.ex)}</h2><button class="icon" data-act="exmenu" aria-label="Change exercise">⋯</button></div>
    <p class="hint">${last ? `Last ${fmtDate(last.date)}: ${esc(fmtSets(info, last.sets))}` : 'Not logged before'}${UNIT[info.type] ? ` · ${UNIT[info.type]}` : ''}</p>
    <p class="goal">${esc(it.note || '')} ${esc(it.min)}–${esc(it.max)} ${t ? 'seconds' : 'reps'}.</p>
    ${it.sets.map((s, j) => `<div class="set${s.done ? ' done' : ''}" data-s="${j}"><span class="n">${j + 1}</span>${t ? '' : stepper('w', s.w, 'kg') + '<span class="x">×</span>'}${stepper('r', s.r, t ? 'sec' : 'reps')}<button class="check" data-act="done" aria-label="Set ${j + 1} done" aria-pressed="${s.done}">✓</button></div>`).join('')}
    <div class="between"><button class="link" data-act="addset">+ Add set</button>${it.sets.length > 1 ? '<button class="link muted" data-act="rmset">Remove last set</button>' : ''}</div>
  </section>`;
}
function renderToday() {
  const d = getDraft(), last = lastDate(), gap = last ? dayDiff(last, today()) : null;
  let h = `<h1>${d && d.editId ? 'Edit session' : 'Today'}</h1><p class="sub">${last ? `Last session ${fmtDate(last)}${gap === 0 ? ', today' : gap === 1 ? ', yesterday' : `, ${gap} days ago`}` : 'No sessions yet'}</p>`;
  if (ui.flash) h += `<section class="card flash"><b>Saved.</b> ${esc(ui.flash)}${ui.flashBackup ? `<div class="remind"><span class="small ink2">${esc(backupLine())}.</span><button class="btn" data-act="export">Back up now</button></div>` : ''}</section>`;
  if (!d) { view.innerHTML = h + '<p class="empty">Add a workout in Plan to get started.</p>'; return; }
  const names = S.plan.map(p => p.name);
  if (!names.includes(d.name)) names.unshift(d.name);
  h += `<div class="row"><select data-chg="workout" aria-label="Workout">${names.map(n => `<option${n === d.name ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><input type="date" data-chg="date" value="${esc(d.date)}" max="${today()}" aria-label="Date"></div>`;
  h += d.items.map(itemHtml).join('');
  h += `<button class="ghost" data-act="addex">+ Add exercise</button>
    <div class="finish"><button class="primary" data-act="finish">Finish · <span id="cnt">${doneCount(d)}</span> sets</button><button class="link danger" data-act="discard">${d.editId ? 'Cancel edit' : 'Discard'}</button></div>`;
  view.innerHTML = h;
}

function liftRow(name, from) {
  const info = exInfo(name), all = series(name), pts = from ? all.filter(p => p.date >= from) : all;
  if (!all.length) return `<div class="lift"><div class="meta"><div class="name">${esc(name)}</div><div class="small muted">Not logged yet</div></div></div>`;
  const cur = all[all.length - 1], sure = all.filter(p => !p.est), best = (sure.length ? sure : all).reduce((a, p) => p.v > a.v ? p : a), tr = trend(all);
  const chip = tr == null ? '' : Math.abs(tr) < 1.5 ? '<span class="chip flat">▬ flat</span>' : tr > 0 ? `<span class="chip up">▲ ${tr.toFixed(0)}%</span>` : `<span class="chip down">▼ ${Math.abs(tr).toFixed(0)}%</span>`;
  return `<button class="lift" data-act="detail" data-ex="${esc(name)}"><div class="meta"><div class="name">${esc(name)}</div>
    <div class="small ink2">${esc(fmtLoad(info, cur.w, cur.r))} · ${fmtDate(cur.date)}</div>
    <div class="small muted">Best ${esc(fmtVal(info, best.v))}, ${MON[toDate(best.date).getMonth()]} ${toDate(best.date).getFullYear()}</div></div>
    ${lineChart(pts, { w: 84, h: 38, from: from || all[0].date, to: today(), label: name + ' trend' })}
    <div class="val">${esc(fmtVal(info, cur.v))}<br>${chip}</div></button>`;
}
function detailHtml(name, from) {
  const info = exInfo(name), all = series(name), pts = from ? all.filter(p => p.date >= from) : all;
  return `<div class="between" style="margin-top:12px"><b>${esc(name)}</b><span class="small muted">${valLabel(info)}</span></div>
    <p class="tip" id="tip">${pts.length ? 'Drag across the chart to read a session.' : ''}</p>
    ${lineChart(pts, { w: innerW(), h: 150, detail: true, from: from || (all[0] ? all[0].date : today()), to: today(), fmt: v => info.type === 'plates' ? v.toFixed(1) : Math.round(v), label: name })}`;
}
function renderProgress() {
  const t = today(), from = rangeFrom(), W = innerW();
  const wk = weekCounts(12), avg4 = wk.slice(7, 11).reduce((a, w) => a + w.n, 0) / 4, thisWk = wk[11].n;
  const s7 = hardSets(addDays(t, -6), t), s28 = hardSets(addDays(t, -27), t), b = bodyStats(), te = S.body.find(x => x.date === t) || {};
  const keys = S.settings.key.filter(k => S.exercises[k]);
  const dl = v => v == null ? '' : `${v > 0 ? '+' : ''}${v} in 4 wks`;
  let h = `<h1>Progress</h1><p class="sub">${idx().dates.length} training days logged</p>
  <section class="card"><h3>Do this next</h3>${insights().map((x, i) => `<div class="todo"><i>${i + 1}</i><div><b>${esc(x.t)}</b><div class="small ink2">${esc(x.d)}</div></div></div>`).join('')}</section>

  <section class="card"><h3>Consistency</h3>
    <div class="between"><div><span class="big">${thisWk}</span> <span class="ink2">of ${S.settings.target} this week</span></div><div class="small ink2">${avg4.toFixed(1)} a week, last 4 full weeks</div></div>
    <p class="tip" id="wtip">Tap a bar for that week.</p>${weeksChart(wk, W)}</section>

  <section class="card"><div class="between"><h3>Strength</h3><div class="seg">${['3M', '1Y', 'All'].map(r => `<button data-act="range" data-r="${r}" aria-pressed="${ui.range === r}">${r}</button>`).join('')}</div></div>
    ${keys.map(k => liftRow(k, from)).join('')}
    ${ui.detail ? detailHtml(ui.detail, from) : ''}
    <label class="f" style="margin-top:12px">Any other exercise<select data-chg="detail"><option value="">Choose…</option>${exOptions(ui.detail)}</select></label></section>

  <section class="card"><h3>Hard sets, last 7 days</h3>
    ${VOLUME_ROWS.map(m => { const n = s7[m] || 0, a = (s28[m] || 0) / 4; return `<div class="vol"><span>${m === 'Hamstrings & glutes' ? 'Hams & glutes' : m}</span><div class="track"><div class="fill" style="width:${clamp(n / 20 * 100, 0, 100)}%"></div><div class="mark" style="left:${SET_TARGET / 20 * 100}%"></div></div><span class="n"><b>${n}</b> <span class="muted small">avg ${a.toFixed(0)}</span></span></div>`; }).join('')}
    <p class="small muted" style="margin-top:6px">Line marks ${SET_TARGET} sets, the weekly target per muscle. Avg is the last 4 weeks.</p></section>

  <section class="card"><h3>Body</h3>
    <div class="stats"><div><b>${b.weight != null ? esc(b.weight) : '–'}</b><span>kg ${dl(b.dW)}</span></div><div><b>${b.waist != null ? esc(b.waist) : '–'}</b><span>cm waist ${dl(b.dWaist)}</span></div><div><b>${b.protein}/7</b><span>protein days</span></div></div>
    ${b.weights.length > 1 ? lineChart(b.weights.map(x => ({ date: x.date, v: x.weight })), { w: W, h: 44, from: b.weights[0].date, to: t, label: 'Bodyweight trend' }) : ''}
    <div class="row" style="margin-top:8px"><label class="f">Weight (kg)<input id="bw" inputmode="decimal" type="text" value="${te.weight != null ? esc(te.weight) : ''}"></label><label class="f">Waist (cm)<input id="bwaist" inputmode="decimal" type="text" value="${te.waist != null ? esc(te.waist) : ''}"></label></div>
    <label class="toggle"><input type="checkbox" id="bprot"${te.protein ? ' checked' : ''}> Hit ${esc(S.settings.protein)} g protein today</label>
    <button class="btn" data-act="savebody" style="width:100%">Save today</button></section>`;
  view.innerHTML = h;
}

function renderHistory() {
  const ss = [...idx().sorted].reverse();
  let h = `<h1>History</h1><p class="sub">${ss.length} sessions${ss.length ? `, since ${fmtDate(ss[ss.length - 1].date, true)}` : ''}</p>`;
  if (!ss.length) h += '<p class="empty">Nothing yet. Import your old logs in Plan → Backup.</p>';
  let month = '';
  for (const s of ss.slice(0, ui.shown)) {
    const d = toDate(s.date), m = `${MON[d.getMonth()]} ${d.getFullYear()}`;
    if (m !== month) { if (month) h += '</section>'; h += `<h3 class="month">${m}</h3><section class="card">`; month = m; }
    const nsets = s.entries.reduce((a, e) => a + e.sets.length, 0), open = ui.open === s.id;
    h += `<button class="sess" data-act="open" data-id="${esc(s.id)}"><div class="between"><span class="d">${s.approx ? '≈ ' : ''}${d.getDate()} ${MON[d.getMonth()]} · ${esc(s.name)}</span><span class="small muted">${nsets} sets</span></div></button>`;
    if (open) {
      h += s.entries.map(e => `<div class="entry"><b>${esc(e.ex)}</b> <span>${esc(fmtSets(exInfo(e.ex), e.sets))}</span>${e.raw ? `<div class="raw">as logged: ${esc(e.raw)}</div>` : ''}</div>`).join('') || '<div class="entry muted">No exercises recorded.</div>';
      h += `<div class="between"><button class="link" data-act="edit" data-id="${esc(s.id)}">Edit</button><button class="link danger" data-act="del" data-id="${esc(s.id)}">Delete</button></div>`;
    }
  }
  if (month) h += '</section>';
  if (ss.length > ui.shown) h += `<button class="ghost" data-act="more">Show older</button>`;
  view.innerHTML = h;
}

function renderPlan() {
  let h = `<h1>Plan</h1><p class="sub">Four days, rotating. Keep the exercises fixed for 12 weeks.</p>`;
  S.plan.forEach((p, pi) => {
    h += `<section class="card" data-p="${pi}"><div class="between"><h2>${esc(p.name)}</h2><button class="link danger" data-act="rmworkout">Remove</button></div>
      <div class="pl"><span></span><span class="hd">sets</span><span class="hd">from</span><span class="hd">to</span><span></span></div>
      ${p.items.map((it, k) => `<div class="pl" data-k="${k}"><span>${esc(it.ex)}</span>${['sets', 'min', 'max'].map(f => `<input type="text" inputmode="numeric" data-chg="plan" data-f="${f}" value="${esc(it[f])}" aria-label="${f}">`).join('')}<button class="icon" data-act="rmitem" aria-label="Remove">×</button></div>`).join('')}
      <button class="link" data-act="additem">+ Add exercise</button></section>`;
  });
  h += `<button class="ghost" data-act="addworkout">+ Add workout</button>
  <section class="card"><h3>Settings</h3><div class="row">
    <label class="f">Bar (kg)<input type="text" inputmode="decimal" data-chg="setting" data-f="bar" value="${esc(S.settings.bar)}"></label>
    <label class="f">Sessions / week<input type="text" inputmode="numeric" data-chg="setting" data-f="target" value="${esc(S.settings.target)}"></label>
    <label class="f">Protein (g)<input type="text" inputmode="numeric" data-chg="setting" data-f="protein" value="${esc(S.settings.protein)}"></label></div></section>
  <section class="card" id="backup"><h3>Backup</h3><p class="small ink2" style="margin-bottom:10px">Everything is stored on this phone only. Export a backup now and then; import brings in a backup or your converted old logs (history.json).</p>
    <p class="status" id="backupline">${esc(backupLine())}</p>
    <p class="status" id="storage">${storageHtml()}</p>
    ${isIOS() && !isStandalone() ? iosHint() : ''}
    <div class="row"><button class="btn" data-act="export">Export</button><button class="btn" data-act="import">Import</button></div>
    ${snapsBox()}
    ${rescueHtml()}
    <button class="link danger" data-act="reset" style="margin-top:8px">Erase all data</button></section>`;
  view.innerHTML = h;
}

const capitalize = t => t.charAt(0).toUpperCase() + t.slice(1);
const fmtStamp = ms => { const d = new Date(ms); return `${fmtDate(iso(d))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function iosHint() {
  return `<div class="hint-box"><p class="small">On iPhone and iPad, Safari deletes a site's data after 7 days of using Safari without visiting it. To keep your log, add Gymlog to your Home Screen: tap Share, then Add to Home Screen.</p>
    <p class="small ink2">The Home Screen app starts empty, so export a backup here first and import it there.</p></div>`;
}
function snapsBox() {
  return `<details class="snaps"><summary>Earlier versions <span class="muted" id="snapcount">${ui.snaps && ui.snaps.length ? `(${ui.snaps.length})` : ''}</span></summary><div id="snaplist">${snapsHtml()}</div></details>`;
}
function snapsHtml() {
  if (snapsOk === false) return '<p class="small muted">Earlier versions can\'t be kept in this browser, so export a backup regularly.</p>';
  if (!ui.snaps) return '<p class="small muted">Loading…</p>';
  if (!ui.snaps.length) return '<p class="small muted">A copy is kept each day you make changes, and before every restore, import or erase.</p>';
  return ui.snaps.map(s => `<div class="snap"><div><b>${fmtStamp(s.at)}</b><div class="small muted">${esc(s.reason)} · ${plural(s.sessions, 'session')}</div></div><button class="btn" data-act="snaprestore" data-id="${s.id}">Restore</button></div>`).join('');
}
function rescueHtml() {
  const keys = rescueKeys();
  if (!keys.length) return '';
  return `<div class="rescue"><p class="small ink2">Data that couldn't be read, kept untouched:</p>${keys.map(k => `<div class="snap"><span class="small">${fmtStamp(Number(k.slice(RESCUE.length)))}</span><span><button class="link" data-act="rescuedl" data-k="${esc(k)}">Download</button><button class="link danger" data-act="rescuerm" data-k="${esc(k)}">Delete</button></span></div>`).join('')}</div>`;
}
function renderRecovery() {
  const r = ui.recovery;
  if (r.kind === 'newer') {
    view.innerHTML = `<section id="recovery"><h1>Saved by a newer version of Gymlog</h1>
      <p class="sub">Your data is safe and hasn't been changed.</p>
      <section class="card"><p>It was saved by version ${esc(r.version)} of the app, and this copy only understands version ${GymlogData.VERSION}. Reload to get the newer app.</p></section>
      <button class="primary" data-act="rcreload">Reload</button>
      <button class="btn wide" data-act="rcdownload">Download the saved data</button></section>`;
    return;
  }
  const partial = r.kind === 'partial';
  view.innerHTML = `<section id="recovery"><h1>${partial ? 'Some of your saved data can\'t be read' : 'Your saved data can\'t be read'}</h1>
    <p class="sub">Nothing has been changed, and a copy is kept on this device.</p>
    <section class="card"><p>${partial ? `${esc(capitalize(GymlogData.describeDropped(r.dropped)))} can't be read. Everything else is fine.` : 'The saved data is damaged or isn\'t Gymlog data.'} Choose what to do.</p></section>
    ${partial ? `<button class="primary" data-act="rckeep">Continue with what can be read</button><p class="small muted center">${plural(r.repaired.sessions.length, 'session')}. The unreadable part stays in the kept copy.</p>` : ''}
    <button class="btn wide" data-act="rcdownload">Download the saved data</button>
    <button class="btn wide" data-act="import">Restore a backup file</button>
    <section class="card"><h3>Earlier versions</h3><div id="snaplist">${snapsHtml()}</div></section>
    <button class="link danger" data-act="rcfresh">Start fresh</button></section>`;
}

const VIEWS = { today: renderToday, progress: renderProgress, history: renderHistory, plan: renderPlan };
function render() {
  document.body.classList.toggle('recovering', !!ui.recovery);
  if (ui.recovery) { renderRecovery(); return; }
  VIEWS[ui.tab]();
  for (const b of document.querySelectorAll('#tabs button')) b.toggleAttribute('aria-current', false), b.dataset.tab === ui.tab && b.setAttribute('aria-current', 'page');
}

/* ---------- dialog: pick or create an exercise ---------- */
const dlg = $('#dlg');
let dlgDone = null;
function pickExercise(title, extra, done) {
  dlgDone = done;
  dlg.innerHTML = `<h2>${esc(title)}</h2>
    <label class="f">Exercise<select id="dx"><option value="">New exercise…</option>${exOptions()}</select></label>
    <div id="dnew"><label class="f">Name<input type="text" id="dn" autocomplete="off"></label>
      <div class="row"><label class="f">Muscle<select id="dm">${MUSCLES.map(m => `<option>${m}</option>`).join('')}</select></label>
      <label class="f">Logged as<select id="dt">${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}"${k === 'kg' ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div></div>
    <div class="row"><button class="btn" data-act="dcancel">Cancel</button><button class="primary" data-act="dok" style="height:44px">OK</button></div>${extra || ''}`;
  $('#dx').onchange = e => { $('#dnew').hidden = !!e.target.value; };
  dlg.showModal();
}
function dialogResult() {
  let name = $('#dx').value;
  if (!name) {
    name = $('#dn').value.trim();
    if (!name) return null;
    if (!S.exercises[name]) S.exercises[name] = { muscle: $('#dm').value, type: $('#dt').value };
  }
  return name;
}

/* ---------- actions ---------- */
const where = el => { const c = el.closest('[data-i]'), s = el.closest('[data-s]'); return { i: c ? +c.dataset.i : -1, s: s ? +s.dataset.s : -1, card: c, row: s }; };
function setField(el, f, val) {
  const { i, s, card } = where(el), it = S.draft.items[i], st = it.sets[s];
  st[f] = val;
  if (f === 'w') for (let j = s + 1; j < it.sets.length; j++) if (!it.sets[j].done) {      // straight sets: later sets follow
    it.sets[j].w = val;
    const inp = $(`[data-s="${j}"] [data-inp="w"]`, card); if (inp) inp.value = val == null ? '' : val;
  }
  save();
}
const ACT = {
  tab(b) { ui.tab = b.dataset.tab; ui.flash = null; render(); window.scrollTo(0, 0); },
  step(b) {
    const { i, s, row } = where(b), it = S.draft.items[i], info = exInfo(it.ex), f = b.dataset.f;
    const inc = f === 'w' ? (info.inc || 1) : info.type === 'time' ? 5 : 1;
    const v = Math.max(0, num((it.sets[s][f] || 0) + (+b.dataset.d) * inc));
    $(`[data-inp="${f}"]`, row).value = v;
    setField(b, f, v);
  },
  done(b) {
    const { i, s, row } = where(b), st = S.draft.items[i].sets[s];
    if (!st.done && (st.w == null || !(st.r > 0))) { alert('Enter the weight and reps first.'); return; }
    st.done = !st.done; save();
    row.classList.toggle('done', st.done); b.setAttribute('aria-pressed', st.done);
    $('#cnt').textContent = doneCount(S.draft);
  },
  addset(b) { const it = S.draft.items[where(b).i], l = it.sets[it.sets.length - 1]; it.sets.push({ w: l ? l.w : null, r: l ? l.r : it.min, done: false }); save(); render(); },
  rmset(b) { S.draft.items[where(b).i].sets.pop(); save(); render(); },
  exmenu(b) {
    const i = where(b).i;
    pickExercise('Swap exercise', '<button class="link danger" data-act="rmex" style="margin-top:10px">Remove from today</button>', name => {
      const old = S.draft.items[i];
      S.draft.items[i] = mkItem({ ex: name, sets: old.sets.length, min: old.min, max: old.max });
    });
    dlg.dataset.i = i;
  },
  rmex() { S.draft.items.splice(+dlg.dataset.i, 1); save(); dlg.close(); render(); },
  addex() { pickExercise('Add exercise', '', name => S.draft.items.push(mkItem({ ex: name, sets: 3, min: 8, max: 12 }))); },
  dcancel() { dlg.close(); },
  dok() { const name = dialogResult(); if (!name) return; dlgDone(name); commit(); dlg.close(); render(); },
  finish() {
    const d = S.draft, entries = d.items.map(it => ({ ex: it.ex, sets: it.sets.filter(s => s.done).map(s => [num(s.w || 0), num(s.r)]) })).filter(e => e.sets.length);
    if (!entries.length) { alert('Tick at least one set first.'); return; }
    const prs = [];
    for (const e of entries) {
      const info = exInfo(e.ex), prev = series(e.ex).filter(p => !d.editId || p.date < d.date), b = bestSet(info, e.sets);
      if (b && prev.length && b.v > Math.max(...prev.map(p => p.v))) prs.push(`${e.ex} ${fmtLoad(info, b.w, b.r)}`);
    }
    const sess = { id: d.editId || 's' + Date.now(), date: d.date, name: d.name, entries };
    S.sessions = S.sessions.filter(s => s.id !== sess.id).concat(sess);
    S.draft = null; commit();
    const n = entries.reduce((a, e) => a + e.sets.length, 0);
    ui.flash = `${n} sets on ${fmtDate(sess.date)}.` + (prs.length ? ` Best ever: ${prs.join('; ')}.` : '') + (S.plan.length ? ` Next up: ${S.plan[nextPlan()].name}.` : '');
    ui.flashBackup = wantsBackupReminder();
    if (ui.flashBackup) writeMeta({ reminderDay: today() });
    render(); window.scrollTo(0, 0);
  },
  discard() { if (!doneCount(S.draft) || confirm('Discard this workout?')) { S.draft = null; save(); render(); } },
  range(b) { ui.range = b.dataset.r; render(); },
  detail(b) { ui.detail = ui.detail === b.dataset.ex ? null : b.dataset.ex; render(); },
  savebody() {
    const t = today(), f = id => { const v = parseFloat($(id).value.replace(',', '.')); return isFinite(v) && v > 0 ? num(v) : null; };
    const e = { date: t, weight: f('#bw'), waist: f('#bwaist'), protein: $('#bprot').checked };
    S.body = S.body.filter(x => x.date !== t).concat(e); save(); render();
  },
  open(b) { ui.open = ui.open === b.dataset.id ? null : b.dataset.id; render(); },
  more() { ui.shown += 60; render(); },
  del(b) {
    const i = S.sessions.findIndex(s => s.id === b.dataset.id); if (i < 0) return;
    const [gone] = S.sessions.splice(i, 1);
    ui.open = null; commit(); render();
    toast(`Deleted ${fmtDate(gone.date)} · ${gone.name}`, 'Undo', () => {
      if (S.sessions.some(s => s.id === gone.id)) return;
      S.sessions.splice(Math.min(i, S.sessions.length), 0, gone); commit(); render();
    });
  },
  edit(b) {
    if (S.draft && doneCount(S.draft) && !confirm('This replaces the workout you have in progress. Continue?')) return;
    const s = S.sessions.find(x => x.id === b.dataset.id);
    S.draft = { editId: s.id, made: today(), date: s.date, name: s.name, items: s.entries.map(e => ({ ex: e.ex, min: 1, max: 99, note: '', sets: e.sets.map(([w, r]) => ({ w, r, done: true })) })) };
    save(); ui.tab = 'today'; render(); window.scrollTo(0, 0);
  },
  additem(b) { const pi = +b.closest('[data-p]').dataset.p; pickExercise('Add to ' + S.plan[pi].name, '', name => S.plan[pi].items.push(P(name, 3, 8, 12))); },
  rmitem(b) { S.plan[+b.closest('[data-p]').dataset.p].items.splice(+b.closest('[data-k]').dataset.k, 1); S.draft = S.draft && doneCount(S.draft) ? S.draft : null; save(); render(); },
  addworkout() { const n = prompt('Workout name'); if (n && n.trim()) { S.plan.push({ name: n.trim(), items: [] }); save(); render(); } },
  rmworkout(b) { const pi = +b.closest('[data-p]').dataset.p; if (confirm(`Remove ${S.plan[pi].name} from the plan?`)) { S.plan.splice(pi, 1); S.draft = S.draft && doneCount(S.draft) ? S.draft : null; save(); render(); } },
  async export() {
    const name = `gymlog-backup-${today()}.json`, text = JSON.stringify({ app: 'gymlog', exportedAt: new Date().toISOString(), ...S });
    let shared = false;
    try {
      const file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); shared = true; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    if (!shared) download(name, text);
    writeMeta({ lastBackupAt: Date.now(), sessionsAtBackup: S.sessions.length });
    ui.flashBackup = false; render();
  },
  import() { $('#file').click(); },
  async reset() {
    if (!confirm('Erase every session, body entry and plan change on this device?')) return;
    if (!confirm(snapsOk ? 'Erase now? You can bring it back from Earlier versions on this page.' : 'This cannot be undone. Erase?')) return;
    await snapshotNow('Before erasing');
    S = fresh(); ui.flash = null; ui.flashBackup = false; commit(); render();
  },
  async snaprestore(b) {
    const snap = await Snapshots.get(+b.dataset.id);
    if (!snap) { alert('That copy is no longer there.'); refreshSnaps(); return; }
    let obj = null;
    try { obj = JSON.parse(snap.data); } catch (e) { /* reported below */ }
    const r = readBackup(obj);
    if (!r.ok) { alert(r.message === NOT_GYMLOG ? 'That copy can\'t be read, so nothing was changed.' : r.message); return; }
    if (!ui.recovery && !confirm(`Replace your data with the copy from ${fmtStamp(snap.at)} (${plural(r.state.sessions.length, 'session')})? Your current data is kept under Earlier versions first.`)) return;
    if (await replaceAll(r.state, 'Before restoring an earlier version')) { render(); toast(`Restored the copy from ${fmtStamp(snap.at)}.` + leftOut(r.dropped)); }
  },
  rescuedl(b) {
    const k = b.dataset.k, raw = localStorage.getItem(k); if (raw === null) return;
    let json = true; try { JSON.parse(raw); } catch (e) { json = false; }
    download(`gymlog-unreadable-${iso(new Date(Number(k.slice(RESCUE.length))))}.${json ? 'json' : 'txt'}`, raw, json ? 'application/json' : 'text/plain');
  },
  rescuerm(b) { if (confirm('Delete this copy of the unreadable data? It can\'t be brought back.')) { localStorage.removeItem(b.dataset.k); render(); } },
  rcreload() {
    const done = () => location.reload();
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(r => r && r.update()).then(done, done);
    else done();
  },
  rcdownload() {
    const r = ui.recovery; let json = true; try { JSON.parse(r.raw); } catch (e) { json = false; }
    download(`gymlog-saved-data-${today()}.${json ? 'json' : 'txt'}`, r.raw, json ? 'application/json' : 'text/plain');
  },
  rckeep() { const st = ui.recovery.repaired; if (!leaveRecovery()) return; S = st; commit(); render(); },
  rcfresh() {
    if (!confirm('Start with an empty log? The unreadable data stays in the kept copy, which you can download later from Plan → Backup.')) return;
    if (!confirm('Start fresh now?')) return;
    if (!leaveRecovery()) return;
    S = fresh(); commit(); render();
  },
  async install() {
    const e = installEvt; if (!e) return;
    installEvt = null; e.prompt();
    try { await e.userChoice; } catch (err) { /* dismissed */ }
    checkStorage();
  },
  toastact() { const a = toastAction; hideToast(); if (a) a(); },
};

/* ---------- toast: a short message with an optional action, e.g. Undo ---------- */
let toastTimer = null, toastAction = null;
function toast(text, label, action, ms = 8000) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${label ? `<button data-act="toastact">${esc(label)}</button>` : ''}`;
  el.hidden = false; toastAction = action || null;
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, label ? ms : 4000);
}
function hideToast() { $('#toast').hidden = true; toastAction = null; }
/**
 * Brings in a parsed file: a backup replaces everything (after keeping a copy), a history file adds the sessions it doesn't already have.
 * Resolves to a message for the person, or null if they cancelled. Throws with a plain message for files it can't use.
 */
async function importData(obj) {
  if (GymlogData.fileKind(obj) === 'history') {
    const h = GymlogData.cleanHistory(obj.sessions, S.sessions.map(s => s.id)), ex = GymlogData.cleanExerciseMap(obj.exercises);
    if (ui.recovery) { if (!leaveRecovery()) return null; } else await snapshotNow('Before importing');
    S.sessions.push(...h.sessions);
    for (const [name, e] of Object.entries(ex.exercises)) if (!S.exercises[name]) S.exercises[name] = e;
    S.draft = S.draft && doneCount(S.draft) ? S.draft : null;
    commit();
    return `Imported ${plural(h.sessions.length, 'session')}.` + leftOut({ ...h.dropped, ...ex.dropped });
  }
  const r = readBackup(obj);
  if (!r.ok) throw new Error(r.message);
  const n = r.state.sessions.length;
  if (!ui.recovery && S.sessions.length && !confirm(`Replace everything on this device with the backup (${plural(n, 'session')})? Your current data is kept under Earlier versions first.`)) return null;
  if (!(await replaceAll(r.state, 'Before restoring a backup'))) return null;
  return `Restored ${plural(n, 'session')}.` + leftOut(r.dropped);
}
const CHG = {
  workout(el) {
    if (doneCount(S.draft) && !confirm('Switch workout and lose the sets ticked so far?')) { render(); return; }
    const pi = S.plan.findIndex(p => p.name === el.value); if (pi < 0) return;
    const date = S.draft.date, dateSet = S.draft.dateSet; S.draft = makeDraft(pi); S.draft.date = date; S.draft.dateSet = dateSet; save(); render();
  },
  date(el) { if (el.value) { S.draft.date = el.value; S.draft.dateSet = el.value !== today(); save(); } },
  detail(el) { ui.detail = el.value || null; render(); },
  plan(el) {
    const it = S.plan[+el.closest('[data-p]').dataset.p].items[+el.closest('[data-k]').dataset.k], v = parseInt(el.value, 10);
    if (v > 0) { it[el.dataset.f] = v; if (it.min > it.max) it.max = it.min; if (S.draft && !doneCount(S.draft)) S.draft = null; save(); }
    render();
  },
  setting(el) { const v = parseFloat(el.value); if (v > 0) { S.settings[el.dataset.f] = v; commit(); } render(); },
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) { ACT[b.dataset.act](b); return; }
  const tip = e.target.closest('[data-tip]'); if (tip && $('#wtip')) $('#wtip').textContent = tip.dataset.tip;
});
document.addEventListener('change', e => { const el = e.target.closest('[data-chg]'); if (el) CHG[el.dataset.chg](el); });
document.addEventListener('input', e => {
  const el = e.target.closest('[data-inp]'); if (!el) return;
  const v = parseFloat(el.value.replace(',', '.'));
  setField(el, el.dataset.inp, isFinite(v) && v >= 0 ? num(v) : null);
});
document.addEventListener('focusin', e => { if (e.target.matches('[data-inp]')) e.target.select(); });
function probe(e) {                     // crosshair on the detail chart
  const svg = e.target.closest('svg.detail'); if (!svg || !detailPts.length) return;
  const x = e.clientX - svg.getBoundingClientRect().left;
  const q = detailPts.reduce((a, p) => Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a), info = exInfo(ui.detail);
  const xh = $('#xh', svg), xd = $('#xd', svg);
  xh.setAttribute('x1', q.x); xh.setAttribute('x2', q.x); xd.setAttribute('cx', q.x); xd.setAttribute('cy', q.y);
  $('#tip').textContent = `${fmtDate(q.p.date, true)} · ${fmtLoad(info, q.p.w, q.p.r)} · ${fmtVal(info, q.p.v)}`;
}
document.addEventListener('pointermove', probe);
document.addEventListener('pointerdown', probe);
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let obj;
  try { obj = JSON.parse(await f.text()); } catch (err) { alert(NOT_GYMLOG); return; }
  try { const msg = await importData(obj); if (msg) { render(); alert(msg); } } catch (err) { alert(err.message); }
});
window.addEventListener('resize', () => { if (ui.tab === 'progress') render(); });

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; const el = $('#storage'); if (el) el.innerHTML = storageHtml(); });
window.addEventListener('appinstalled', () => { installEvt = null; checkStorage(); });

window.gymlog = { importData, state: () => S, render };     // for debugging from the console
window.Snapshots = Snapshots;                                // for debugging and the browser tests
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
Snapshots.available().then(ok => { snapsOk = ok; return refreshSnaps(); });
checkStorage();
if (boot.migratedFrom) {                    // older data: keep a copy before saving it in the new shape
  holdSaves = true;
  keepSnapshot('event', 'Before update', boot.migratedFrom).finally(() => { writeMeta({ snapDay: today() }); holdSaves = false; save(); });
}
render();
