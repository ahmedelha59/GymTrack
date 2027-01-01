import { describe, it, expect } from 'vitest'
import { battlesOf, tally, standing, rivals } from './battles.ts'

const res = (w, vol = w * 10) => ({ ex: [{ id: 'bench', w, r: 5, vol, sets: 3 }], vol, sets: 3, unit: 'kg' })
const s = (id, date, mine, theirs, who = 'b', battle = { rule: 'both' }) => ({ id, date, time: '18:00', title: 'Upper', with: { id: who, handle: who }, me: res(mine), ...(theirs ? { them: res(theirs) } : {}), ...(battle ? { battle } : {}) })
const LIST = [s('1', '2026-12-01', 80, 100), s('2', '2026-12-10', 110, 100), s('3', '2026-12-20', 120, 100), s('4', '2026-12-15', 90, 90, 'c'), s('5', '2026-12-28', 90, null), s('6', '2026-12-29', 90, 80, 'b', null)]

describe('my battles', () => {
  const list = battlesOf(LIST)
  it('only those both finished, newest first, with who won', () => {
    expect(list.map(b => [b.id, b.won])).toEqual([['3', 'me'], ['4', 'draw'], ['2', 'me'], ['1', 'them']])
    expect(tally(list)).toEqual({ me: 2, them: 1, draw: 1 })
    expect(tally(battlesOf(LIST, 'c'))).toEqual({ me: 0, them: 0, draw: 1 })
    expect(battlesOf(null)).toEqual([])
  })
  it('where the two of us stood after each one', () => {
    expect(standing(list, LIST[0])).toEqual([0, 1])
    expect(standing(list, LIST[1])).toEqual([1, 1])
    expect(standing(list, LIST[2])).toEqual([2, 1])
  })
  it('who I battle the most first', () => { expect(rivals(list).map(m => m.id)).toEqual(['b', 'c']) })
})
