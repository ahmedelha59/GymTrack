import { describe, expect, it } from 'vitest'
import { bestLifts, featured, myFeatured, overallLevel, socialStats, agedStats, versus, postOf, publishable, liftText, liftFigure, handleFrom, HANDLE_RE } from './social-stats.ts'
import { cleanStats, cleanPost } from '../../../netlify/social-core.mjs'

const BENCH = '0025', SQUAT = '0043', DEAD = '0032', CURL = '0031'
const set = (w, r, more = {}) => ({ w, r, done: true, ...more })
const wk = (id, d, entries, more = {}) => ({ id, d, name: id, start: Date.parse(d + 'T18:00:00'), end: Date.parse(d + 'T19:10:00'), entries, prs: [], ...more })
const S = (workouts, more = {}) => ({ unit: 'kg', workouts, routines: [], bodyweight: [], customEx: [], ...more })
const TODAY = '2026-12-24'   // a Thursday

const base = () => S([
  wk('a', '2026-12-08', [{ id: BENCH, sets: [set(60, 10, { warmup: true }), set(115, 1), set(100, 5)] }, { id: CURL, sets: [set(30, 10)] }]),
  wk('b', '2026-12-15', [{ id: SQUAT, sets: [set(160, 2)] }, { id: BENCH, sets: [set(110, 3)] }]),
  wk('c', '2026-12-22', [{ id: BENCH, sets: [set(120, 1), set(200, 5, { done: false })] }, { id: CURL, sets: [set(30, 12)] }], { prs: [BENCH, CURL] }),
])

describe('the lifts on top', () => {
  it('takes the best set done, no warm-up, the most trained first', () => {
    const best = bestLifts(base())
    expect(best[0]).toEqual({ id: BENCH, w: 120, u: 'kg', r: 1, d: '2026-12-22' })
    expect(best.find(l => l.id === CURL)).toMatchObject({ w: 30, r: 12 })
  })
  it('shows what was picked, else the key lifts, else the big graded lifts', () => {
    const best = bestLifts(base())
    expect(featured(best).map(l => l.id)).toEqual([SQUAT, BENCH, CURL])
    expect(featured(best, [CURL]).map(l => l.id)).toEqual([CURL])
    expect(featured(best, [], [CURL])[0].id).toBe(CURL)
    // A pick never trained since falls back rather than leaving nothing.
    expect(myFeatured(base(), best, [DEAD]).length).toBe(3)
  })
  it('names a lift the way it was loaded', () => {
    const reps = n => n + ' reps'
    expect(liftText({ id: 'x', w: 120, u: 'kg', r: 1 }, reps)).toBe('120 kg × 1')
    expect(liftText({ id: 'x', w: 30, u: 'kg', r: 5, bw: true }, reps)).toBe('+30 kg × 5')
    expect(liftText({ id: 'x', w: 0, u: 'kg', r: 12 }, reps)).toBe('12 reps')
    expect(liftFigure({ id: 'x', w: 0, u: 'kg', sec: 90 })).toEqual({ big: '90', unit: 's' })
  })
})

describe('the stats sent', () => {
  it('counts eight weeks and eighteen of days, this week last', () => {
    const s = socialStats(base(), TODAY)
    expect(s.n).toBe(3)
    expect(s.act.dur).toEqual([0, 0, 0, 0, 0, 70, 70, 70])
    expect(s.act.reps.slice(-3)).toEqual([16, 5, 13])
    expect(s.act.vol.at(-1)).toBe(120 + 360)
    expect(s.days).toHaveLength(126)
    expect(s.days.slice(-7)).toBe('0100000')   // Monday first: Tuesday the 22nd
    expect(s.end).toBe('2026-12-21')
    expect(s.recs.map(r => r.id)).toEqual([BENCH, CURL])
  })
  it('gives one level, from the middle graded lift, and never the body weight', () => {
    const st = { ...base(), bodyweight: [{ d: '2026-12-01', w: 80, t: Date.parse('2026-12-01') }] }
    expect(['beginner', 'novice', 'intermediate', 'advanced', 'elite']).toContain(overallLevel(st))
    const s = socialStats(st, TODAY)
    expect(JSON.stringify(s)).not.toMatch(/bodyweight|"80"|:80[,}]/)
    expect(overallLevel(base())).toBe(null)
  })
  it('passes the server unchanged', () => {
    const s = socialStats(base(), TODAY)
    expect(cleanStats(s)).toEqual(s)
    const p = postOf(base(), base().workouts[2], { prs: [BENCH], full: true })
    expect(cleanPost(p)).toEqual(p)
  })
  it('ages with the weeks since', () => {
    const s = { ...socialStats(base(), TODAY), streak: 3 }
    expect(agedStats(s, TODAY)).toBe(s)
    const next = agedStats(s, '2026-12-28')
    expect(next.act.dur).toEqual([0, 0, 0, 0, 70, 70, 70, 0])
    expect(next.streak).toBe(3)
    expect(next.days.slice(-14)).toBe('01000000000000')
    expect(agedStats(s, '2027-01-04').streak).toBe(0)
    expect(agedStats(s, '2028-01-04').days).toBe('0'.repeat(126))
  })
  it('takes an empty profile', () => {
    const s = socialStats(S([]), TODAY)
    expect([s.n, s.best, s.recs]).toEqual([0, [], []])
  })
})

describe('side by side', () => {
  it('compares what both did, across units', () => {
    const v = versus([{ id: BENCH, w: 120, u: 'kg', r: 1 }, { id: SQUAT, w: 160, u: 'kg', r: 1 }, { id: 'pull', w: 0, u: 'kg', r: 12 }],
      [{ id: SQUAT, w: 396.8, u: 'lb', r: 1 }, { id: DEAD, w: 200, u: 'kg', r: 1 }, { id: BENCH, w: 110, u: 'kg', r: 1 }, { id: 'pull', w: 0, u: 'kg', r: 12 }])
    expect(v.map(x => [x.id, x.win])).toEqual([[SQUAT, 'them'], [BENCH, 'me'], ['pull', 'draw']])
    expect(v[1].share).toBe(52)
    expect(versus([], [{ id: BENCH, w: 1, u: 'kg', r: 1 }])).toEqual([])
  })
})

describe('a post', () => {
  it('says what a record gained over the best before it', () => {
    const st = base()
    const p = postOf(st, st.workouts[2], { prs: [BENCH, CURL] })
    expect(p).toMatchObject({ title: 'c', dur: 70, sets: 2, vol: 480 })
    expect(p.prs).toEqual([{ id: BENCH, w: 120, u: 'kg', r: 1, up: 5 }, { id: CURL, w: 30, u: 'kg', r: 12, upr: 2 }])
    expect('ex' in p).toBe(false)
    expect(postOf(st, st.workouts[2], { full: true }).ex.map(e => [e.id, e.sets])).toEqual([[BENCH, 1], [CURL, 1]])
    // The first time has nothing to beat.
    expect(postOf(st, st.workouts[1], { prs: [SQUAT] }).prs[0]).toEqual({ id: SQUAT, w: 160, u: 'kg', r: 2 })
    expect(publishable(st.workouts[2])).toEqual([BENCH, CURL])
  })
})

it('starts a handle from the sign-up name', () => {
  expect(handleFrom('Ahmed Él-Hariri')).toBe('ahmed.el.hariri')
  expect(handleFrom('someone@mail.test')).toBe('someone')
  expect(handleFrom('李')).toBe('')
  expect(HANDLE_RE.test(handleFrom('__Yanis__ le Grand Bonhomme'))).toBe(true)
})
