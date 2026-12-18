import { describe, it, expect } from 'vitest'
import { resultOf, compareBest, battleOf } from './battle.js'

const w = entries => ({ entries })

describe('a result of a session together', () => {
  it('best set, volume and sets per exercise; warm-ups and undone sets left out', () => {
    const r = resultOf(w([
      { id: 'bench', sets: [{ w: 60, r: 10, phase: 'warmup' }, { w: 100, r: 8 }, { w: 100, r: 6 }, { w: 110, r: 3, done: false }] },
      { id: 'dips', sets: [{ w: 0, r: 15 }, { w: 20, r: 8 }] },
      { id: 'none', sets: [{ w: 50, r: 5, done: false }] }
    ]), 'kg')
    expect(r).toEqual({
      ex: [{ id: 'bench', w: 100, r: 8, vol: 1400, sets: 2 }, { id: 'dips', w: 20, r: 8, vol: 160, sets: 2 }],
      vol: 1560, sets: 4, unit: 'kg'
    })
  })
})

describe('the battle', () => {
  const me = { ex: [{ id: 'bench', w: 100, r: 8 }, { id: 'squat', w: 140, r: 5 }, { id: 'curl', w: 20, r: 10 }], vol: 5000, sets: 9, unit: 'kg' }
  const them = { ex: [{ id: 'bench', w: 120, r: 3 }, { id: 'squat', w: 140, r: 6 }, { id: 'curl', w: 20, r: 10 }], vol: 5200, sets: 10, unit: 'kg' }

  it('a heavier best set wins the exercise; the same load goes to more reps; else a draw', () => {
    expect(compareBest({ w: 100, r: 8 }, { w: 120, r: 3 })).toBe(-1)
    expect(compareBest({ w: 140, r: 5 }, { w: 140, r: 6 })).toBe(-1)
    expect(compareBest({ w: 20, r: 10 }, { w: 20, r: 10 })).toBe(0)
    expect(compareBest({ w: 0, r: 15 }, null)).toBe(1)
  })

  it('pounds against kilograms: 225 lb is 102 kg', () => {
    expect(compareBest({ w: 225, r: 5 }, { w: 100, r: 5 }, 'lb', 'kg')).toBe(1)
    expect(battleOf({ ex: [], vol: 2205, unit: 'lb' }, { ex: [], vol: 1000, unit: 'kg' }, 'volume').vol).toEqual({ me: 1000, them: 1000 })
  })

  it('by points, by volume, or both (points, then volume)', () => {
    const max = battleOf(me, them, 'max')
    expect(max.points).toEqual({ me: 0, them: 2 })
    expect(max.rows.map(r => r.win)).toEqual(['them', 'them', 'draw'])
    expect(max.winner).toBe('them')
    expect(battleOf(me, { ...them, vol: 4000 }, 'volume').winner).toBe('me')
    expect(battleOf(me, them, 'both').winner).toBe('them')
    // Even on points: the volume decides.
    const even = { ...them, ex: [{ id: 'bench', w: 90, r: 8 }, { id: 'squat', w: 150, r: 5 }], vol: 4000 }
    const both = battleOf(me, even, 'both')
    expect(both.points).toEqual({ me: 2, them: 1 })
    expect(battleOf({ ...me, ex: me.ex.slice(0, 2) }, even, 'both').winner).toBe('me')
    expect(battleOf({ ex: [], vol: 100 }, { ex: [], vol: 100 }, 'both').winner).toBe('draw')
  })
})
