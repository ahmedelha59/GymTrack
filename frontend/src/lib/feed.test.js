import { describe, expect, it } from 'vitest'
import { dayState, routineFromPost, liftHistory, workoutOfLift, activitySection } from './feed.ts'

const BENCH = '0025', SQUAT = '0043'
const TODAY = '2026-12-24'   // a Thursday
const set = (w, r) => ({ w, r, done: true })
const S = more => ({ unit: 'kg', workouts: [], routines: [], week: {}, dayPlan: {}, bodyweight: [], customEx: [], active: null, ...more })
const push = { id: 'r1', name: 'Push', ex: [{ id: BENCH, sets: 3, reps: 5, mode: 'reps' }] }
const done = { id: 'w1', d: TODAY, name: 'Push', end: 2, routineIds: ['r1'], prs: [BENCH], entries: [{ id: BENCH, sets: [set(100, 5)] }] }

describe('today on one row', () => {
  it('goes from the session to do, to the one running, to the one done', () => {
    const plan = { routines: [push], week: { 4: ['r1'] } }
    expect(dayState(S(plan), TODAY)).toEqual({ k: 'next', ids: ['r1'], title: 'Push' })
    expect(dayState(S({ ...plan, active: { name: 'Push' } }), TODAY)).toEqual({ k: 'live', title: 'Push' })
    expect(dayState(S({ ...plan, active: { name: 'Push', editingWorkoutId: 'x' } }), TODAY).k).toBe('edit')
    expect(dayState(S({ ...plan, workouts: [done] }), TODAY)).toMatchObject({ k: 'done', title: 'Push', prs: 1, w: { id: 'w1' } })
  })
  it('a day off names the next session, and a new profile has nothing yet', () => {
    expect(dayState(S({ routines: [push], week: { 5: ['r1'] } }), TODAY)).toEqual({ k: 'rest', next: { weekday: 5, name: 'Push' } })
    expect(dayState(S(), TODAY)).toEqual({ k: 'new' })
  })
  it('a day trained separately asks for the session left', () => {
    const pull = { ...push, id: 'r2', name: 'Pull' }
    expect(dayState(S({ routines: [push, pull], week: { 4: ['r1', 'r2'] }, weekApart: { 4: true }, workouts: [done] }), TODAY)).toMatchObject({ k: 'next', ids: ['r2'], title: 'Pull' })
  })
})

it('copies a published workout without its weights, and counts what I do not have', () => {
  const { routine, missing } = routineFromPost(S(), { title: 'Upper', ex: [{ id: BENCH, w: 140, u: 'kg', r: 6, sets: 4 }, { id: 'their-own', n: 'Machine', w: 20, u: 'kg', r: 8, sets: 3 }] }, 'Upper', () => 'new')
  expect([routine.id, routine.name, routine.ex.length, missing]).toEqual(['new', 'Upper', 1, 1])
  expect(routine.ex[0]).toMatchObject({ id: BENCH, sets: 4, reps: 6 })
  expect(JSON.stringify(routine)).not.toContain('140')
  expect(routineFromPost(S(), { ex: [{ id: 'x', n: 'X', w: 1, u: 'kg', r: 1, sets: 1 }] }, 'X').routine).toBe(null)
})

it('my best set over time, by load, else by reps', () => {
  const wk = (id, d, w, r) => ({ id, d, entries: [{ id: BENCH, sets: [set(60, 10), set(w, r)] }] })
  const st = S({ workouts: [wk('b', '2026-12-15', 105, 3), wk('a', '2026-12-01', 100, 5), { id: 'c', d: '2026-12-16', entries: [{ id: SQUAT, sets: [set(0, 12)] }] }] })
  expect(liftHistory(st, BENCH).map(p => [p.d, p.y])).toEqual([['2026-12-01', 100], ['2026-12-15', 105]])
  expect(liftHistory(st, SQUAT).map(p => p.y)).toEqual([12])
  expect(liftHistory(st, 'nope')).toEqual([])
  expect(workoutOfLift(st, { id: BENCH, d: '2026-12-15' }).id).toBe('b')
  expect(workoutOfLift(st, { id: BENCH, d: '2026-12-16' })).toBe(null)
})

it('sorts activity into requests, today, this week and before', () => {
  const now = new Date(2026, 11, 24, 15).getTime(), at = h => now - h * 3600e3
  expect([['request', 400], ['react', 2], ['react', 20], ['comment', 24 * 9]].map(([k, h]) => activitySection({ k, at: at(h) }, now))).toEqual(['asks', 'today', 'week', 'before'])
})
