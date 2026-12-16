// Max tests (GymTrack feature 3): now and then the coach asks for a real max on one exercise, in
// place of the estimate read off working sets. A loaded lift tests a true 1RM, a bodyweight one
// the most reps in one set, a hold the longest time.
//
// A test is planned in `S.maxTestPending` ({ [exId]: { kind, why, at } }, a whole-field setting
// that syncs like any other). The next session holding that exercise builds the test's rows in
// place of its prescription (session-start.js) and keeps the entry out of progression (`noProg`),
// so a day of single reps never reads as missed reps. The finished entry carries `test: kind`,
// which is all the history needed: results are read back from the workouts, never stored twice.
//
// Pure functions of what they are handed; nothing here reads the clock or the store.
import { estimate1RM } from './onerm.ts'
import { isWarmupRow } from './workout-model.ts'
import { roughOn, sickOn } from './form-score.ts'
import type { SetRow } from '../types/model.ts'

export type TestKind = 'load' | 'reps' | 'time'
export const TEST_KINDS: TestKind[] = ['load', 'reps', 'time']
export const isTestKind = (k: unknown): k is TestKind => TEST_KINDS.includes(k as TestKind)

/** No test proposed again sooner than this after one, whatever the reason. */
export const MIN_GAP_DAYS = 21
/** A lift not tested for this long (or never, with this much history) is worth a test. */
export const STALE_DAYS = 56
/** This many sessions in a row without a better best set counts as a stall. */
export const STALL_SESSIONS = 3
/** Logged sessions of the exercise before any test is proposed. */
export const MIN_SESSIONS = 4

// The ramp to a true 1RM, as shares of the estimated max: warm-ups that get lighter on reps as
// they get heavier, then single attempts. The last attempt is the one that may not go up; an
// attempt left undone is simply not logged.
export const RAMP: [number, number][] = [[0.4, 5], [0.6, 3], [0.75, 2], [0.85, 1], [0.92, 1]]
export const ATTEMPTS: number[] = [0.97, 1.0, 1.03]

interface TestCfg { mode?: unknown; weight?: unknown; bodyweight?: unknown; [key: string]: unknown }

/** What kind of test an exercise takes: a hold its time, bodyweight with no load its reps, else a 1RM. */
export function testKindOf(cfg: TestCfg | null | undefined, bodyweight: boolean): TestKind {
  if (cfg?.mode === 'time') return 'time'
  const w = Number(cfg?.weight) || 0
  return bodyweight && w <= 0 ? 'reps' : 'load'
}

const onStep = (x: number, step: number, floor: number): number => {
  const s = step > 0 ? step : 2.5
  return Math.max(floor > 0 ? floor : 0, Math.round(x / s) * s)
}

/**
 * The rows of a 1RM test from an estimated max: the warm-up ramp, then three attempts, each on the
 * exercise's step, never under the bar, and each heavier than the row before.
 */
export function loadTestRows(e1rm: number, step: number, floor = 0): SetRow[] {
  if (!(e1rm > 0)) return []
  const s = step > 0 ? step : 2.5
  const rows: SetRow[] = []
  // Each rung heavier than the one before: a warm-up that rounds onto the last is skipped, and
  // an attempt that rounds onto it goes one step up, so every single is a new weight.
  let prev = -Infinity
  for (const [pct, r] of RAMP) {
    const w = onStep(e1rm * pct, s, floor)
    if (w <= prev) continue
    rows.push({ w, r, done: false, phase: 'warmup' })
    prev = w
  }
  for (const pct of ATTEMPTS) {
    const w = Math.max(onStep(e1rm * pct, s, floor), prev + s)
    rows.push({ w: Math.round(w * 1000) / 1000, r: 1, done: false })
    prev = w
  }
  return rows
}

/** A reps test: a light set to wake up, then one set to failure aimed at the best so far. */
export function repsTestRows(best: number, weight: number | null = null): SetRow[] {
  const aim = Math.max(1, Math.round(best) || 1)
  const w = weight != null && weight > 0 ? weight : null
  return [
    { w, r: Math.max(1, Math.round(aim / 2)), done: false, phase: 'warmup' },
    { w, r: aim, done: false, failure: true },
  ]
}

/** A hold test: one hold to failure aimed at the best so far. */
export function timeTestRows(best: number): SetRow[] {
  return [{ sec: Math.max(5, Math.round(best) || 30), done: false, failure: true }]
}

export interface TestResult { kind: TestKind; w?: number; r?: number; sec?: number; e1rm?: number }

const workDone = (sets: SetRow[] | null | undefined): SetRow[] =>
  (Array.isArray(sets) ? sets : []).filter(s => s && s.done === true && !isWarmupRow(s))

/**
 * What a test session showed. A 1RM test reads its heaviest completed set: one rep is the max
 * itself, a heavier set of more reps an estimate from it. Null when nothing was completed.
 */
export function testResultOf(kind: TestKind, sets: SetRow[] | null | undefined, formula?: string): TestResult | null {
  const done = workDone(sets)
  if (kind === 'time') {
    const sec = Math.max(0, ...done.map(s => Number(s.sec) || 0))
    return sec > 0 ? { kind, sec } : null
  }
  if (kind === 'reps') {
    const r = Math.max(0, ...done.map(s => Number(s.r) || 0))
    return r > 0 ? { kind, r } : null
  }
  let top: SetRow | null = null
  for (const s of done) {
    const w = Number(s.w) || 0, r = Number(s.r) || 0
    if (w <= 0 || r < 1) continue
    if (!top || w > (Number(top.w) || 0) || (w === Number(top.w) && r > (Number(top.r) || 0))) top = s
  }
  if (!top) return null
  const w = Number(top.w), r = Number(top.r)
  const e1rm = r === 1 ? w : (estimate1RM(w, r, formula) || w)
  return { kind, w, r, e1rm: Math.round(e1rm * 10) / 10 }
}

