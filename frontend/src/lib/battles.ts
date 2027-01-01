// GymTrack: my sessions done together and the battles in them (docs/dev/BATTLES.md), as the server
// gives them (netlify/social-core.mjs, GET /api/social/together), newest first. Pure.
import { battleOf } from './battle.js'

export interface Mate { id: string; handle: string; av?: string | number; bare?: boolean }
export interface Result { ex: { id: string; w: number; r: number; vol: number; sets: number; pr?: boolean }[]; vol: number; sets: number; unit: 'kg' | 'lb' }
export interface Together {
  id: string; date: string; time?: string; title: string; battle?: { rule: string }
  with: Mate; me: Result; them?: Result; sent?: boolean
}
export type Won = 'me' | 'them' | 'draw'
export interface Battle extends Together { them: Result; won: Won; points: { me: number; them: number }; vol: { me: number; them: number } }

/** The battles both finished, newest first, each with who won. */
export function battlesOf(list: Together[] | null | undefined, who = ''): Battle[] {
  return (list || []).filter((s): s is Together & { them: Result } => !!s.battle && !!s.them && (!who || s.with.id === who))
    .sort((a, b) => ((b.date + (b.time || '')) > (a.date + (a.time || '')) ? 1 : -1))
    .map(s => {
      const b = battleOf(s.me, s.them, s.battle!.rule)
      return { ...s, won: b.winner as Won, points: b.points, vol: b.vol }
    })
}

/** How many I won, lost and drew. */
export function tally(list: Battle[]): { me: number; them: number; draw: number } {
  const out = { me: 0, them: 0, draw: 0 }
  for (const b of list) out[b.won]++
  return out
}

/** Where the two of us stood once this one was over: [mine, theirs]. */
export function standing(list: Battle[], b: Together): [number, number] {
  const key = (x: Together) => x.date + (x.time || '')
  const n = tally(list.filter(x => x.with.id === b.with.id && key(x) <= key(b)))
  return [n.me, n.them]
}

/** The people I battled, the most often first. */
export function rivals(list: Battle[]): Mate[] {
  const n = new Map<string, { m: Mate; c: number }>()
  for (const b of list) n.set(b.with.id, { m: n.get(b.with.id)?.m || b.with, c: (n.get(b.with.id)?.c || 0) + 1 })
  return [...n.values()].sort((a, b) => b.c - a.c).map(x => x.m)
}

/** What a battle is counted in on the big figure: kilos when volume is the rule, else exercises won. */
export const byVolume = (rule?: string): boolean => rule === 'volume'
