// @ts-check
/* Editing exercises and workouts. Each function returns new data and leaves what it was given alone. */
import { cleanHelpers } from './data.js';
import { INC } from './defaults.js';
/** @import { State, Session, Exercise, Workout } from './data.js' */

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
/** The first of `names` that reads the same as `to`, apart from `from` itself. */
const taken = (names, from, to) => names.find(n => n !== from && same(n, to));

/**
 * Why an exercise can't take this name, or null. A name used anywhere is taken: merging two histories couldn't be undone.
 * @param {State} state @param {string} from @param {string} to @returns {string|null}
 */
export function exerciseNameProblem(state, from, to) {
  if (!to.trim()) return 'Enter a name.';
  if (to === '__proto__') return "That name can't be used.";
  const used = [
    ...Object.keys(state.exercises),
    ...state.plan.flatMap(p => p.items.map(it => it.ex)),
    ...state.sessions.flatMap(s => s.entries.map(e => e.ex)),
  ];
  const clash = taken(used, from, to);
  return clash ? `You already have an exercise called ${clash}.` : null;
}
/** Changes a session and its other versions alike. @param {Session} s @param {(s: Session) => Session} change @returns {Session} */
const inVersions = (s, change) => {
  const out = change(s);
  return out.versions ? { ...out, versions: out.versions.map(change) } : out;
};
/**
 * Renames an exercise everywhere: its definition, the plan, past sessions, key lifts, the workout in progress and other devices' versions.
 * @param {State} state @param {string} from @param {string} to @returns {State}
 */
export function renameExercise(state, from, to) {
  /** @template {{ ex: string }} T @param {T[]} list @returns {T[]} */
  const follow = list => (list.some(x => x.ex === from) ? list.map(x => (x.ex === from ? { ...x, ex: to } : x)) : list);
  /** @param {Record<string, Exercise>} map */
  const keys = map => Object.fromEntries(Object.entries(map).map(([n, e]) => [n === from ? to : n, e]));
  const lifts = list => list.map(n => (n === from ? to : n)),
    workouts = plan => plan.map(p => ({ ...p, items: follow(p.items) }));
  const { plan, exercises, settings } = state.versions;
  return {
    ...state,
    exercises: keys(state.exercises),
    settings: { ...state.settings, key: lifts(state.settings.key) },
    plan: workouts(state.plan),
    sessions: state.sessions.map(s => inVersions(s, x => ({ ...x, entries: follow(x.entries) }))),
    versions: {
      ...state.versions,
      ...(plan && { plan: workouts(plan) }),
      ...(exercises && { exercises: keys(exercises) }),
      ...(settings && settings.key && { settings: { ...settings, key: lifts(settings.key) } }),
    },
    draft: state.draft && { ...state.draft, items: follow(state.draft.items) },
  };
}
/**
 * Changes how an exercise is counted and logged. Past sets keep their numbers.
 * @param {State} state @param {string} name
 * @param {{ muscle: string, type: Exercise['type'], inc: number, also: string[] }} change  `inc`: the weight step
 * @returns {State}
 */
export function editExercise(state, name, { muscle, type, inc, also }) {
  const old = state.exercises[name];
  /** @type {Exercise} */
  const e = { ...old, muscle, type };
  if (type === 'time' || inc === INC[type]) delete e.inc;
  else e.inc = inc;
  const helpers = cleanHelpers(also, muscle);
  if (helpers.length || (old && old.also)) e.also = helpers;
  return { ...state, exercises: { ...state.exercises, [name]: e } };
}

/** Why the workout at `pi` (-1 for a new one) can't take this name, or null. @param {Workout[]} plan @param {number} pi @param {string} to @returns {string|null} */
export function workoutNameProblem(plan, pi, to) {
  if (!to.trim()) return 'Enter a name.';
  const clash = taken(
    plan.map(p => p.name),
    pi < 0 ? '' : plan[pi].name,
    to,
  );
  return clash ? `You already have a workout called ${clash}.` : null;
}
/**
 * Renames a workout in the plan, in past sessions, in the workout in progress and in other devices' versions. The rotation goes by the last session's name.
 * @param {State} state @param {number} pi @param {string} to @returns {State}
 */
export function renameWorkout(state, pi, to) {
  const from = state.plan[pi].name;
  /** @template {{ name: string }} T @param {T} x @returns {T} */
  const follow = x => (x.name === from ? { ...x, name: to } : x);
  return {
    ...state,
    plan: state.plan.map(follow),
    sessions: state.sessions.map(s => inVersions(s, follow)),
    versions: { ...state.versions, ...(state.versions.plan && { plan: state.versions.plan.map(follow) }) },
    draft: state.draft && follow(state.draft),
  };
}
/** The list with item k moved one place up (-1) or down (1). @template T @param {T[]} list @param {number} k @param {number} by @returns {T[]} */
export function moveItem(list, k, by) {
  const to = k + by,
    out = [...list];
  if (to < 0 || to >= list.length) return out;
  [out[k], out[to]] = [out[to], out[k]];
  return out;
}
