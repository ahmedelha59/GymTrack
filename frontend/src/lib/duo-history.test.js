import { describe, it, expect } from 'vitest'
import { duoStats, duoSeries } from './duo-history.js'
import { resultOf } from './battle.js'

const res = (rows, unit = 'kg') => ({
  ex: rows.map(([id, w, r, pr]) => ({ id, w, r, vol: w * r, sets: 1, ...(pr ? { pr: true } : {}) })),
  vol: rows.reduce((a, [, w, r]) => a + w * r, 0), sets: rows.length, unit
})

const sessions = [
  { id: '3', date: '2026-12-17', time: '18:00', battle: { rule: 'max' }, me: res([['bench', 105, 8, true]]), them: res([['bench', 100, 8]]) },
  { id: '2', date: '2026-12-10', time: '18:00', me: res([['bench', 100, 8], ['squat', 140, 5]]), them: res([['bench', 220, 8, true]], 'lb') },
  { id: '1', date: '2026-11-26', time: '18:00', battle: { rule: 'volume' }, me: res([['bench', 95, 8]]), them: res([['bench', 95, 10]]) },
]

describe('duo history', () => {
  it('counts the sessions, the weeks in a row, each one\'s volume and sets, and the battles', () => {
    const s = duoStats(sessions, '2026-12-18')
    expect(s.count).toBe(3)
    expect(s.weeks).toBe(2)   // this week and last; the week of the 3rd is not joined to them
    expect(s.vol.me).toBe(105 * 8 + 100 * 8 + 140 * 5 + 95 * 8)
    expect(s.vol.them).toBe(Math.round(100 * 8 + 220 * 8 * 0.45359237 + 95 * 10))
    expect(s.sets).toEqual({ me: 4, them: 3 })
    expect(s.battles).toEqual({ me: 1, them: 1, draw: 0 })
    expect(s.exercises).toEqual(['bench', 'squat'])
  })

  it('a week with no session yet still keeps last week\'s run; a gap of a week ends it', () => {
    expect(duoStats(sessions, '2026-12-23').weeks).toBe(2)
    expect(duoStats(sessions, '2027-01-05').weeks).toBe(0)
    expect(duoStats([], '2026-12-18')).toMatchObject({ count: 0, weeks: 0, records: [] })
  })

  it('lists the records each one broke, newest first', () => {
    expect(duoStats(sessions, '2026-12-18').records).toEqual([
      { who: 'me', date: '2026-12-17', id: 'bench', w: 105, r: 8, unit: 'kg' },
      { who: 'them', date: '2026-12-10', id: 'bench', w: 220, r: 8, unit: 'lb' },
    ])
  })

  it('draws both curves of one exercise oldest first, in the reader\'s unit', () => {
    const c = duoSeries(sessions, 'bench', 'kg')
    expect(c.me.map(p => p.y)).toEqual([95, 100, 105])
    expect(c.them.map(p => p.y)).toEqual([95, 99.8, 100])
    expect(duoSeries(sessions, 'squat', 'lb').me).toEqual([{ t: Date.parse('2026-12-10T12:00:00'), d: '2026-12-10', y: 308.6 }])
    expect(duoSeries(sessions, 'squat').them).toEqual([])
  })

  it('a finished workout says which exercises set a record', () => {
    const w = { entries: [{ id: 'bench', sets: [{ w: 100, r: 8, done: true }] }, { id: 'row', sets: [{ w: 60, r: 10, done: true }] }] }
    const r = resultOf(w, 'kg', ['bench'])
    expect(r.ex.find(e => e.id === 'bench').pr).toBe(true)
    expect(r.ex.find(e => e.id === 'row').pr).toBeUndefined()
  })
})
