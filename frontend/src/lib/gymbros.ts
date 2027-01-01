// Gymbros and sessions together (GymTrack, netlify/duo-core.mjs). The pure half: what of a session
// in progress goes to the gymbros, and how theirs reads under an exercise. No network here.

interface LiveSet { w?: number | null; r?: number | null; sec?: number | null }
export interface LiveData {
  name?: string
  start?: number | null
  unit?: 'kg' | 'lb'
  /** The exercise they are on. */
  cur?: string
  ex?: { id: string; sets: LiveSet[] }[]
  /** A session together: the gymbro whose invitation this one said yes to. */
  join?: string
  /** A session together asked for while mine already runs, until it is answered. */
  invite?: { to: string; title: string; plan: PlanItem[]; at: number }
}
/** One exercise of a session together's workout, as a routine lists it. */
export interface PlanItem {
  id: string; sets?: number; reps?: number; repsMin?: number; rest?: number; sec?: number
  /** Done per side; `reps` is then both sides' total. Absent in plans shared before it existed. */
  side?: boolean
  mode?: 'reps' | 'time' | 'distance' | 'cardio'
}
export interface DuoInvite { title: string; plan: PlanItem[]; at: number; pid?: string }
export interface BuddyLive { id: string; name: string; at: number; data: LiveData; invite?: DuoInvite; joined?: boolean }

interface SetLike { w?: number | null; r?: number | null; sec?: number | null; done?: boolean; phase?: string; warmup?: boolean }
interface ActiveLike { name?: string; start?: number; cur?: number; entries?: { id: string; sets?: SetLike[] }[] }

const LB = 2.20462
const isWarm = (s: SetLike) => (s.phase ? s.phase === 'warmup' : !!s.warmup)
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

/** What a session in progress shares: its name and start, then each exercise's done work sets. */
export function liveSummary(active: ActiveLike | null | undefined, unit: string): LiveData | null {
  if (!active || !Array.isArray(active.entries)) return null
  const entries = active.entries
  return {
    name: String(active.name || '').slice(0, 80),
    start: n(active.start),
    unit: unit === 'lb' ? 'lb' : 'kg',
    cur: (typeof active.cur === 'number' && entries[active.cur]?.id) || '',
    ex: entries.slice(0, 40).filter(e => e && typeof e.id === 'string').map(e => ({
      id: e.id,
      sets: (e.sets || []).filter(s => s && s.done && !isWarm(s)).slice(0, 30)
        .map(s => ({ w: n(s.w), r: n(s.r), sec: n(s.sec) }))
        .filter(s => s.w != null || s.r != null || s.sec != null)
    }))
  }
}

/** Whether two summaries differ in what a gymbro would see (so an unchanged one is not sent). */
export const liveKey = (d: LiveData | null) => (d ? JSON.stringify([d.name, d.cur, d.ex, d.join || '', d.invite?.at || 0]) : '')

const round = (v: number) => Math.round(v * 10) / 10
const toUnit = (w: number, from: string | undefined, to: string) =>
  (from || 'kg') === to ? w : to === 'lb' ? w * LB : w / LB

/** One set as it reads: "80×8", "8 reps" with no weight, "45 s" for a hold. Weight in `unit`. */
export function buddySetLabel(s: LiveSet, from: string | undefined, unit: string, t: (k: string, ...a: unknown[]) => string): string {
  const w = n(s.w), r = n(s.r), sec = n(s.sec)
  if (sec != null && r == null) return t('{0} s', sec)
  const ws = w ? String(round(toUnit(w, from, unit))) : ''
  if (ws && r != null) return `${ws}×${r}`
  if (r != null) return t('{0} reps', r)
  return ws ? `${ws} ${unit}` : ''
}

/** The gymbros who have done sets of this exercise in their session now, with those sets. */
export function buddiesOn(live: BuddyLive[] | null | undefined, exId: string, unit: string,
  t: (k: string, ...a: unknown[]) => string): { id: string; name: string; sets: string[] }[] {
  return (live || []).map(b => {
    const ex = (b.data?.ex || []).find(e => e.id === exId)
    const sets = (ex?.sets || []).map(s => buddySetLabel(s, b.data?.unit, unit, t)).filter(Boolean)
    return { id: b.id, name: b.name, sets }
  }).filter(b => b.sets.length)
}

