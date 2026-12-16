import { describe, it, expect } from 'vitest'
import { asMaxTest } from './session-start.js'

const done = (w, r) => ({ w, r, done: true })
const S = (pending, extra = {}) => ({
  unit: 'kg',
  workouts: [{ id: 'a', d: '2026-11-01', entries: [{ id: '0025', sets: [done(100, 5), done(100, 5)] }] }],
  routines: [], maxTestPending: pending, ...extra,
})
const entry = (sets, target = { weight: 100, reps: 5 }) => ({ id: '0025', sets, target, plan: { policy: 'linear', kind: 'up', why: ['x'] } })

describe('asMaxTest (a planned max test in place of the prescription)', () => {
  it('leaves an exercise without a planned test alone', () => {
    const e = entry([{ w: 102.5, r: 5, done: false }])
    expect(asMaxTest(S(null), e, { id: '0025', mode: 'reps', reps: 5 })).toBe(e)
  })
  it('a loaded lift ramps to single attempts around its best estimate, out of progression', () => {
    const out = asMaxTest(S({ '0025': { kind: 'load' } }), entry([{ w: 102.5, r: 5, done: false }]), { id: '0025', mode: 'reps', reps: 5 })
    expect(out.test).toBe('load')
    expect(out.noProg).toBe(true)
    expect(out.plan.kind).toBe('test')
    const tries = out.sets.filter(s => s.phase !== 'warmup')
    expect(tries.every(s => s.r === 1)).toBe(true)
    expect(tries[1].w).toBeGreaterThan(100)
    expect(out.sets.filter(s => s.phase === 'warmup').length).toBeGreaterThan(2)
  })
  it('a bodyweight exercise tests its reps, a hold its time', () => {
    const reps = asMaxTest(S({ '0025': { kind: 'reps' } }), entry([{ w: 0, r: 8, done: false }], { reps: 8 }), { id: '0025', mode: 'reps', reps: 8 })
    expect(reps.test).toBe('reps')
    expect(reps.sets.at(-1)).toMatchObject({ failure: true })
    const hold = asMaxTest(S({ '0025': { kind: 'time' } }), entry([{ sec: 45, done: false }], { sec: 45 }), { id: '0025', mode: 'time', sec: 45 })
    expect(hold.test).toBe('time')
    expect(hold.sets).toEqual([{ sec: 45, done: false, failure: true }])
  })
})
