import { describe, it, expect } from 'vitest'
import { ownPlan } from './duo-plan.ts'
import { buildSessionEntry } from './session-start.js'
import { duoPlan } from './gymbros.ts'
import { cleanPlan } from '../../../netlify/duo-core.mjs'

const base = { unit: 'kg', routines: [], workouts: [], exWeights: {}, customEx: [] }
const own = (over, extra) => ({ ...base, routines: [{ id: 'r1', name: 'Upper 1', ex: [{ id: 'one', sets: 3, reps: 20, mode: 'reps', side: true, weight: 7.5, tempo: '3010', ...over }] }], ...extra })

describe('ownPlan: a session together with my own settings', () => {
  it('keeps left and right through the whole trip, even in a plan shared before it said so', () => {
    const S = own()
    for (const plan of [cleanPlan(duoPlan(S.routines)), [{ id: 'one', sets: 3, reps: 20 }]]) {
      const { cfgs: [cfg], rid } = ownPlan(S, plan, 'Upper 1')
      expect([rid, cfg.rid]).toEqual(['r1', 'r1'])
      expect(cfg).toMatchObject({ id: 'one', sets: 3, reps: 20, side: true, mode: 'reps', tempo: '3010' })
      const { sets } = buildSessionEntry(S, 'one', cfg, null)
      expect(sets).toHaveLength(3)
      for (const s of sets) expect([s.sides?.L?.r, s.sides?.R?.r, s.r]).toEqual([10, 10, 20])
    }
  })
  it('opens with both sides again after a session that lost them', () => {
    const S = own({}, { workouts: [{ id: 'w', d: '2027-01-01', start: 1, entries: [{ id: 'one', target: { id: 'one', sets: 1, reps: 20 }, sets: [{ w: 7.5, r: 20, done: true }] }] }] })
    const { cfgs: [cfg] } = ownPlan(S, [{ id: 'one', sets: 1, reps: 20, side: true }], 'Upper 1')
    const [s] = buildSessionEntry(S, 'one', cfg, null).sets
    expect([s.sides?.L?.r, s.sides?.R?.r, s.sides?.L?.w]).toEqual([10, 10, 7.5])
  })
  it('counts reps my way when my gymbro does it the other way', () => {
    expect(ownPlan(own(), [{ id: 'one', sets: 3, reps: 10, side: false }]).cfgs[0]).toMatchObject({ reps: 20, side: true })
    const both = ownPlan(own({ side: undefined }), [{ id: 'one', sets: 3, reps: 20, side: true }]).cfgs[0]
    expect(both.reps).toBe(10)
    expect(both.side).toBeUndefined()
  })
  it('takes the gymbro’s way for an exercise that is new to me, and keeps a hold a hold', () => {
    expect(ownPlan(base, [{ id: 'new', sets: 2, reps: 16, side: true, mode: 'reps' }]).cfgs[0]).toEqual({ id: 'new', sets: 2, reps: 16, side: true, mode: 'reps' })
    expect(ownPlan(base, [{ id: 'new', sets: 2, sec: 40 }]).cfgs[0]).toEqual({ id: 'new', sets: 2, sec: 40, mode: 'time' })
    expect(ownPlan(base, null)).toEqual({ cfgs: [], rid: null })
  })
  it('stands for my routine of that name only when the exercises are mostly the same', () => {
    const ex = ids => ids.map(id => ({ id, sets: 3, reps: 10 }))
    const S = { ...base, prog: 'p', progs: { p: { id: 'p' } }, routines: [
      { id: 'old', name: 'Lower 2', ex: ex(['a', 'b']) }, { id: 'new', name: 'Lower 2', prog: 'p', ex: ex(['a', 'b']) }, { id: 'up', name: 'Upper', ex: ex(['z']) }] }
    expect(ownPlan(S, ex(['a', 'b', 'c']), 'Lower 2').rid).toBe('new')
    expect(ownPlan(S, ex(['a', 'c', 'd']), 'Lower 2').rid).toBe(null)
    expect(ownPlan(S, ex(['a']), 'Else').rid).toBe(null)
  })
  it('the reps we agreed on win over mine, the same number leaves my range alone', () => {
    const S = own({ side: undefined, reps: 12, repsMin: 8, prog: 'double' })
    expect(ownPlan(S, [{ id: 'one', sets: 4, reps: 12, side: false }], 'Upper 1').cfgs[0]).toMatchObject({ sets: 4, reps: 12, repsMin: 8, prog: 'double' })
    const changed = ownPlan(S, [{ id: 'one', sets: 4, reps: 6, side: false }], 'Upper 1').cfgs[0]
    expect(changed.reps).toBe(6)
    expect(changed.repsMin).toBeUndefined()
  })
})
