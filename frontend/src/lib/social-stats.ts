// GymTrack: what a social profile shows (docs/dev/SOCIAL_PROFILES.md), computed here from the log
// and sent to the server (netlify/social-core.mjs cleanStats keeps the same fields, nothing more).
// Never the body weight, the measurements, a note or a routine. Pure, no React, no server.
import { bestSet, recordsFromWorkouts } from './chat-perf.js'
import { exUnitOf } from './ex-unit.js'
import { EXIDX, isAssisted, isBodyweightEq, isCardio, isCustomEx } from './exercises.ts'
import { startOfWeek, isoOf, weekKey, weekStartOf } from './format.ts'
import { sessionVolume, workoutDuration } from './history.ts'
import { keyLiftsOf } from './key-lifts.ts'
import { STANDARDS, LEVELS, strengthLevels } from './strength-level.js'
import { streakWeeks } from './streak.ts'
import type { State, ISODate } from '../types/model.ts'

export const WEEKS = 8
export const GRID_WEEKS = 18
export const FEATURED = 3
const BEST_MAX = 20
const LB = 0.45359237

/** One lift as it travels: `n` only for someone's own exercise, `bw` when the load is added. */
export interface Lift { id: string; w: number; u: string; r?: number; sec?: number; n?: string; bw?: true; d?: string; up?: number; upr?: number; sets?: number }
export interface SocialStats {
  n: number; streak: number; level?: string; unit: string
  best: Lift[]; recs: Lift[]
  act: { dur: number[]; vol: number[]; reps: number[] }
  /** One digit a day, 0 (nothing) to 3 (a long session), the oldest first, whole weeks. */
  days: string
  /** The first day of the last week counted. */
  end?: string
}

interface Row { w?: unknown; r?: unknown; sec?: unknown; done?: boolean; phase?: string; warmup?: boolean }
interface Entry { id: string; sets?: Row[] }
interface Workout { id: string; d: ISODate; name?: string; start?: number; end?: number; prs?: string[]; entries?: Entry[] }
interface Best { w: number; r: number | null; sec: number | null }

const r2 = (v: number): number => Math.round(v * 100) / 100
const work = (e: Entry): Row[] => (e.sets || []).filter(s => s && s.done !== false && !(s.phase ? s.phase === 'warmup' : s.warmup) && (s.r != null || s.sec != null))
const setsOf = (w: Workout): number => (w.entries || []).reduce((n, e) => n + work(e).length, 0)
const log = (S: State): Workout[] => ((S.workouts || []) as unknown as Workout[]).filter(w => w && typeof w.d === 'string')

function liftOf(S: State, id: string, b: Best, d?: string): Lift {
  const ex = EXIDX[id]
  return {
    id, w: r2(b.w || 0), u: exUnitOf(S, id),
    ...(b.r ? { r: b.r } : {}), ...(!b.r && b.sec ? { sec: b.sec } : {}),
    ...(isCustomEx(ex) && ex?.n ? { n: String(ex.n).slice(0, 60) } : {}),
    ...(b.w > 0 && isBodyweightEq(id) ? { bw: true as const } : {}),
    ...(d ? { d } : {}),
  }
}

/** The best set of every exercise done, the most trained first. An assisted machine's number is
 *  help, not a lift, so it is left out, as is cardio. */
export function bestLifts(S: State): Lift[] {
  const best = new Map<string, { b: Best; d: string; n: number }>()
  for (const w of log(S)) for (const e of w.entries || []) {
    if (isAssisted(e.id) || isCardio(e.id)) continue
    const b = bestSet(e) as Best | null
    if (!b) continue
    const had = best.get(e.id)
    const better = !had || b.w > had.b.w || (b.w === had.b.w && ((b.r ?? 0) > (had.b.r ?? 0) || (b.sec ?? 0) > (had.b.sec ?? 0)))
    best.set(e.id, { b: better ? b : had.b, d: better ? w.d : had.d, n: (had?.n || 0) + 1 })
  }
  return [...best].sort((a, b) => b[1].n - a[1].n).map(([id, x]) => liftOf(S, id, x.b, x.d))
}

