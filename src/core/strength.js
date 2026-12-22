/* Strength maths: one number per set, the best set of a session, and how loads read. */
import { INC } from './defaults.js';
import { num } from './numbers.js';

/** How an exercise is logged, with its weight step. Unknown exercises count as 'Other', in kg. */
export function exInfo(exercises, name) {
  const e = exercises[name] || { muscle: 'Other', type: 'kg' };
  return { muscle: e.muscle, type: e.type, inc: e.inc != null ? e.inc : INC[e.type] };
}
/** One number per set: estimated 1-rep max (Epley, reps capped at 12), or reps / seconds for bodyweight and timed exercises. */
export function score(info, w, r, bar) {
  if (info.type === 'time' || info.type === 'bw') return r;
  const load = info.type === 'barbell' ? 2 * w + bar : w;
  return load > 0 ? load * (1 + Math.min(r, 12) / 30) : 0;
}
/** The set with the highest score, or null when none scores above 0. */
export function bestSet(info, sets, bar) {
  let b = null;
  for (const [w, r] of sets) { const v = score(info, w, r, bar); if (v > 0 && (!b || v > b.v)) b = { v, w, r }; }
  return b;
}
/** The best set of each session, oldest first. `history` is one exercise's sessions, oldest first. */
export function series(history, info, bar) {
  const out = [];
  for (const h of history) { const b = bestSet(info, h.sets, bar); if (b) out.push({ date: h.date, est: h.est, ...b }); }
  return out;
}
export const fmtVal = (info, v) => info.type === 'time' ? `${Math.round(v)} s` : info.type === 'bw' ? `${num(v)} reps` : info.type === 'plates' ? `${v.toFixed(1)} pl` : `${Math.round(v)} kg`;
export const valLabel = info => info.type === 'time' ? 'best hold' : info.type === 'bw' ? 'best set' : 'est. 1-rep max';
export function fmtLoad(info, w, r, bar) {
  if (info.type === 'time') return `${r} s`;
  if (info.type === 'bw') return `${r} reps` + (w > 0 ? ` +${w} kg` : '');
  if (info.type === 'barbell') return `${num(2 * w + bar)} kg × ${r}`;
  return `${w} ${info.type === 'plates' ? 'plates' : 'kg'} × ${r}`;
}
export const fmtSets = (info, sets) => sets.map(([w, r]) => info.type === 'time' ? `${r}s` : w > 0 ? `${w}×${r}` : `${r}`).join(', ');
