import { describe, expect, it } from 'vitest'
import { setTut, entryTut, workoutTut, lastTut, fmtTut } from './tut.js'

const target = { tempo: '3-1-1-0' } // 5 s a rep
describe('time under tension', () => {
  it('counts ticked work sets at the exercise tempo, a set tempo wins, warm-ups and open sets do not', () => {
    const e = { id: 'x', target, sets: [
      { r: 5, w: 40, phase: 'warmup', done: true },
      { r: 8, w: 60, done: true },
      { r: 6, w: 60, done: true, tempo: '4-0-1-0' },
      { r: 8, w: 60, done: false },
    ] }
    expect(entryTut(e)).toBe(8 * 5 + 6 * 5)
  })
  it('a per-side set counts each side it ticked', () => {
    const row = { sides: { L: { r: 8, done: true }, R: { r: 7, done: false } } }
    expect(setTut(target, row)).toBe(40)
  })
  it('no tempo, no time under tension', () => {
    expect(entryTut({ id: 'x', target: {}, sets: [{ r: 10, done: true }] })).toBe(0)
  })
  it('sums a workout and finds the last session of an exercise before a time', () => {
    const w1 = { start: 1000, d: '2026-12-10', entries: [{ id: 'x', target, sets: [{ r: 8, done: true }] }] }
    const w2 = { start: 2000, d: '2026-12-15', entries: [{ id: 'x', target, sets: [{ r: 10, done: true }] }, { id: 'y', target, sets: [{ r: 2, done: true }] }] }
    expect(workoutTut(w2)).toBe(60)
    expect(lastTut([w1, w2], 'x', 3000)).toEqual({ at: 2000, d: '2026-12-15', sec: 50 })
    expect(lastTut([w1, w2], 'x', 2000)).toEqual({ at: 1000, d: '2026-12-10', sec: 40 })
    expect(lastTut([w1, w2], 'z')).toBeNull()
  })
  it('reads seconds, then minutes', () => {
    expect(fmtTut(42)).toBe('42 s')
    expect(fmtTut(65)).toBe('1 min 05')
  })
})
