import { describe, it, expect } from 'vitest'
import { isFatigue, drained, topSet, weekSummary, summaryText } from './week-summary.ts'
import { sessionsFor, nextPrescription } from './progression.ts'

const set = (w, r, done = true, extra = {}) => ({ w, r, done, ...extra })
const t = (k, ...a) => k.replace(/\{(\d)\}/g, (_, i) => String(a[i]))

describe('the fatigue note', () => {
  it('is 1 to 5, and only a 5 is drained', () => {
    expect([0, 1, 5, 6, '3', null].map(isFatigue)).toEqual([false, true, true, false, false, false])
    expect(drained({ fatigue: 5 })).toBe(true)
    expect(drained({ fatigue: 4 })).toBe(false)
    expect(drained(null)).toBe(false)
  })
  it('a miss in a drained session does not count as a stall', () => {
    const ex = { id: '0025', mode: 'reps', sets: 3, reps: 5, weight: 100, prog: 'linear', inc: 2.5 }
    const S = (fatigue) => ({
      unit: 'kg', routines: [{ id: 'r', ex: [ex] }], exWeights: {},
      workouts: [{ id: 'a', d: '2026-12-10', ...(fatigue ? { fatigue } : {}), entries: [{ id: '0025', target: { weight: 100, reps: 5 }, sets: [set(100, 5), set(100, 3), set(100, 2)] }] }],
    })
    expect(sessionsFor(S(5), '0025', ex)[0].rough).toBe(true)
    expect(sessionsFor(S(null), '0025', ex)[0].rough).toBeUndefined()
    const tired = nextPrescription(S(5), ex)
    expect(tired.kind).toBe('hold')
    expect(tired.why[0]).toMatch(/rough day/)
    expect(nextPrescription(S(null), ex).why[0]).not.toMatch(/rough day/)
  })
})

describe('the week', () => {
  const S = {
    unit: 'kg',
    workouts: [
      { id: 'a', d: '2026-12-14', name: 'Lower 2', start: 1000, end: 3601000, fatigue: 4, note: 'Genou un peu raide',
        entries: [{ id: '0025', sets: [set(60, 5, true, { phase: 'warmup' }), set(140, 5), set(140, 6), set(130, 8)] }, { id: '0001', sets: [set(0, 12), set(0, 10, false)] }] },
      { id: 'b', d: '2026-12-16', name: 'Upper 3', fatigue: 2, entries: [{ id: '0100', test: 'load', sets: [set(100, 1), set(105, 1)] }] },
      { id: 'old', d: '2026-12-01', name: 'Old', fatigue: 5, entries: [{ id: '0025', sets: [set(1, 1)] }] },
    ],
    bodyweight: [{ d: '2026-12-11', w: 82.4 }, { d: '2026-12-16', w: 81.9 }, { d: '2026-11-20', w: 90 }],
    nutrition: { phase: 'cut' },
    food: { '2026-12-15': [{ id: 'x', t: 'a', kcal: 2000, p: 150 }], '2026-12-16': [{ id: 'y', t: 'b', kcal: 2400, p: 170 }] },
    dayForm: { '2026-12-15': { sick: true }, '2026-12-16': { tough: true }, '2026-11-01': { sick: true } },
  }
  it('reads the seven days ending today', () => {
    const w = weekSummary(S, '2026-12-16')
    expect(w.from).toBe('2026-12-10')
    expect(w.sessions.map(s => s.name)).toEqual(['Lower 2', 'Upper 3'])
    expect(w.sessions[0]).toMatchObject({ minutes: 60, fatigue: 4, note: 'Genou un peu raide' })
    expect(w.sessions[0].lifts).toEqual([{ id: '0025', top: '140×6', sets: 3, test: false }, { id: '0001', top: '12', sets: 1, test: false }])
    expect(w.sessions[1].lifts[0]).toMatchObject({ top: '105×1', test: true })
    expect(w.fatigueAvg).toBe(3)
    expect(w.weight).toEqual({ first: 82.4, last: 81.9 })
    expect(w.food).toMatchObject({ days: 2, kcalAvg: 2200, pAvg: 160, phase: 'cut' })
    expect([w.sickDays, w.roughDays]).toEqual([1, 1])
  })
  it('a hold reads as seconds', () => {
    expect(topSet({ id: 'p', sets: [{ sec: 45, done: true }, { sec: 60, done: true }] })).toBe('60 s')
    expect(topSet({ id: 'p', sets: [] })).toBeNull()
  })
  it('writes the week as text for the coach', () => {
    const text = summaryText(weekSummary(S, '2026-12-16'), { t, nameOf: id => 'Ex' + id })
    expect(text).toContain('My week, 2026-12-10 to 2026-12-16')
    expect(text).toContain('2 sessions · average fatigue 3/5')
    expect(text).toContain('• 2026-12-14 · Lower 2 · 60 min · fatigue 4/5')
    expect(text).toContain('  - Ex0025: 140×6 (3 sets)')
    expect(text).toContain('  - Ex0100: 105×1 (2 sets) · max test')
    expect(text).toContain('  Note: Genou un peu raide')
    expect(text).toContain('Body weight: 82.4 → 81.9 kg')
    expect(text).toContain('Food: 2 days logged, 2200 kcal and 160 g protein a day on average')
    expect(text).toContain('Ill on 1 days')
    expect(text).not.toMatch(/\n{3}/)
  })
})
