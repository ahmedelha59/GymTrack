// GymTrack: the Home week block's little chart (views/MySpace.jsx): how many days you trained in
// each of the last weeks, oldest first, this week last. Several sessions on one day count once,
// like the streak and "2/3 this week".
import { weekKey, startOfWeek, isoOf } from './format.ts'
import type { ISODate } from '../types/model.ts'

export function weekBars(workouts: { d: ISODate }[] | null | undefined, today: ISODate, ws: number, n = 8): number[] {
  const keys: string[] = []
  const d = startOfWeek(today, ws)
  for (let i = 0; i < n; i++) { keys.unshift(weekKey(isoOf(d), ws)); d.setDate(d.getDate() - 7) }
  const days = new Map<string, Set<string>>(keys.map(k => [k, new Set()]))
  for (const w of workouts || []) {
    if (!w?.d) continue
    const set = days.get(weekKey(w.d, ws))
    if (set) set.add(w.d)
  }
  return keys.map(k => days.get(k)!.size)
}
