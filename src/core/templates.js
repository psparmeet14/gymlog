// @ts-check
/* Ready-made plans to start from. The sets and reps are the ones in Appendix B of docs/ROADMAP.md. */
import { defaultExercise, planItem as P } from './defaults.js';
import { doneCount } from './progression.js';
/** @import { State, Workout } from './data.js' */
/** @typedef {{ name: string, fits: string, plan: Workout[] }} Template  `fits`: who it suits, in one sentence. */

/** @type {Template[]} */
export const TEMPLATES = [
  {
    name: 'Upper/Lower',
    fits: 'Four workouts. Best if you average 3.5 sessions a week or more.',
    plan: [
      {
        name: 'Upper body 1',
        items: [
          P('Barbell bench press', 3, 4, 6),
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
          P('Back squat', 3, 4, 6),
          P('Romanian deadlift', 3, 6, 8),
          P('Bulgarian split squat', 2, 8, 12),
          P('Leg curl', 3, 8, 12),
          P('Standing calf raise', 3, 10, 15),
          P('Plank', 2, 45, 90),
        ],
      },
      {
        name: 'Upper body 2',
        items: [
          P('Seated DB press', 3, 6, 8),
          P('Pull-ups', 3, 5, 10),
          P('DB bench press', 3, 8, 12),
          P('One-arm DB row', 3, 8, 12),
          P('Lateral raise', 2, 10, 15),
          P('Triceps pushdown', 3, 10, 15),
          P('Face pulls', 2, 12, 15),
        ],
      },
      {
        name: 'Lower body 2',
        items: [
          P('Deadlift', 3, 4, 6),
          P('Leg press', 3, 8, 12),
          P('Leg extension', 3, 10, 15),
          P('Leg curl', 2, 8, 12),
          P('Seated calf raise', 3, 10, 15),
          P('Crunches', 2, 12, 20),
        ],
      },
    ],
  },
  {
    name: 'Full body',
    fits: 'Three workouts. Best if you average closer to 3 sessions a week.',
    plan: [
      {
        name: 'Full body A',
        items: [
          P('Back squat', 3, 4, 6),
          P('Barbell bench press', 3, 4, 6),
          P('Seated machine row', 3, 8, 12),
          P('Romanian deadlift', 3, 6, 8),
          P('Lateral raise', 3, 10, 15),
          P('Triceps pushdown', 2, 10, 15),
        ],
      },
      {
        name: 'Full body B',
        items: [
          P('Deadlift', 3, 4, 6),
          P('Seated DB press', 3, 6, 8),
          P('Pull-ups', 3, 5, 10),
          P('Leg press', 3, 8, 12),
          P('DB bench press', 3, 8, 12),
          P('Barbell curl', 2, 8, 12),
        ],
      },
      {
        name: 'Full body C',
        items: [
          P('Bulgarian split squat', 3, 8, 12),
          P('Incline DB press', 3, 8, 12),
          P('One-arm DB row', 3, 8, 12),
          P('Leg curl', 3, 8, 12),
          P('Face pulls', 2, 12, 15),
          P('Standing calf raise', 3, 10, 15),
          P('Hanging knee raise', 2, 8, 15),
        ],
      },
    ],
  },
];

/**
 * The data with its plan replaced by a template's. Sessions, settings and exercises stay; exercises the template needs are
 * added when missing. A workout in progress stays once a set is ticked, and is otherwise made again from the new plan.
 * @param {State} state @param {Template} template @returns {State}
 */
export function applyTemplate(state, template) {
  const exercises = { ...state.exercises };
  /** The exercise under the person's own spelling, added if there is none. */
  const own = ex => {
    const have = Object.keys(exercises).find(n => n.toLowerCase() === ex.toLowerCase());
    if (!have) exercises[ex] = defaultExercise(ex);
    return have || ex;
  };
  return {
    ...state,
    plan: template.plan.map(p => ({ name: p.name, items: p.items.map(it => ({ ...it, ex: own(it.ex) })) })),
    exercises,
    draft: state.draft && doneCount(state.draft) ? state.draft : null,
  };
}
