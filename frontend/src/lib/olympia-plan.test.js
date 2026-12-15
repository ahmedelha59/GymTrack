import { describe, it, expect } from 'vitest'
import { OLYMPIA_PLAN, BUILT_IN_PLANS } from './olympia-plan.js'
import { parsePlan, mergePlan, applyPlanRotation } from './plan-share.js'
import { EXIDX } from './exercises.ts'
import { REST } from './rotation.js'

const fresh = () => ({ unit: 'kg', routines: [], week: {}, customEx: [] })

describe('Olympia Protocol 2026 built-in plan', () => {
  it('names only catalogue exercises, so nothing is dropped on import', () => {
    for (const r of OLYMPIA_PLAN.routines) for (const e of r.ex) expect(EXIDX[e.id], `${r.name} ${e.id}`).toBeTruthy()
    const b = parsePlan(OLYMPIA_PLAN, 'kg')
    expect(b.dropped).toBe(0)
    expect(b.routineCount).toBe(5)
    expect(BUILT_IN_PLANS.olympia).toBe(OLYMPIA_PLAN)
  })

  it('has no supersets: every exercise stands alone', () => {
    for (const r of OLYMPIA_PLAN.routines) for (const e of r.ex) expect(e.sg).toBeUndefined()
  })

  it('keeps the rep ranges on double progression', () => {
    const b = parsePlan(OLYMPIA_PLAN, 'kg')
    const press = b.routines[0].ex[1]
    expect(press).toMatchObject({ id: '0047', sets: 3, repsMin: 10, reps: 14, prog: 'double' })
  })

  it('imports as a loop with the two rest days, in the PDF order', () => {
    const s = fresh()
    const b = parsePlan(OLYMPIA_PLAN, 'kg')
    const res = mergePlan(s, b, { schedule: false, rename: true })
    expect(applyPlanRotation(s, b, res, '2026-12-15', 1)).toBe(true)
    const name = id => s.routines.find(r => r.id === id)?.name
    expect(s.rotation.sequence.map(x => (x === REST ? 'rest' : name(x)))).toEqual([
      'Olympia · Upper 1', 'Olympia · Lower 1', 'Olympia · Upper 2', 'rest',
      'Olympia · Lower 2', 'Olympia · Upper 3', 'rest',
    ])
    expect(s.queue.ids.length).toBeGreaterThan(0)
  })

  it('carries the starting weights from the sheet', () => {
    const b = parsePlan(OLYMPIA_PLAN, 'kg')
    const lower2 = b.routines.find(r => r.name === 'Olympia · Lower 2')
    expect(lower2.ex.map(e => e.weight)).toEqual([45, 100, 154, 50, 140])
  })

  it('can start the loop at Lower 2, then runs Upper 3 and goes on', () => {
    const s = fresh()
    const b = { ...parsePlan(OLYMPIA_PLAN, 'kg'), start: 'l2' }
    const res = mergePlan(s, b, { schedule: false, rename: true })
    expect(applyPlanRotation(s, b, res, '2026-12-15', 1)).toBe(true)
    const name = id => s.routines.find(r => r.id === id)?.name
    expect(s.rotation.at).toBe(4)
    expect(s.queue.ids.map(name)).toEqual(['Olympia · Lower 2', 'Olympia · Upper 3'])
  })

  it('drops loop entries that point at no routine in the file', () => {
    const b = parsePlan({ ...OLYMPIA_PLAN, rotation: { sequence: ['nope', REST], label: 'x' } }, 'kg')
    expect(b.rotation).toBeNull()
  })
})
