import { describe, it, expect } from 'vitest'
import { weekBars } from './week-bars.ts'

describe('weekBars: days trained in each of the last weeks', () => {
  it('counts days, oldest week first, this week last', () => {
    // Monday 2026-12-21 is the start of this week.
    const w = [{ d: '2026-12-21' }, { d: '2026-12-21' }, { d: '2026-12-22' }, { d: '2026-12-15' }, { d: '2026-10-01' }]
    const bars = weekBars(w, '2026-12-22', 1, 8)
    expect(bars).toHaveLength(8)
    expect(bars[7]).toBe(2)   // two days this week, the double session counted once
    expect(bars[6]).toBe(1)
    expect(bars.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0])   // October is older than 8 weeks
  })
  it('follows a Sunday-first week, and survives no workouts', () => {
    expect(weekBars([{ d: '2026-12-20' }], '2026-12-22', 0, 2)).toEqual([0, 1])
    expect(weekBars(null, '2026-12-22', 1, 3)).toEqual([0, 0, 0])
  })
})