/** The three on top: the ones picked, then the key lifts, the big graded lifts, the most trained. */
export function featured(best: Lift[], picks: string[] = [], keys: string[] = []): Lift[] {
  const graded = Object.values(STANDARDS as Record<string, { ids: string[] }>).flatMap(x => x.ids)
  const have = new Map(best.map(l => [l.id, l]))
  const ids = [...new Set([...picks, ...(picks.length ? [] : [...keys, ...graded, ...best.map(l => l.id)])])]
  return ids.map(id => have.get(id)).filter((l): l is Lift => !!l).slice(0, FEATURED)
}
export const myFeatured = (S: State, best: Lift[], picks: string[] = []): Lift[] => {
  const f = featured(best, picks, keyLiftsOf(S))
  return f.length ? f : featured(best, [], keyLiftsOf(S))
}

/** One level for the whole profile: the middle one of the graded lifts. Null with none graded. */
export function overallLevel(S: State): string | null {
  const l = (strengthLevels(S) as { level: number }[]).map(x => x.level).sort((a, b) => a - b)
  const mid = l[Math.floor((l.length - 1) / 2)]
  return mid === undefined ? null : LEVELS[mid] ?? null
}

function activity(S: State, today: ISODate): Pick<SocialStats, 'act' | 'days' | 'end'> {
  const ws = weekStartOf(S)
  const act = { dur: Array(WEEKS).fill(0), vol: Array(WEEKS).fill(0), reps: Array(WEEKS).fill(0) }
  const start = startOfWeek(today, ws)
  const end = isoOf(start)
  const keys: string[] = []
  const d = new Date(start)
  for (let i = 0; i < WEEKS; i++) { keys.unshift(weekKey(isoOf(d), ws)); d.setDate(d.getDate() - 7) }
  const sets = new Map<string, number>()
  for (const w of log(S)) {
    const n = setsOf(w)
    if (!n) continue
    sets.set(w.d, (sets.get(w.d) || 0) + n)
    const i = keys.indexOf(weekKey(w.d, ws))
    if (i < 0) continue
    act.dur[i] += workoutDuration(w as never) / 60000
    act.vol[i] += sessionVolume(w as never, S)
    act.reps[i] += (w.entries || []).reduce((s, e) => s + work(e).reduce((x, r) => x + (Number(r.r) || 0), 0), 0)
  }
  for (const k of ['dur', 'vol', 'reps'] as const) act[k] = act[k].map(Math.round)
  const day = new Date(start)
  day.setDate(day.getDate() - 7 * (GRID_WEEKS - 1))
  let days = ''
  for (let i = 0; i < GRID_WEEKS * 7; i++) {
    const n = sets.get(isoOf(day)) || 0
    days += !n ? '0' : n < 12 ? '1' : n < 20 ? '2' : '3'
    day.setDate(day.getDate() + 1)
  }
  return { act, days, end }
}

export function socialStats(S: State, today: ISODate, picks: string[] = []): SocialStats {
  const best = bestLifts(S)
  const top = myFeatured(S, best, picks)
  const recs = (recordsFromWorkouts(S.workouts) as { id: string; d: string; best: Best }[])
    .filter(r => !isAssisted(r.id) && !isCardio(r.id)).slice(0, BEST_MAX).map(r => liftOf(S, r.id, r.best, r.d))
  const level = overallLevel(S)
  return {
    n: log(S).filter(w => setsOf(w) > 0).length, streak: streakWeeks(S, today), ...(level ? { level } : {}),
    unit: S.unit === 'lb' ? 'lb' : 'kg',
    best: [...top, ...best.filter(l => !top.includes(l))].slice(0, BEST_MAX), recs,
    ...activity(S, today),
  }
}

/** Someone's stats read today: they were computed when that person last trained, so the weeks
 *  since then are empty, and a streak two weeks old is over. */
export function agedStats(s: SocialStats, today: ISODate): SocialStats {
  if (!s?.end) return s
  const gone = Math.max(0, Math.floor((Date.parse(today + 'T12:00:00Z') - Date.parse(s.end + 'T12:00:00Z')) / (7 * 86400000)))
  if (!gone) return s
  const shift = (a: number[]) => [...a, ...Array(Math.min(gone, WEEKS)).fill(0)].slice(-WEEKS)
  return {
    ...s, streak: gone > 1 ? 0 : s.streak,
    act: { dur: shift(s.act.dur), vol: shift(s.act.vol), reps: shift(s.act.reps) },
    days: (s.days + '0'.repeat(Math.min(gone, GRID_WEEKS) * 7)).slice(-GRID_WEEKS * 7),
  }
}

