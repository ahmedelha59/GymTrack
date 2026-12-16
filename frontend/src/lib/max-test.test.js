import { describe, it, expect } from 'vitest'
import {
  testKindOf, loadTestRows, repsTestRows, timeTestRows, testResultOf, testsOf, maxTestDue,
  withPendingTest, testsDone, MIN_GAP_DAYS,
} from './max-test.ts'

const wk = (d, entry) => ({ id: d, d, entries: [entry] })
const done = (w, r) => ({ w, r, done: true })
const bench = (d, w, r, extra = {}) => wk(d, { id: 'bench', sets: [done(w, r), done(w, r)], ...extra })

describe('testKindOf', () => {
  it('a hold tests its time', () => expect(testKindOf({ mode: 'time' }, false)).toBe('time'))
  it('bodyweight with no load tests its reps', () => expect(testKindOf({ mode: 'reps', weight: 0 }, true)).toBe('reps'))
  it('weighted dips test a 1RM', () => expect(testKindOf({ mode: 'reps', weight: 20 }, true)).toBe('load'))
  it('a barbell lift tests a 1RM', () => expect(testKindOf({ mode: 'reps', weight: 100 }, false)).toBe('load'))
})

describe('loadTestRows', () => {
  it('ramps up then tries singles around the estimate, on the step', () => {
    const rows = loadTestRows(100, 2.5, 20)
    const warm = rows.filter(r => r.phase === 'warmup')
    const tries = rows.filter(r => r.phase !== 'warmup')
    expect(warm.map(r => [r.w, r.r])).toEqual([[40, 5], [60, 3], [75, 2], [85, 1], [92.5, 1]])
    expect(tries.map(r => [r.w, r.r])).toEqual([[97.5, 1], [100, 1], [102.5, 1]])
    expect(rows.every(r => r.done === false)).toBe(true)
  })
  it('never goes under the bar, and every row is heavier than the one before', () => {
    const rows = loadTestRows(30, 2.5, 20)
    expect(Math.min(...rows.map(r => r.w))).toBe(20)
    rows.slice(1).forEach((r, i) => expect(r.w).toBeGreaterThan(rows[i].w))
  })
  it('on a coarse step an attempt never repeats the last warm-up', () => {
    const rows = loadTestRows(63, 5)
    const lastWarm = rows.filter(r => r.phase === 'warmup').at(-1).w
    const tries = rows.filter(r => r.phase !== 'warmup').map(r => r.w)
    expect(tries[0]).toBeGreaterThan(lastWarm)
    expect(tries).toEqual([...new Set(tries)])
    expect(tries).toHaveLength(3)
  })
  it('nothing without an estimate', () => expect(loadTestRows(0, 2.5)).toEqual([]))
})

describe('reps and time tests', () => {
  it('a reps test is a light set then one to failure at the best so far', () => {
    expect(repsTestRows(12)).toEqual([
      { w: null, r: 6, done: false, phase: 'warmup' },
      { w: null, r: 12, done: false, failure: true },
    ])
  })
  it('a hold test is one hold to failure', () => {
    expect(timeTestRows(60)).toEqual([{ sec: 60, done: false, failure: true }])
  })
})

describe('testResultOf', () => {
  it('a 1RM test reads its heaviest completed single', () => {
    const sets = [{ w: 60, r: 3, done: true, phase: 'warmup' }, done(97.5, 1), done(100, 1), { w: 102.5, r: 1, done: false }]
    expect(testResultOf('load', sets)).toEqual({ kind: 'load', w: 100, r: 1, e1rm: 100 })
  })
  it('a missed attempt (0 reps) does not count', () => {
    expect(testResultOf('load', [done(100, 1), done(105, 0)])).toMatchObject({ w: 100, e1rm: 100 })
  })
  it('a heavy set of more reps is an estimate', () => {
    const res = testResultOf('load', [done(100, 3)])
    expect(res.w).toBe(100)
    expect(res.e1rm).toBeGreaterThan(100)
  })
  it('reps and time take the best set', () => {
    expect(testResultOf('reps', [{ r: 6, done: true, phase: 'warmup' }, { r: 14, done: true }])).toEqual({ kind: 'reps', r: 14 })
    expect(testResultOf('time', [{ sec: 75, done: true }])).toEqual({ kind: 'time', sec: 75 })
  })
  it('nothing done, no result', () => expect(testResultOf('load', [{ w: 100, r: 1, done: false }])).toBeNull())
})

