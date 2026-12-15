// GymTrack: the Olympia Protocol 2026 as a plan file (lib/plan-share.js format), built in so it
// imports from the app with one tap (#/plan/import/olympia, views/PlanImportRoute.jsx).
//
// Three Upper days and two Lower days in the PDF's order, with its recovery day and off day as the
// loop's rest days: Upper 1, Lower 1, Upper 2, rest, Lower 2, Upper 3, rest, then again. A loop
// only moves on when a session is trained, so an extra rest day (tired, busy) just waits.
//
// The PDF pairs the arm work in supersets. They are written here one exercise after the other:
// with the time for it, straight sets let each one be loaded heavier.
//
// Every lift is a rep range on double progression (lib/progression.ts): the weight goes up once
// every set reaches the top of the range, and the reps start again from the bottom.
//
// The starting weights are the user's own, from their Olympia sheet: the heaviest weight of a
// regular working set (a ramp's top set, not a 3-rep single or a drop).
import { REST } from './rotation.js'

const ex = (id, sets, repsMin, reps, weight) => ({ id, sets, reps, repsMin, prog: 'double', ...(weight ? { weight } : {}) })

const routines = [
  { id: 'u1', name: 'Olympia · Upper 1', ex: [
    ex('1030', 2, 12, 16, 65),   // pec deck fly
    ex('0047', 3, 10, 14, 60),   // incline press
    ex('0584', 3, 12, 14, 55),   // lateral raise machine
    ex('1235', 3, 12, 14, 55),   // single-arm row, lower lats
    ex('0154', 2, 12, 16, 30),   // rear delt fly
    ex('0430', 2, 12, 14, 10),   // overhead triceps extension
    ex('0285', 2, 12, 14, 18),   // single-arm curl
    ex('0251', 2, 12, 14, 30),   // dips
    ex('0070', 2, 12, 14, 75),   // preacher curl
  ] },
  { id: 'l1', name: 'Olympia · Lower 1', ex: [
    ex('0598', 3, 12, 16, 45),   // adductors
    ex('0599', 2, 10, 14, 40),   // seated leg curl
    ex('0489', 2, 12, 14, 60),   // hyperextension, glutes
    ex('0585', 3, 12, 14, 80),   // leg extension
    ex('2950', 2, 12, 16, 70),   // belt squat
    { id: '1460', sets: 1, reps: 30, weight: 12 },   // walking lunges, 30 steps, 12 kg dumbbells
  ] },
  { id: 'u2', name: 'Olympia · Upper 2', ex: [
    ex('0227', 2, 12, 16, 23),   // cable fly
    ex('0025', 3, 10, 14, 50),   // flat press
    ex('0091', 2, 12, 14, 34),   // shoulder press
    ex('0396', 3, 12, 14, 16),   // seated side lateral raise
    ex('0861', 3, 12, 14, 50),   // low row, upper back
    ex('0201', 2, 12, 14, 36),   // cable triceps extension
    ex('0285', 2, 12, 14, 16),   // single-arm biceps curl
  ] },
  { id: 'l2', name: 'Olympia · Lower 2', ex: [
    ex('0598', 3, 12, 16, 45),   // adductors
    ex('0585', 2, 10, 14, 100),   // leg extension
    ex('0739', 2, 12, 14, 154),   // leg press, glutes
    ex('0586', 3, 12, 14, 50),   // lying leg curl
    ex('0032', 2, 12, 14, 140),   // deadlift
  ] },
  { id: 'u3', name: 'Olympia · Upper 3', ex: [
    ex('0184', 3, 12, 14, 86),   // cable pullover, back
    ex('0158', 2, 12, 16, 23),   // decline cable fly
    ex('0122', 3, 10, 14, 100),   // wide flat press
    ex('0192', 4, 12, 16, 16),   // single-arm cable lateral raise
    ex('0251', 2, 12, 14, 20),   // dips
    ex('4336', 2, 12, 14, 30),   // biceps curl machine
    ex('0194', 2, 12, 14, 45),   // overhead cable triceps extension
    ex('0285', 2, 12, 14, 14),   // single biceps curl
  ] },
]

export const OLYMPIA_PLAN = {
  opengym_plan: 1,
  name: 'Olympia Protocol 2026',
  unit: 'kg',
  week: {},
  routines,
  customEx: [],
  rotation: { sequence: ['u1', 'l1', 'u2', REST, 'l2', 'u3', REST], label: 'Olympia Protocol 2026' },
}

/** The plans the app carries, by the name in #/plan/import/<name>. */
export const BUILT_IN_PLANS = { olympia: OLYMPIA_PLAN }
