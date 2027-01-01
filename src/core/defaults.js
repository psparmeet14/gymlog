// @ts-check
/* The starting plan, exercises and settings, and the numbers the advice is built on. */
import { VERSION } from './data.js';
import { clone } from './numbers.js';
/** @import { State, PlanItem, Workout, Exercise, ExerciseType } from './data.js' */

/** Smallest weight step by how an exercise is logged. */
/** @type {Record<ExerciseType, number>} */
export const INC = { barbell: 2.5, kg: 2.5, plates: 1, bw: 2.5, time: 0 };
export const SET_TARGET = 10; // sets a week per muscle: the plan check marks muscles that get fewer

/** Main muscle, how it is logged and, for some, the helper muscles. @type {Record<string, [string, ExerciseType, string[]?]>} */
export const DEFAULT_EX = {
  'Barbell bench press': ['Chest', 'barbell', ['Triceps']],
  'Incline DB press': ['Chest', 'kg', ['Triceps']],
  'DB bench press': ['Chest', 'kg', ['Triceps']],
  'Seated machine row': ['Back', 'plates', ['Biceps']],
  'Pull-ups': ['Back', 'bw', ['Biceps']],
  'One-arm DB row': ['Back', 'kg', ['Biceps']],
  'Seated DB press': ['Shoulders', 'kg', ['Triceps']],
  'Lateral raise': ['Shoulders', 'kg'],
  'Face pulls': ['Shoulders', 'plates'],
  'Back squat': ['Quads', 'barbell', ['Hamstrings & glutes']],
  'Bulgarian split squat': ['Quads', 'kg', ['Hamstrings & glutes']],
  'Leg press': ['Quads', 'kg', ['Hamstrings & glutes']],
  'Leg extension': ['Quads', 'plates'],
  Deadlift: ['Hamstrings & glutes', 'barbell', ['Back']],
  'Romanian deadlift': ['Hamstrings & glutes', 'barbell', ['Back']],
  'Leg curl': ['Hamstrings & glutes', 'plates'],
  'Barbell curl': ['Biceps', 'kg'],
  'Triceps pushdown': ['Triceps', 'plates'],
  'Standing calf raise': ['Calves', 'plates'],
  'Seated calf raise': ['Calves', 'kg'],
  'Hanging knee raise': ['Abs', 'bw'],
  Crunches: ['Abs', 'bw'],
  Plank: ['Abs', 'time'],
};
/** One of the exercises above, as saved data. @param {string} name @returns {Exercise} */
export function defaultExercise(name) {
  const [muscle, type, also] = DEFAULT_EX[name];
  return also ? { muscle, type, also: [...also] } : { muscle, type };
}
/** One exercise in a workout of the plan. @param {string} ex @param {number} sets @param {number} min @param {number} max @returns {PlanItem} */
export const planItem = (ex, sets, min, max) => ({ ex, sets, min, max });
const P = planItem;
/** @type {Workout[]} */
export const DEFAULT_PLAN = [
  {
    name: 'Upper body 1',
    items: [
      P('Barbell bench press', 3, 6, 10),
      P('Seated machine row', 3, 8, 12),
      P('Incline DB press', 3, 8, 12),
      P('Lateral raise', 3, 10, 15),
      P('Barbell curl', 3, 8, 12),
      P('Hanging knee raise', 2, 8, 15),
    ],
  },
  {
    name: 'Lower body 1',
    items: [
      P('Back squat', 3, 6, 10),
      P('Leg curl', 3, 8, 12),
      P('Bulgarian split squat', 2, 8, 12),
      P('Standing calf raise', 3, 10, 15),
      P('Plank', 2, 45, 90),
    ],
  },
  {
    name: 'Upper body 2',
    items: [
      P('Seated DB press', 3, 6, 10),
      P('Pull-ups', 3, 5, 10),
      P('DB bench press', 3, 8, 12),
      P('One-arm DB row', 3, 8, 12),
      P('Triceps pushdown', 3, 10, 15),
      P('Face pulls', 2, 12, 15),
    ],
  },
  {
    name: 'Lower body 2',
    items: [
      P('Deadlift', 3, 5, 8),
      P('Leg press', 3, 8, 12),
      P('Leg extension', 3, 10, 15),
      P('Leg curl', 2, 10, 15),
      P('Seated calf raise', 3, 10, 15),
      P('Crunches', 2, 12, 20),
    ],
  },
];
export const DEFAULT_KEY = ['Barbell bench press', 'Back squat', 'Deadlift', 'Seated DB press', 'Pull-ups'];

/** A new, empty log with the default plan. @returns {State} */
export function fresh() {
  return {
    v: VERSION,
    settings: {
      bar: 20,
      target: 4,
      protein: 130,
      key: [...DEFAULT_KEY],
      addWeight: 'all',
      sound: true,
      awake: true,
      goal: null,
      sex: null,
      age: null,
      height: null,
      daily: 'sit',
    },
    exercises: Object.fromEntries(Object.keys(DEFAULT_EX).map(n => [n, defaultExercise(n)])),
    plan: clone(DEFAULT_PLAN),
    sessions: [],
    body: [],
    draft: null,
    deleted: { sessions: {}, body: {} },
    edited: { plan: 0, exercises: 0, settings: 0, versions: 0 },
    versions: {},
  };
}
