// GymTrack: time under tension, read back from a logged or running session. A set's time is its
// reps times one rep's seconds at its tempo (lib/tempo.js tutSec); only work sets that are ticked
// count, a warm-up does not. A per-side set counts each side's reps, since each side is lifted on
// its own. Without a tempo there is no time under tension: 0, never a guess.
import { tempoOf, tutSec } from './tempo.js'
import { isWarmupRow, isSideSet } from './workout-model.ts'

/** Seconds under tension of one set row, 0 when it is not a ticked work set with a tempo. */
export function setTut(target, row) {
  if (!row || isWarmupRow(row)) return 0
  const tempo = tempoOf(target, row)
  if (!tempo) return 0
  if (isSideSet(row)) return ['L', 'R'].reduce((a, k) => a + (row.sides[k]?.done ? tutSec(tempo, row.sides[k].r) : 0), 0)
  return row.done ? tutSec(tempo, row.r) : 0
}

/** Seconds under tension of one exercise in a session. */
export function entryTut(entry) {
  return (entry?.sets || []).reduce((a, row) => a + setTut(entry.target, row), 0)
}

/** Seconds under tension of a whole session. */
export function workoutTut(w) {
  return (w?.entries || []).reduce((a, e) => a + entryTut(e), 0)
}

/** The last finished session of this exercise with some time under tension, before `before` (ms). */
export function lastTut(workouts, exId, before = Infinity) {
  let best = null
  for (const w of workouts || []) {
    const at = Number(w.start) || 0
    if (!(at < before) || (best && at <= best.at)) continue
    const sec = (w.entries || []).filter(e => e.id === exId).reduce((a, e) => a + entryTut(e), 0)
    if (sec > 0) best = { at, d: w.d, sec }
  }
  return best
}

/** "42 s", or "1 min 05" past a minute. */
export function fmtTut(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`
}
