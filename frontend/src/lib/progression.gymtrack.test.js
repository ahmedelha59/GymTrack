// GymTrack's changes to progression: reps past the goal on a loaded linear lift earn a bigger
// jump (overshootSteps), and a miss on a rough day (the check-in: ill, rough conditions, a low
// score) neither counts as a stall nor ends one.
import { describe, it, expect } from 'vitest'
import { nextPrescription, overshootSteps, stallCount } from './progression.ts'

const BENCH = '0025'   // barbell bench press
const cfg = { id: BENCH, sets: 3, reps: 5, weight: 80, inc: 2.5, prog: 'linear' }
const day = i => '2026-01-0' + (i + 1)
const hist = (rows, extra = {}) => ({
  unit: 'kg',
  ...extra,
  workouts: rows.map((row, i) => ({
    d: day(i),
    entries: [{ id: BENCH, target: { sets: 3, reps: 5, weight: row[0] }, sets: row.slice(1).map(r => ({ w: row[0], r, done: true })) }]
  }))
})

describe('overshootSteps', () => {
  it('is the usual single step when the reps were what was asked', () => {
    expect(overshootSteps(80, 5, 5, 2.5)).toBe(1)
  })
  it('rounds the estimated max for the goal to whole steps', () => {
    expect(overshootSteps(80, 6, 5, 2.5)).toBe(1)   // 82.3 kg for 5: one step
    expect(overshootSteps(80, 7, 5, 2.5)).toBe(2)   // 84.6 kg for 5: two steps
  })
  it('never goes past two steps, however far the reps went', () => {
    expect(overshootSteps(80, 12, 5, 2.5)).toBe(2)
  })
  it('has nothing to say without a weight, a step or a goal', () => {
    expect(overshootSteps(0, 8, 5, 2.5)).toBe(1)
    expect(overshootSteps(80, 8, 0, 2.5)).toBe(1)
    expect(overshootSteps(80, 8, 5, 0)).toBe(1)
  })
})

describe('linear: reps past the goal at the same weight', () => {
  it('80 kg asked for 5, 7 in every set: the next is 85 kg, and the line says why', () => {
    const p = nextPrescription(hist([[80, 7, 7, 7]]), cfg)
    expect(p.kind).toBe('up')
    expect(p.weight).toBe(85)
    expect(p.why[0]).toMatch(/past the \{1\} asked/)
    expect(p.why.slice(1, 3)).toEqual([7, 5])
  })
  it('reads the weakest set: 7, 7, 6 is one step', () => {
    expect(nextPrescription(hist([[80, 7, 7, 6]]), cfg).weight).toBe(82.5)
  })
  it('exactly what was asked is the usual single step', () => {
    const p = nextPrescription(hist([[80, 5, 5, 5]]), cfg)
    expect(p.weight).toBe(82.5)
    expect(p.why[0]).toBe('Every rep last time. {0} {1} more.')
  })
  it('leaves double progression alone: the reps range already reads the extra reps', () => {
    const p = nextPrescription(hist([[80, 7, 7, 7]]), { ...cfg, prog: 'double', repsMin: 5, reps: 8 })
    expect(p.weight).toBe(80)
  })
})

describe('a miss on a rough day', () => {
  const misses = [[80, 5, 4, 3], [80, 5, 4, 3], [80, 5, 4, 3]]
  it('three misses in a row deload, as before', () => {
    expect(nextPrescription(hist(misses), cfg).kind).toBe('deload')
  })
  it('three misses with one of them on an ill day are two: no deload yet', () => {
    const p = nextPrescription(hist(misses, { dayForm: { [day(1)]: { sick: true } } }), cfg)
    expect(p.kind).toBe('hold')
    expect(p.weight).toBe(80)
  })
  it('a rough check-in score counts the same as a flag', () => {
    const rough = { sleep: 1, energy: 2 }
    expect(nextPrescription(hist(misses, { dayForm: { [day(2)]: rough } }), cfg).kind).toBe('hold')
  })
  it('after a miss on a rough day the line says it does not count', () => {
    const p = nextPrescription(hist(misses.slice(0, 1), { dayForm: { [day(0)]: { tough: true } } }), cfg)
    expect(p.kind).toBe('hold')
    expect(p.why).toEqual(['Last time was a rough day, so the miss does not count. Same again.'])
    expect(nextPrescription(hist(misses.slice(0, 1)), cfg).why[0]).toMatch(/^Missed reps last time/)
  })
  it('a good day stays a miss', () => {
    expect(nextPrescription(hist(misses, { dayForm: { [day(2)]: { sleep: 5, energy: 5 } } }), cfg).kind).toBe('deload')
  })
  it('a rough-day miss does not end the streak around it either', () => {
    expect(stallCount([{ ok: false }, { ok: false, rough: true }, { ok: false }])).toBe(2)
    expect(stallCount([{ ok: true }, { ok: false, rough: true }])).toBe(0)
  })
})