const inKg = (l: Lift): number => (l.u === 'lb' ? l.w * LB : l.w)
export interface Versus { id: string; n?: string; me: Lift; them: Lift; win: 'me' | 'them' | 'draw'; share: number }
/** The exercises both have done, theirs on top first: who lifted more, and my share of the bar. */
export function versus(mine: Lift[], theirs: Lift[], max = 4): Versus[] {
  const my = new Map(mine.map(l => [l.id, l]))
  const out: Versus[] = []
  for (const them of theirs) {
    const me = my.get(them.id)
    if (!me || out.length >= max) continue
    const loaded = me.w > 0 || them.w > 0
    const a = loaded ? inKg(me) : me.r || me.sec || 0
    const b = loaded ? inKg(them) : them.r || them.sec || 0
    if (!(a + b > 0)) continue
    out.push({ id: them.id, ...(them.n ? { n: them.n } : {}), me, them, win: Math.abs(a - b) < 0.05 ? 'draw' : a > b ? 'me' : 'them', share: Math.round((100 * a) / (a + b)) })
  }
  return out
}

/** A finished workout as a post. `prs`: the records to show; `full`: every exercise too. */
export function postOf(S: State, w: Workout, { prs = [], full = false }: { prs?: string[]; full?: boolean } = {}) {
  const before = log(S).filter(x => x.id !== w.id && (x.start && w.start ? x.start < w.start : x.d < w.d))
  const lift = (id: string): Lift | null => {
    const b = bestSet((w.entries || []).find(e => e.id === id)) as Best | null
    return b ? liftOf(S, id, b) : null
  }
  const gain = (l: Lift): Lift => {
    let was: Best | null = null
    for (const x of before) for (const e of x.entries || []) {
      if (e.id !== l.id) continue
      const b = bestSet(e) as Best | null
      if (b && (!was || b.w > was.w || (b.w === was.w && (b.r ?? 0) > (was.r ?? 0)))) was = b
    }
    if (!was) return l
    const up = r2(l.w - was.w)
    if (up > 0) return { ...l, up }
    const more = (l.r || 0) - (was.r || 0)
    return up === 0 && more > 0 ? { ...l, upr: more } : l
  }
  const ex = full ? (w.entries || []).filter(e => !isAssisted(e.id)).map(e => { const l = lift(e.id); return l && { ...l, sets: work(e).length } }).filter(Boolean) : []
  return {
    title: w.name || '', d: w.d, unit: S.unit === 'lb' ? 'lb' : 'kg',
    dur: Math.round(workoutDuration(w as never) / 60000), vol: Math.round(sessionVolume(w as never, S)), sets: setsOf(w),
    prs: prs.map(lift).filter((l): l is Lift => !!l).map(gain),
    ...(ex.length ? { ex } : {}),
  }
}

/** The records of a workout that can be published: not help on a machine, not cardio. */
export const publishable = (w: Workout): string[] => (w.prs || []).filter(id => !isAssisted(id) && !isCardio(id))

const num = (v: number): string => (Math.round(v * 10) / 10).toLocaleString()
/** "120 kg × 1", "+30 kg × 5", "12 reps", "60 s". */
export function liftText(l: Lift, reps: (n: number) => string): string {
  const load = l.w > 0 ? `${l.bw ? '+' : ''}${num(l.w)} ${l.u}` : ''
  if (l.sec) return (load ? load + ' · ' : '') + `${l.sec} s`
  return load ? `${load} × ${l.r}` : reps(l.r || 0)
}
/** The big figure of a lift and what stands small beside it. */
export function liftFigure(l: Lift): { big: string; unit: string } {
  if (l.w > 0) return { big: (l.bw ? '+' : '') + num(l.w), unit: l.u }
  return l.sec ? { big: String(l.sec), unit: 's' } : { big: String(l.r || 0), unit: 'reps' }
}

/** A handle to start from: the sign-up name, made to fit. */
export function handleFrom(name: string): string {
  const h = String(name || '').replace(/@.*/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9._]+/g, '.').replace(/^[._]+|[._]+$/g, '').slice(0, 20)
  return h.length >= 3 ? h : ''
}
export const HANDLE_RE = /^[a-z0-9][a-z0-9._]{2,19}$/
