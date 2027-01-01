// A session together, read with my own settings (GymTrack). What travels between two gymbros is a
// short list (lib/gymbros.ts PlanItem): the exercise, its sets and its reps. How I do an exercise is
// mine: per side, as a timed hold, with my tempo and my bodyweight setting. Without this a one-arm
// raise planned together opened as one plain row of 24 reps instead of 12 left and 12 right.
//
// Per-side reps are both sides' total (lib/history/modes.ts), so reps are converted when one of us
// does the exercise per side and the other does not.
import { isOneLimb } from './exercises.ts'
import { lastLoggedShape } from './history/new-exercise.ts'
import type { PlanItem } from './gymbros.ts'
import type { State } from '../types/model.ts'
import type { ExerciseCfg } from '../types/training.ts'

type OwnCfg = ExerciseCfg & { id: string }
const MINE = ['weight', 'bodyweight', 'tempo', 'repsMax'] as const

/** My own settings for an exercise: the routine of that name, the programme I follow, then any. */
function myConfig(S: State, id: string, title: string): OwnCfg | null {
  const rank = (r: { name?: string; prog?: string }) => (title && r.name === title ? 0 : 2) + (S.prog && r.prog === S.prog ? 0 : 1)
  const routines = [...(S.routines || [])].sort((a, b) => rank(a) - rank(b))
  for (const r of routines) {
    const c = ((r.ex || []) as OwnCfg[]).find(x => x?.id === id)
    if (c) return c
  }
  return null
}

/**
 * My own routine a session together stands for: the one it is named after, sharing at least half
 * of its exercises, the programme I follow first. Its id goes on the workout, so the programme
 * counts the day as done and moves on.
 */
export function routineOfDuo(S: State, plan: PlanItem[] | null | undefined, title: string) {
  const ids = new Set((plan || []).map(c => c.id))
  if (!title || !ids.size) return null
  return (S.routines || [])
    .filter(r => r.name === title && ((r.ex || []) as OwnCfg[]).filter(c => ids.has(c?.id)).length * 2 >= ids.size)
    .sort((a, b) => Number(!!S.prog && b.prog === S.prog) - Number(!!S.prog && a.prog === S.prog))[0] || null
}

/**
 * A session together as I do it, ready for startBuiltSession: `cfgs`, and `rid`, my routine it
 * stands for (routineOfDuo) or null. An exercise of that routine keeps all my settings for it, and
 * is marked with `rid`; what we agreed on, its sets and its reps, comes from the plan.
 */
export function ownPlan(S: State, plan: PlanItem[] | null | undefined, title = ''): { cfgs: (OwnCfg & { rid?: string })[]; rid: string | null } {
  const routine = routineOfDuo(S, plan, title)
  const cfgs = (plan || []).map(c => {
    const inRoutine = ((routine?.ex || []) as OwnCfg[]).find(x => x?.id === c.id)
    const mine = inRoutine || myConfig(S, c.id, title)
    const shape = mine ? null : lastLoggedShape(S, c.id)
    const mode = c.mode || (c.sec && !c.reps ? 'time' : mine?.mode || (shape?.time && !c.reps ? 'time' : undefined))
    const side = mine ? mine.side === true : shape?.side || (c.side ?? isOneLimb(c.id))
    const out: Record<string, unknown> & { id: string } = { id: c.id }
    if (inRoutine) {
      // The superset stays behind: the order of this session is the one we agreed on.
      const { sg: _sg, ...rest } = inRoutine as OwnCfg & { sg?: unknown }
      Object.assign(out, rest, { rid: routine!.id })
    } else for (const k of MINE) if (mine?.[k] != null) out[k] = mine[k]
    if (c.sets != null) out.sets = c.sets
    if (c.sec != null) out.sec = c.sec
    const rest = c.rest ?? mine?.rest
    if (rest != null) out.rest = rest
    if (mode) out.mode = mode
    if (side) out.side = true
    // Shared before the plan said per side or not: my own reps, both sides counted.
    const known = c.side != null || !side
    const conv = (v: number) => (!known || !!c.side === side ? v : side ? v * 2 : Math.max(1, Math.round(v / 2)))
    const reps = !known && mine?.reps ? Number(mine.reps) : c.reps != null ? conv(c.reps) : null
    if (reps != null) {
      // The reps we agreed on replace mine, range included; the same number leaves mine as it is.
      if (Number(mine?.reps) !== reps) { delete out.repsMin; delete out.repsMax; if (c.repsMin != null) out.repsMin = conv(c.repsMin) }
      else if (mine?.repsMin != null) out.repsMin = mine.repsMin
      out.reps = reps
    }
    return out as unknown as OwnCfg & { rid?: string }
  })
  return { cfgs, rid: routine?.id || null }
}
