// GymTrack: what the feed works out on the device (docs/dev/FEED.md): today's session on one row,
// someone's published workout as a routine of mine, and my best set over time. Pure, no React.
import { bestSet } from './chat-perf.js'
import { dayApart, nextSessionIds } from './day-sessions.js'
import { EXIDX } from './exercises.ts'
import { uid as newId } from './format.ts'
import { DEFAULT_GLYPH } from './glyphs.js'
import { effectiveRoutineIds, effectiveRoutines, nextTrainingDay, pickedExerciseConfig } from './history.ts'
import { scheduleModeOf } from './rotation.js'
import { publishable } from './social-stats.ts'
import type { Lift } from './social-stats.ts'
import { planDoneOn } from './today-done.js'
import type { State, ISODate } from '../types/model.ts'

interface Workout { id: string; d: ISODate; name?: string; start?: number; end?: number; prs?: string[]; entries?: { id: string }[] }
interface Routine { id: string; name: string; ex?: unknown[] }

export type DayState =
  | { k: 'live' | 'edit'; title: string }
  | { k: 'next'; title: string; ids: string[] }
  | { k: 'done'; title: string; w: Workout; prs: number }
  | { k: 'rest'; next: { weekday: number; name: string } | null }
  | { k: 'new' }

/** Today on one row: the session running, the one to do, the one done, or a day off. */
export function dayState(S: State, today: ISODate): DayState {
  const active = S.active as { name?: string; editingWorkoutId?: string } | null
  if (active) return { k: active.editingWorkoutId ? 'edit' : 'live', title: active.name || '' }
  const routines = (S.routines || []) as unknown as Routine[]
  const has = (id: string): boolean => !!routines.find(r => r.id === id)?.ex?.length
  const ids: string[] = dayApart(S, today) ? nextSessionIds(S, today) || []
    : planDoneOn(S, today) ? [] : (effectiveRoutineIds(S, today) as string[])
  if (ids.some(has)) return { k: 'next', ids, title: ids.map(id => routines.find(r => r.id === id)?.name).filter(Boolean).join(' + ') }
  const w = ((S.workouts || []) as unknown as Workout[]).filter(x => x.d === today).sort((a, b) => (a.end || 0) - (b.end || 0)).at(-1)
  if (w) return { k: 'done', title: w.name || '', w, prs: publishable(w as never).length }
  if (!routines.length) return { k: 'new' }
  // A rotation has no weekday of its own to name (views/MySpace.jsx).
  const next = scheduleModeOf(S) === 'rotation' || effectiveRoutines(S, today).length ? null : nextTrainingDay(S, today) as { weekday: number; routine: Routine } | null
  return { k: 'rest', next: next ? { weekday: next.weekday, name: next.routine.name } : null }
}

/** A published workout as a routine of mine: its exercises, sets and reps, never its weights (mine
 *  come from my own log). `missing` counts its author's own exercises, which I do not have. */
export function routineFromPost(S: State, data: { title?: string; ex?: Lift[] }, name: string, id: () => string = newId) {
  const known = (data.ex || []).filter(l => EXIDX[l.id] && !l.n)
  const ex = known.map(l => {
    const cfg = pickedExerciseConfig(l.id, undefined, S as never) as unknown as Record<string, unknown>
    return {
      id: l.id, ...cfg, ...(l.sets ? { sets: Math.min(l.sets, 10) } : {}),
      ...(cfg.mode === 'reps' && l.r && !cfg.side ? { reps: l.r } : {}), ...(cfg.mode === 'time' && l.sec ? { sec: l.sec } : {}),
    }
  })
  return { routine: ex.length ? { id: id(), name, emoji: DEFAULT_GLYPH, ex } : null, missing: (data.ex || []).length - known.length }
}

export interface LiftPoint { t: number; y: number; d: ISODate }
/** My best set of an exercise, workout after workout, the oldest first. `y` is the load, or the
 *  reps (else the seconds) when it is never loaded. */
export function liftHistory(S: State, id: string, max = 30): LiftPoint[] {
  const rows: { d: ISODate; at: number; b: { w: number; r: number | null; sec: number | null } }[] = []
  for (const w of (S.workouts || []) as unknown as Workout[]) {
    if (!w?.d) continue
    const b = bestSet((w.entries || []).find(e => e.id === id))
    if (b) rows.push({ d: w.d, at: w.start || Date.parse(w.d + 'T12:00:00'), b })
  }
  const loaded = rows.some(r => r.b.w > 0)
  return rows.map(r => ({ t: r.at, d: r.d, y: loaded ? r.b.w : r.b.r ?? r.b.sec ?? 0 })).sort((a, b) => a.t - b.t).slice(-max)
}

/** The workout a record of mine comes from: that day, with that exercise. */
export const workoutOfLift = (S: State, l: Lift): Workout | null =>
  (((S.workouts || []) as unknown as Workout[]).find(w => w.d === l.d && (w.entries || []).some(e => e.id === l.id))) || null

/** Which part of the activity list something falls in. */
export function activitySection(e: { k: string; at: number }, now: number = Date.now()): 'asks' | 'today' | 'week' | 'before' {
  if (e.k === 'request') return 'asks'
  const day = new Date(now); day.setHours(0, 0, 0, 0)
  if (e.at >= day.getTime()) return 'today'
  return e.at > now - 7 * 86400000 ? 'week' : 'before'
}
