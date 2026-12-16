// GymTrack: how a session left you (a fatigue note from 1, fresh, to 5, drained, given at the end
// of the workout and kept on it as `w.fatigue`), and the week in one text to read or hand to the
// coach: sessions with their fatigue and notes, best sets, max tests, weight, food and check-ins.
// Pure: the names, the words and the clock come in from the caller.
import { mealsOn, totalsOf, targetsFor } from './nutrition.ts'

export const FATIGUE_LEVELS = [1, 2, 3, 4, 5] as const
export type Fatigue = typeof FATIGUE_LEVELS[number]
export const isFatigue = (v: unknown): v is Fatigue => FATIGUE_LEVELS.includes(v as Fatigue)
/** A session that left you drained: a miss in it says more about the day than the weight. */
export const drained = (w: { fatigue?: unknown } | null | undefined): boolean => w?.fatigue === 5

interface SetRow { w?: number | string; r?: number | string; sec?: number | string; done?: boolean; phase?: string; warmup?: boolean }
interface EntryLike { id: string; sets?: SetRow[]; test?: string }
interface WorkoutLike { d?: string; name?: string; start?: number; end?: number; note?: string; fatigue?: unknown; entries?: EntryLike[] }
interface WState {
  workouts?: WorkoutLike[]
  unit?: string
  bodyweight?: { d?: string; w?: number | string }[]
  dayForm?: Record<string, { sick?: boolean; tough?: boolean } | unknown>
  [key: string]: unknown
}

const isoBack = (iso: string, n: number): string => new Date(Date.parse(iso + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10)
const workRows = (e: EntryLike): SetRow[] => (e.sets || []).filter(s => s && s.done && s.phase !== 'warmup' && !s.warmup)

/** The best work set of an entry: heaviest, then most reps; a hold by its time. */
export function topSet(e: EntryLike): string | null {
  const rows = workRows(e)
  if (!rows.length) return null
  if (rows.every(s => Number(s.sec) > 0 && !(Number(s.r) > 0))) return Math.max(...rows.map(s => Number(s.sec))) + ' s'
  const best = rows.reduce((a, s) => (Number(s.w) || 0) > (Number(a.w) || 0) || ((Number(s.w) || 0) === (Number(a.w) || 0) && (Number(s.r) || 0) > (Number(a.r) || 0)) ? s : a)
  const w = Number(best.w) || 0
  return (w ? String(Math.round(w * 10) / 10) + '×' : '') + (Number(best.r) || 0)
}

export interface WeekSummary {
  from: string; to: string
  sessions: { d: string; name: string; minutes: number | null; fatigue: number | null; note: string | null; lifts: { id: string; top: string; sets: number; test: boolean }[] }[]
  fatigueAvg: number | null
  weight: { first: number; last: number } | null
  food: { days: number; kcalAvg: number; pAvg: number; kcal: number | null; protein: number | null; phase: string } | null
  sickDays: number; roughDays: number
}

/** The seven days ending `today`. */
export function weekSummary(S: WState, today: string): WeekSummary {
  const from = isoBack(today, 6)
  const inWeek = (d?: string) => !!d && d >= from && d <= today
  const sessions = (S.workouts || []).filter(w => inWeek(w.d)).sort((a, b) => String(a.d).localeCompare(String(b.d)) || (a.start || 0) - (b.start || 0)).map(w => ({
    d: String(w.d),
    name: String(w.name || ''),
    minutes: w.end && w.start ? Math.round((w.end - w.start) / 60000) : null,
    fatigue: isFatigue(w.fatigue) ? w.fatigue : null,
    note: typeof w.note === 'string' && w.note.trim() ? w.note.trim() : null,
    lifts: (w.entries || []).map(e => ({ id: e.id, top: topSet(e) || '', sets: workRows(e).length, test: !!e.test })).filter(l => l.sets > 0),
  }))
  const fat = sessions.map(s => s.fatigue).filter((f): f is Fatigue => f != null)
  const bw = (S.bodyweight || []).filter(b => inWeek(b?.d) && Number(b.w) > 0).sort((a, b) => String(a.d).localeCompare(String(b.d)))
  const days: { kcal: number; p: number }[] = []
  for (let i = 6; i >= 0; i--) { const m = mealsOn(S, isoBack(today, i)); if (m.length) days.push(totalsOf(m)) }
  const tg = targetsFor(S)
  const form = (S.dayForm && typeof S.dayForm === 'object' ? S.dayForm : {}) as Record<string, { sick?: boolean; tough?: boolean } | null>
  const formDays = Object.entries(form).filter(([d]) => inWeek(d)).map(([, v]) => v || {})
  return {
    from, to: today, sessions,
    fatigueAvg: fat.length ? Math.round((fat.reduce((a, b) => a + b, 0) / fat.length) * 10) / 10 : null,
    weight: bw.length ? { first: Number(bw[0]!.w), last: Number(bw[bw.length - 1]!.w) } : null,
    food: days.length ? { days: days.length, kcalAvg: Math.round(days.reduce((a, x) => a + x.kcal, 0) / days.length), pAvg: Math.round(days.reduce((a, x) => a + x.p, 0) / days.length), kcal: tg.kcal, protein: tg.protein, phase: tg.phase } : null,
    sickDays: formDays.filter(v => v.sick === true).length,
    roughDays: formDays.filter(v => v.tough === true).length,
  }
}

type Tr = (key: string, ...args: (string | number)[]) => string
/** The week as plain text, in the app's language, ready to copy for the coach or a note. */
export function summaryText(sum: WeekSummary, { t, nameOf, unit = 'kg', dayName = (d: string) => d }: { t: Tr; nameOf: (id: string) => string; unit?: string; dayName?: (iso: string) => string }): string {
  const out: string[] = [t('My week, {0} to {1}', dayName(sum.from), dayName(sum.to)), '']
  out.push(t('{0} sessions', sum.sessions.length) + (sum.fatigueAvg != null ? ' · ' + t('average fatigue {0}/5', sum.fatigueAvg) : ''))
  for (const s of sum.sessions) {
    out.push('')
    out.push('• ' + dayName(s.d) + ' · ' + (s.name || t('Workout')) + (s.minutes ? ' · ' + s.minutes + ' min' : '') + (s.fatigue != null ? ' · ' + t('fatigue {0}/5', s.fatigue) : ''))
    for (const l of s.lifts) out.push('  - ' + nameOf(l.id) + ': ' + l.top + ' (' + t('{0} sets', l.sets) + ')' + (l.test ? ' · ' + t('max test') : ''))
    if (s.note) out.push('  ' + t('Note: {0}', s.note))
  }
  out.push('')
  if (sum.weight) out.push(t('Body weight: {0} → {1} {2}', sum.weight.first, sum.weight.last, unit))
  if (sum.food) out.push(t('Food: {0} days logged, {1} kcal and {2} g protein a day on average', sum.food.days, sum.food.kcalAvg, sum.food.pAvg)
    + (sum.food.kcal && sum.food.protein ? ' (' + t('target {0} kcal, {1} g', sum.food.kcal, sum.food.protein) + ')' : ''))
  if (sum.sickDays) out.push(t('Ill on {0} days', sum.sickDays))
  if (sum.roughDays) out.push(t('Rough conditions on {0} days', sum.roughDays))
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
