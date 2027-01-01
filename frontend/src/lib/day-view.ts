// GymTrack: a day of My space (views/MySpace.jsx), looked at or chosen. What a day to come holds,
// which routines to offer when I choose one, and what choosing writes. Pure, no store.
//
// A loop (lib/rotation.js) has no weekdays: effectiveRoutineIds answers "what is next" for any day
// to come, so the whole week read as the same session. projectDay walks the loop instead, one
// session a day, rest days and my own picks included.
import { isoOf, todayISO } from './format.ts'
import { effectiveRoutineIds } from './history.ts'
import { dayPick, dayPicks, setDayPick } from './day-pick.ts'
import { queueOf, queueRemaining, loopIds } from './queue.ts'
import { sequenceOf, segmentAt, isSimpleSequence, REST } from './rotation.js'
import type { ISODate, Routine, State, Weekday, Workout } from '../types/model.ts'

const AHEAD = 62
export const addDays = (iso: ISODate, n: number): ISODate => {
  const d = new Date(iso + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return isoOf(d)
}
const idsOf = (w: Workout): string[] => (Array.isArray(w.routineIds) ? w.routineIds : w.routineId ? [w.routineId] : [])

/** The workouts of a day, in the order they were done. */
export const workoutsOfDay = (S: State, iso: ISODate): Workout[] =>
  (S.workouts || []).filter(w => w?.d === iso).sort((a, b) => (a.start || 0) - (b.start || 0))

/** The last day with a workout before `iso`, or null. */
export function dayBefore(S: State, iso: ISODate): ISODate | null {
  let best: ISODate | null = null
  for (const w of S.workouts || []) if (w?.d && w.d < iso && (!best || w.d > best)) best = w.d
  return best
}

/** The sessions a loop gives from now on, 'rest' entries included, for as long as it is asked. */
function* loopFrom(S: State, today: ISODate): Generator<string> {
  yield* queueRemaining(S, today)
  const seq = sequenceOf(S) as string[]
  if (!seq.length || isSimpleSequence(seq)) {
    const ids = queueOf(S)?.ids || []
    while (ids.length) yield* ids
    return
  }
  const seg = segmentAt(seq, Number(S.rotation?.at) || 0)
  if (!seg) return
  for (let i = 0; i < seg.rest; i++) yield REST
  for (let i = seg.next; ; i = (i + 1) % seq.length) yield seq[i]!
}

/** The routines a day from today on holds: my own pick, else the week, else the loop's turn. */
export function projectDay(S: State, iso: ISODate, today: ISODate = todayISO()): string[] {
  const q = queueOf(S)
  const own = !!q?.rotationId && q.rotationId === S.rotation?.id
  if (iso <= today || !own || S.dayPlan?.[iso] !== undefined) return effectiveRoutineIds(S, iso, today)
  const pins = dayPicks(S).filter(([d]) => d >= today)
  const loop = loopFrom(S, today)
  // A strict pass, started again after training, still has its first session today (lib/queue.ts).
  const started = workoutsOfDay(S, today).some(w => !q!.strict || (w.start || 0) >= (q!.since ?? 0))
  let day = started ? addDays(today, 1) : today
  if (q!.startsOn > day) day = q!.startsOn
  for (let n = 0; n < AHEAD && day <= iso; n++, day = addDays(day, 1)) {
    if (S.dayPlan?.[day] !== undefined) continue
    let id: string | undefined
    // A session I gave another day of my own is that day's, once.
    for (;;) {
      id = loop.next().value as string | undefined
      const at = pins.findIndex(([, ids]) => !!id && ids.includes(id))
      if (at < 0) break
      pins[at] = [pins[at]![0], pins[at]![1].filter(x => x !== id)]
    }
    if (!id) return []
    if (day !== iso) continue
    const wd = new Date(iso + 'T12:00:00').getDay() as Weekday
    const inLoop = loopIds(S)
    const beside = ([] as string[]).concat(S.week?.[wd] || []).filter(x => !inLoop.has(x) && S.routines.some(r => r.id === x))
    return id === REST ? beside : [id, ...beside]
  }
  return []
}

/** The next day after `today` with something to train, and what. */
export function nextPlanned(S: State, today: ISODate = todayISO()): { iso: ISODate; ids: string[] } | null {
  for (let i = 1; i <= 14; i++) {
    const iso = addDays(today, i), ids = projectDay(S, iso, today)
    if (ids.length) return { iso, ids }
  }
  return null
}

/** What the day would hold without a pick of my own: the one recommended when I choose. */
export function suggestedFor(S: State, iso: ISODate, today: ISODate = todayISO()): string[] {
  const { [iso]: _mine, ...dayPlan } = S.dayPlan || {}
  return projectDay({ ...S, dayPlan }, iso, today)
}

/** The routines to choose from: my programme's in its order, and the others apart. */
export function choices(S: State): { programme: boolean; main: Routine[]; others: Routine[] } {
  const all = (S.routines || []) as Routine[]
  const followed = S.prog && S.progs?.[S.prog] ? S.prog : null
  const seq = (followed ? [...new Set((S.progs![followed]!.seq as string[]) || [])] : []).filter(id => id !== REST)
  const main = seq.map(id => all.find(r => r.id === id)).filter(Boolean) as Routine[]
  if (!main.length) return { programme: false, main: all, others: [] }
  const rest = all.filter(r => !main.includes(r))
  return { programme: true, main: [...main, ...rest.filter(r => r.prog === followed)], others: rest.filter(r => r.prog !== followed) }
}

/** The last day a routine was trained: by its id, or by its name for a workout that kept no id. */
export function lastDone(S: State, r: Routine): ISODate | null {
  let best: ISODate | null = null
  for (const w of S.workouts || []) {
    if (!w?.d || (best && w.d <= best)) continue
    const ids = idsOf(w)
    if (ids.length ? ids.includes(r.id) : !!r.name && w.name === r.name) best = w.d
  }
  return best
}

/** My routine a workout was, to do it again; null for a freestyle one. */
export const routineOfWorkout = (S: State, w: Workout): Routine | null =>
  S.routines.find(r => idsOf(w).includes(r.id)) || (idsOf(w).length ? null : choices(S).main.find(r => !!r.name && r.name === w.name)) || null

/**
 * Writes what I chose for a day, in place. Choosing what the day holds anyway clears the pick, so
 * the day keeps following the programme. Nothing chosen is a day off. Returns what puts it back.
 */
export function chooseDay(s: State, iso: ISODate, ids: string[], today: ISODate = todayISO()): string[] | 'rest' | null {
  const was = s.dayPlan?.[iso] === 'rest' ? 'rest' : dayPick(s, iso)
  const same = ids.length > 0 && ids.join('\n') === suggestedFor(s, iso, today).join('\n')
  setDayPick(s, iso, !ids.length ? 'rest' : same ? null : ids)
  return was === 'rest' ? 'rest' : was.length ? was : null
}