/** Read from a link like https://…/?invite=ABCD2345: the code to fill in at sign-up. */
export function inviteFromUrl(href: string): string {
  try {
    const u = new URL(href)
    const raw = u.searchParams.get('invite') || new URLSearchParams(u.hash.split('?')[1] || '').get('invite') || ''
    const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
    return c.length >= 4 && c.length <= 20 ? c : ''
  } catch { return '' }
}

/** The link a member sends a friend: the app's address with the invite in it. */
export const inviteLink = (origin: string, code: string) => `${origin.replace(/\/+$/, '')}/?invite=${encodeURIComponent(code)}`

const PLAN_KEYS = ['sets', 'reps', 'repsMin', 'rest', 'sec'] as const
const PLAN_MODES = ['reps', 'time', 'distance', 'cardio']

/**
 * The workout a session together offers: today's routines' exercises in order, each with its
 * planned sets, reps and rest, and whether it is per side. Weights stay behind: the gymbro starts
 * from their own numbers, and from their own settings (lib/duo-plan.ts).
 */
export function duoPlan(routines: { ex?: Record<string, unknown>[] }[] | null | undefined): PlanItem[] {
  const out: PlanItem[] = []
  for (const r of routines || []) {
    for (const c of r?.ex || []) {
      if (!c || typeof c.id !== 'string' || !c.id) continue
      const item: PlanItem = { id: c.id }
      for (const k of PLAN_KEYS) { const v = n(c[k]); if (v != null) item[k] = v }
      if (typeof c.mode === 'string' && PLAN_MODES.includes(c.mode)) item.mode = c.mode as PlanItem['mode']
      item.side = c.side === true
      out.push(item)
      if (out.length >= 30) return out
    }
  }
  return out
}

/** The workout a running session asks a gymbro to: its exercises in order, each with as many
 *  work sets as it holds and the reps of its first one. No weights, as with a routine. */
export function activePlan(active: { entries?: { id?: unknown; sets?: { r?: unknown; sec?: unknown; warm?: unknown; kind?: unknown; side?: unknown; sides?: unknown }[] }[] } | null | undefined): PlanItem[] {
  const out: PlanItem[] = []
  for (const e of active?.entries || []) {
    if (!e || typeof e.id !== 'string' || !e.id) continue
    const sets = (e.sets || []).filter(s => s && !isWarm(s as SetLike))
    const item: PlanItem = { id: e.id }
    // A timed hold per side is one left and one right row per set; reps keep both in one row.
    const halves = sets.some(s => s.side === 'L' || s.side === 'R')
    if (sets.length) item.sets = Math.min(20, halves ? Math.ceil(sets.length / 2) : sets.length)
    const r = n(sets[0]?.r), sec = n(sets[0]?.sec)
    if (r != null) item.reps = r
    else if (sec != null) { item.sec = sec; item.mode = 'time' }
    item.side = halves || sets.some(s => !!s.sides)
    out.push(item)
    if (out.length >= 30) break
  }
  return out
}

/** How long an invitation stays open, if nobody answers it. */
export const DUO_INVITE_MS = 15 * 60 * 1000

/** The invitation waiting for me, the newest first; none once it is stale or set aside. */
export function openDuoInvite(live: BuddyLive[] | null | undefined, now: number, dismissed: number[] = []): BuddyLive | null {
  const open = (live || []).filter(x => x?.invite && x.invite.plan?.length && now - (x.invite.at || 0) < DUO_INVITE_MS && !dismissed.includes(x.invite.at))
  return open.sort((a, b) => (b.invite!.at || 0) - (a.invite!.at || 0))[0] || null
}

/** Whether the gymbro I asked has said yes. */
export const duoJoined = (live: BuddyLive[] | null | undefined, who: string) => !!(live || []).find(x => x?.id === who && x.joined)
