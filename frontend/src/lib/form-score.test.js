import { describe, it, expect } from 'vitest'
import { readForm, isRough, roughOn, sickOn, formScore } from './form-score.ts'
import { withForm, dailyFormSource } from './daily-form.js'
import { excusedOn } from './day-notes.js'

describe('check-in flags (GymTrack)', () => {
  it('reads the two flags, true only when stored as true', () => {
    expect(readForm({ sick: true })).toMatchObject({ sick: true, sleep: null })
    expect(readForm({ sick: true })).not.toHaveProperty('tough')
    expect(readForm({ sick: 'yes', tough: 1 })).toBe(null)
  })
  it('either flag makes a rough day on its own, whatever the answers', () => {
    expect(isRough({ sick: true })).toBe(true)
    expect(isRough({ tough: true, sleep: 5, energy: 5 })).toBe(true)
    expect(isRough({ sleep: 5, energy: 5 })).toBe(false)
    expect(isRough({ sleep: 1, energy: 2 })).toBe(true)
  })
  it('the score still reads the answers only', () => {
    expect(formScore({ sick: true })).toBe(null)
    expect(formScore({ sick: true, sleep: 4 })).toBe(4)
  })
  it('withForm stores the flags that are on, and only those', () => {
    const map = withForm({}, '2026-12-15', { sleep: 3, sick: true, tough: false }, 1)
    expect(map['2026-12-15']).toEqual({ _ts: 1, sleep: 3, sick: true })
  })
  it('roughOn and sickOn read a profile by date', () => {
    const S = { dayForm: { '2026-12-15': { sick: true }, '2026-12-16': { tough: true } } }
    expect(roughOn(S, '2026-12-15')).toBe(true)
    expect(roughOn(S, '2026-12-16')).toBe(true)
    expect(sickOn(S, '2026-12-16')).toBe(false)
    expect(roughOn(S, '2026-12-17')).toBe(false)
    expect(roughOn(null, '2026-12-15')).toBe(false)
  })
  it('an ill day is excused: the reminder and the nudge leave it alone', () => {
    expect(excusedOn({ dayForm: { '2026-12-15': { sick: true } } }, '2026-12-15')).toBe(true)
    expect(excusedOn({ dayForm: { '2026-12-15': { tough: true } } }, '2026-12-15')).toBe(false)
  })
  it('the deload suggestion reads a flagged day as rough, and skips a day with no score', () => {
    const S = { modules: { health: true }, dayForm: { '2026-12-14': { sick: true }, '2026-12-15': { sleep: 5, energy: 5 } } }
    const days = dailyFormSource(S, '2026-12-01', '2026-12-31')
    expect(days).toEqual([{ d: '2026-12-14', score: 0 }, { d: '2026-12-15', score: 1 }])
  })
})
