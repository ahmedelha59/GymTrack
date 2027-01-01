import { describe, it, expect } from 'vitest'
import { projectDay, nextPlanned, choices, lastDone, chooseDay, suggestedFor, dayBefore, workoutsOfDay, routineOfWorkout } from './day-view.ts'
import { effectiveRoutineIds } from './history.ts'

const T = '2027-01-01' // a Friday
const R = (id, prog) => ({ id, name: id.replace(/^old-/, ''), ex: [{ id: 'x' }], ...(prog ? { prog } : {}) })
const S = (over = {}) => ({
  routines: [R('U1', 'p'), R('L1', 'p'), R('old-U2'), R('U2', 'p'), R('L2', 'p'), R('U3', 'p')],
  prog: 'p', progs: { p: { id: 'p', seq: ['U1', 'L1', 'U2', 'L2', 'rest', 'U3'] } }, scheduleMode: 'rotation',
  rotation: { id: 'rot', sequence: ['U1', 'L1', 'U2', 'L2', 'rest', 'U3'], at: 0 },
  queue: { ids: ['U1', 'L1', 'U2', 'L2'], since: 1000, startsOn: T, label: '', rotationId: 'rot' },
  week: { 5: ['old-U2'] }, dayPlan: {}, workouts: [], ...over,
})
const w = (id, d, over) => ({ id: 'w' + d, d, start: 2000, name: id, routineIds: [id], entries: [], ...over })
const week = (s, n = 8) => Array.from({ length: n }, (_, i) => projectDay(s, `2027-01-0${i + 1}`, T).join('+') || '-')

describe('projectDay: the days to come, one session of the loop each', () => {
  it('walks the programme with its rest day, then starts over', () => {
    expect(week(S())).toEqual(['U1', 'L1', 'U2', 'L2', '-', 'U3', 'U1', 'L1'])
  })
  it('moves on once today is trained', () => {
    expect(week(S({ workouts: [w('U1', T)] })).slice(1, 6)).toEqual(['L1', 'U2', 'L2', '-', 'U3'])
    expect(nextPlanned(S({ workouts: [w('U1', T)] }), T)).toEqual({ iso: '2027-01-02', ids: ['L1'] })
  })
  it('a day off pushes the rest back, a session given another day is that day’s only', () => {
    expect(week(S({ dayPlan: { '2027-01-02': 'rest' } })).slice(0, 4)).toEqual(['U1', '-', 'L1', 'U2'])
    expect(week(S({ dayPlan: { '2027-01-03': 'L1' } })).slice(0, 5)).toEqual(['U1', 'U2', 'L1', 'L2', '-'])
  })
  it('choosing another session today keeps the one it replaces for later', () => {
    const s = S({ dayPlan: { [T]: 'L1' } })
    expect(week(s).slice(0, 4)).toEqual(['L1', 'U1', 'U2', 'L2'])
  })
  it('a pass started again after training still has its first session today', () => {
    const s = S({ workouts: [w('U1', T)] })
    s.queue = { ...s.queue, since: 3000, strict: true }
    expect(projectDay(s, T, T)).toEqual(['U1'])
    expect(projectDay(s, '2027-01-02', T)).toEqual(['L1'])
  })
  it('a fixed week reads as it always did', () => {
    const s = S({ prog: null, scheduleMode: 'week', rotation: null, queue: null })
    for (const d of ['2027-01-01', '2027-01-05', '2027-01-08']) expect(projectDay(s, d, T)).toEqual(effectiveRoutineIds(s, d, T))
    expect(projectDay(s, '2027-01-08', T)).toEqual(['old-U2'])
  })
  it('never loops for ever', () => {
    expect(projectDay(S({ rotation: { id: 'rot', sequence: [], at: 0 } }), '2028-01-01', T)).toEqual([])
    expect(projectDay(S({ dayPlan: { '2027-01-02': 'U1', '2027-01-03': 'L1' } }), '2027-01-04', T)).toHaveLength(1)
  })
})

describe('choosing a session', () => {
  it('offers the programme in its order, the old routines of the same names apart', () => {
    const c = choices(S())
    expect(c.main.map(r => r.id)).toEqual(['U1', 'L1', 'U2', 'L2', 'U3'])
    expect(c.others.map(r => r.id)).toEqual(['old-U2'])
    expect(choices(S({ prog: null })).main).toHaveLength(6)
  })
  it('writes the pick, clears it when it is what the day holds anyway, and says how to undo', () => {
    const s = S()
    expect(chooseDay(s, T, ['L1'], T)).toBe(null)
    expect(effectiveRoutineIds(s, T, T)).toEqual(['L1'])
    expect(suggestedFor(s, T, T)).toEqual(['U1'])
    expect(chooseDay(s, T, ['L1', 'U2'], T)).toEqual(['L1'])
    expect(effectiveRoutineIds(s, T, T)).toEqual(['L1', 'U2'])
    expect(chooseDay(s, T, ['U1'], T)).toEqual(['L1', 'U2'])
    expect(s.dayPlan[T]).toBeUndefined()
    chooseDay(s, T, [], T)
    expect(s.dayPlan[T]).toBe('rest')
    expect(chooseDay(s, T, ['L1'], T)).toBe('rest')
  })
})

describe('looking back', () => {
  const s = S({ workouts: [w('L1', '2026-12-24'), w('U1', '2026-12-23'), w('U1', '2026-12-30', { routineIds: [], start: 5 }), w('L2', '2026-12-30', { start: 9 })] })
  it('finds a day’s workouts, the day before, and when a routine was last done', () => {
    expect(workoutsOfDay(s, '2026-12-30').map(x => x.name)).toEqual(['U1', 'L2'])
    expect(dayBefore(s, '2026-12-30')).toBe('2026-12-24')
    expect(dayBefore(s, '2026-01-01')).toBe(null)
    expect(lastDone(s, s.routines[0])).toBe('2026-12-30')
    expect(lastDone(s, s.routines[5])).toBe(null)
  })
  it('knows the routine to do again, none for a freestyle one', () => {
    expect(routineOfWorkout(s, s.workouts[2])?.id).toBe('U1')
    expect(routineOfWorkout(s, w('x', T, { name: 'Libre', routineIds: [] }))).toBe(null)
    expect(routineOfWorkout(s, w('U1', T, { routineIds: ['deleted'] }))).toBe(null)
  })
})
