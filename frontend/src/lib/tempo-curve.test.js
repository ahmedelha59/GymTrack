import { describe, expect, it } from 'vitest'
import { EXDB } from './exercises-data.js'
import { tempoSteps, tutSec } from './tempo.js'
import { repHoldSteps } from './rep-hold.ts'
import { curveSegs, curveEnd, levelAt, curvePath, windowSec, repStarts, liftsFirst } from './tempo-curve.ts'

const segs = (tempo, reps, liftFirst) => curveSegs(tempoSteps(tempo, reps, liftFirst))
const BOX = { pxPerSec: 10, top: 0, bottom: 100, lead: 2, tail: 3 }

describe('the tempo curve', () => {
  it('3-1-1-0 falls for three seconds, sits one, climbs for one', () => {
    const s = segs('3-1-1-0', 2)
    expect(levelAt(s, -1)).toBe(1)
    expect(levelAt(s, 1.5)).toBeCloseTo(0.5)
    expect(levelAt(s, 3)).toBeCloseTo(0)
    expect(levelAt(s, 3.7)).toBe(0)
    expect(levelAt(s, 4.5)).toBeCloseTo(0.5)
    expect(levelAt(s, 5)).toBeCloseTo(1)
    expect(levelAt(s, 6.5)).toBeCloseTo(0.5) // the second rep, five seconds on
    expect(levelAt(s, 99)).toBe(1)
    expect(curveEnd(s)).toBe(10)
  })
  it('a slower tempo is a wider curve', () => {
    expect(curveEnd(segs('5-0-1-0', 3))).toBeGreaterThan(curveEnd(segs('2-0-1-0', 3)))
    expect(windowSec(segs('1-0-1-0', 5))).toBe(5)
    expect(windowSec(segs('3-1-1-0', 8))).toBeCloseTo(11)
    expect(windowSec(segs('9-9-9-9', 2))).toBe(14)
  })
  it('starts at the bottom and climbs when the lift comes first', () => {
    const steps = tempoSteps('3-1-1-2', 2, true)
    expect(steps.slice(0, 4).map(s => s.phase)).toEqual(['up', 'top', 'down', 'bottom'])
    const s = curveSegs(steps)
    expect(levelAt(s, 0)).toBe(0)
    expect(levelAt(s, 1)).toBeCloseTo(1)
    expect(curveEnd(s)).toBe(tutSec('3-1-1-2', 2))
  })
  it('holds are plateaus with a quick way up and down', () => {
    const s = curveSegs(repHoldSteps(3, 2))
    expect(levelAt(s, 0)).toBe(0)
    expect(levelAt(s, 1)).toBe(1)
    expect(levelAt(s, 4.5)).toBe(0)
  })
  it('a tempo with no way back still moves every rep', () => {
    const s = segs('0-0-2-0', 2)
    expect(levelAt(s, 2.01)).toBeLessThan(0.05)
    expect(levelAt(s, 3)).toBeCloseTo(0.5)
  })
  it('draws one path from the lead to the tail', () => {
    const d = curvePath(segs('3-1-1-0', 1), BOX)
    expect(d).toBe('M-20 0H0C10.9 0 19.1 100 30 100H30H40C43.6 100 46.4 0 50 0H50H80')
    expect(curvePath([], BOX)).toBe('')
    expect(levelAt([], 1)).toBe(0)
  })
  it('knows where each rep starts', () => {
    expect(repStarts(segs('3-1-1-0', 3))).toEqual([{ rep: 1, at: 0 }, { rep: 2, at: 5 }, { rep: 3, at: 10 }])
  })
})

describe('liftsFirst, on the catalogue', () => {
  const first = n => { const ex = EXDB.find(e => e.n === n); if (!ex) throw new Error('not in the catalogue: ' + n); return liftsFirst(ex) }
  it('pulls, curls, pushdowns, deadlifts and machine chest work start with the lift', () => {
    for (const n of ['pull-up', 'barbell curl', 'barbell bent over row', 'dumbbell lateral raise', 'barbell deadlift', 'lever leg extension', 'lever seated leg curl', 'cable triceps pushdown (v-bar)', 'lever chest press', 'wide grip pull up on dip cage']) expect(first(n), n).toBe(true)
  })
  it('free presses, squats, dips, lunges and skull crushers start with the lowering', () => {
    for (const n of ['barbell bench press', 'dumbbell incline bench press', 'dumbbell decline hammer press', 'barbell full squat', 'push-up', 'chest dip', 'triceps dip', 'dumbbell lunge', 'barbell romanian deadlift', 'dumbbell fly', 'barbell pullover']) expect(first(n), n).toBe(false)
  })
  it('one of your own, or an unknown one, keeps the written order', () => {
    expect(liftsFirst({ n: 'Tirage', tg: 'lats', custom: true })).toBe(false)
    expect(liftsFirst(null)).toBe(false)
  })
})
