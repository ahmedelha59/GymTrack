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
}
export interface BuddyLive { id: string; name: string; at: number; data: LiveData }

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
export const liveKey = (d: LiveData | null) => (d ? JSON.stringify([d.name, d.cur, d.ex]) : '')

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