interface TestWorkout { d?: string; entries?: { id?: string; sets?: SetRow[]; noProg?: boolean; test?: unknown }[] }
interface TestState { workouts?: TestWorkout[]; maxTestPending?: Record<string, unknown> | null; dayForm?: unknown; [key: string]: unknown }

export interface PastTest extends TestResult { d: string }

/** Every test of an exercise, oldest first, read back from the workouts. */
export function testsOf(S: TestState | null | undefined, exId: string, formula?: string): PastTest[] {
  const out: PastTest[] = []
  for (const w of S?.workouts || []) {
    for (const e of w?.entries || []) {
      if (!e || e.id !== exId || !isTestKind(e.test)) continue
      const res = testResultOf(e.test, e.sets, formula)
      if (res && w.d) out.push({ ...res, d: w.d })
    }
  }
  return out.sort((a, b) => a.d.localeCompare(b.d))
}

const dayMs = 86400000
const daysFrom = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / dayMs)

// The best set of an ordinary session of the exercise, as one comparable number: the estimated
// max for a loaded set, reps for an unloaded one, seconds for a hold.
function sessionScore(sets: SetRow[] | null | undefined, formula?: string): number {
  let best = 0
  for (const s of workDone(sets)) {
    const w = Number(s.w) || 0, r = Number(s.r) || 0, sec = Number(s.sec) || 0
    const v = sec > 0 ? sec : w > 0 && r > 0 ? (estimate1RM(w, r, formula) || 0) : r
    if (v > best) best = v
  }
  return best
}

export type DueReason = 'stall' | 'stale' | 'new'

/**
 * Whether a max test of `exId` is worth proposing on `today`, and why: a stall (no better best set
 * in the last three sessions than before them), a lift not tested for eight weeks, or eight weeks
 * of a lift never tested. Never on a day the check-in says ill or rough, never with one already
 * planned, never within three weeks of the last test, and not before four sessions of it.
 */
export function maxTestDue(S: TestState | null | undefined, exId: string, today: string, formula?: string): DueReason | null {
  if (!S || !exId || !today) return null
  if (sickOn(S as never, today) || roughOn(S as never, today)) return null
  if (S.maxTestPending && typeof S.maxTestPending === 'object' && exId in S.maxTestPending) return null
  const sessions = (S.workouts || [])
    .filter(w => w?.d && w.d <= today)
    .map(w => ({ d: w.d as string, e: (w.entries || []).find(e => e?.id === exId && !e.noProg && !isTestKind(e.test)) }))
    .filter(x => x.e && workDone(x.e.sets).length)
    .sort((a, b) => a.d.localeCompare(b.d))
  if (sessions.length < MIN_SESSIONS) return null
  const last = testsOf(S, exId, formula).at(-1)
  if (last && daysFrom(last.d, today) < MIN_GAP_DAYS) return null
  const since = last ? sessions.filter(x => x.d > last.d) : sessions
  if (since.length > STALL_SESSIONS) {
    const scores = since.map(x => sessionScore(x.e!.sets, formula))
    const before = Math.max(...scores.slice(0, -STALL_SESSIONS))
    const recent = Math.max(...scores.slice(-STALL_SESSIONS))
    if (before > 0 && recent <= before) return 'stall'
  }
  if (last) return daysFrom(last.d, today) >= STALE_DAYS ? 'stale' : null
  return daysFrom(sessions[0]!.d, today) >= STALE_DAYS ? 'new' : null
}

/** The pending map with a test of `exId` planned, or without it. A fresh object either way. */
export function withPendingTest(pending: Record<string, unknown> | null | undefined, exId: string, test: { kind: TestKind; why?: string } | null, at: number): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...(pending && typeof pending === 'object' ? pending : {}) }
  if (test) next[exId] = { kind: test.kind, ...(test.why ? { why: String(test.why).slice(0, 200) } : {}), at }
  else delete next[exId]
  return Object.keys(next).length ? next : null
}

/** The pending tests a finished workout carried out, to clear them. */
export function testsDone(entries: { id?: string; test?: unknown; sets?: SetRow[] }[] | null | undefined): string[] {
  return (entries || []).filter(e => e?.id && isTestKind(e.test) && workDone(e.sets).length).map(e => e.id as string)
}

interface PlanState extends TestState { routines?: { ex?: { id?: string }[] }[] }

/**
 * What the coach is told about max tests (api/coach/core/payload.js maxTestsOut): the tests
 * planned, the plan's lifts a test is due on and why, and the latest result of each lift tested.
 */
export function maxTestsSummary(S: PlanState | null | undefined, today: string, formula?: string): {
  pending: { exId: string; kind: TestKind }[]; due: { exId: string; reason: DueReason }[]; recent: (PastTest & { exId: string })[]
} {
  const ids = [...new Set((S?.routines || []).flatMap(r => (r?.ex || []).map(e => e?.id)).filter((x): x is string => typeof x === 'string'))]
  const pend = S?.maxTestPending && typeof S.maxTestPending === 'object' ? S.maxTestPending as Record<string, { kind?: unknown }> : {}
  const pending = Object.entries(pend).filter(([, v]) => isTestKind(v?.kind)).map(([exId, v]) => ({ exId, kind: v.kind as TestKind }))
  const due: { exId: string; reason: DueReason }[] = []
  const recent: (PastTest & { exId: string })[] = []
  for (const id of ids) {
    const why = maxTestDue(S, id, today, formula)
    if (why) due.push({ exId: id, reason: why })
    const last = testsOf(S, id, formula).at(-1)
    if (last) recent.push({ ...last, exId: id })
  }
  return { pending, due, recent }
}