describe('testsOf', () => {
  it('reads every test of the exercise back from the workouts, oldest first', () => {
    const S = { workouts: [
      wk('2026-03-01', { id: 'bench', test: 'load', noProg: true, sets: [done(110, 1)] }),
      bench('2026-02-01', 90, 8),
      wk('2026-01-01', { id: 'bench', test: 'load', noProg: true, sets: [done(100, 1)] }),
    ] }
    expect(testsOf(S, 'bench').map(t => [t.d, t.e1rm])).toEqual([['2026-01-01', 100], ['2026-03-01', 110]])
  })
})

describe('maxTestDue', () => {
  const flat = ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', '2026-02-02'].map((d, i) => bench(d, i === 0 ? 100 : 95, 5))
  it('a stall: three sessions in a row without a better best set', () => {
    expect(maxTestDue({ workouts: flat }, 'bench', '2026-02-05')).toBe('stall')
  })
  it('not while the lifts still go up', () => {
    const up = ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', '2026-02-02'].map((d, i) => bench(d, 90 + i * 2.5, 5))
    expect(maxTestDue({ workouts: up }, 'bench', '2026-02-05')).toBeNull()
  })
  it('eight weeks of a lift never tested', () => {
    const up = ['2026-01-01', '2026-01-20', '2026-02-10', '2026-02-26'].map((d, i) => bench(d, 90 + i * 2.5, 5))
    expect(maxTestDue({ workouts: up }, 'bench', '2026-02-27')).toBe('new')
  })
  it('not before four sessions', () => {
    expect(maxTestDue({ workouts: flat.slice(0, 3) }, 'bench', '2026-06-01')).toBeNull()
  })
  it('never on a day the check-in says ill or rough', () => {
    expect(maxTestDue({ workouts: flat, dayForm: { '2026-02-05': { sick: true } } }, 'bench', '2026-02-05')).toBeNull()
  })
  it('never with one already planned', () => {
    expect(maxTestDue({ workouts: flat, maxTestPending: { bench: { kind: 'load' } } }, 'bench', '2026-02-05')).toBeNull()
  })
  it('not within three weeks of the last test, then a stall only counts after it', () => {
    const tested = [...flat, wk('2026-02-03', { id: 'bench', test: 'load', noProg: true, sets: [done(105, 1)] })]
    expect(maxTestDue({ workouts: tested }, 'bench', '2026-02-10')).toBeNull()
    expect(MIN_GAP_DAYS).toBe(21)
    expect(maxTestDue({ workouts: tested }, 'bench', '2026-03-01')).toBeNull()
  })
  it('a lift not tested for eight weeks', () => {
    const later = [wk('2026-01-01', { id: 'bench', test: 'load', noProg: true, sets: [done(105, 1)] }),
      ...['2026-01-10', '2026-01-20', '2026-02-01', '2026-02-20'].map((d, i) => bench(d, 90 + i * 2.5, 5))]
    expect(maxTestDue({ workouts: later }, 'bench', '2026-02-26')).toBe('stale')
  })
  it('a test session does not count as an ordinary one', () => {
    const S = { workouts: [...flat.slice(0, 3), wk('2026-01-26', { id: 'bench', test: 'load', noProg: true, sets: [done(100, 1)] })] }
    expect(maxTestDue(S, 'bench', '2026-06-01')).toBeNull()
  })
})

describe('pending tests', () => {
  it('plans and clears a test, dropping the map when empty', () => {
    const one = withPendingTest(null, 'bench', { kind: 'load', why: 'stall' }, 5)
    expect(one).toEqual({ bench: { kind: 'load', why: 'stall', at: 5 } })
    expect(withPendingTest(one, 'bench', null, 6)).toBeNull()
  })
  it('a finished workout clears the tests it carried out, not an untouched one', () => {
    expect(testsDone([
      { id: 'bench', test: 'load', sets: [done(100, 1)] },
      { id: 'squat', test: 'load', sets: [{ w: 140, r: 1, done: false }] },
      { id: 'row', sets: [done(60, 10)] },
    ])).toEqual(['bench'])
  })
})
