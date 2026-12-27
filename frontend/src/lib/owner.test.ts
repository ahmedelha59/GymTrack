import { describe, it, expect } from 'vitest'
import { keyFigures, byDay, funnel, weeksOf, pick, minutesADay, audience, referrals, monthUsd, type Person } from './owner.ts'

const at = (o: Record<number, number>) => Array.from({ length: 30 }, (_, i) => o[29 - i] || 0)
const person = (p: Partial<Person>): Person => ({ id: 'x', name: '', joined: 50, last: 0, on: '', dev: '', app: false, push: false, total: 0, s: at({}), m: at({}), o: at({}), q: at({}), usd: at({}), tk: [0, 0, 0, 0], by: '', kids: 0, pend: 0, sc: 0, st: 'reg', ...p })
const A = person({ h: 'CEO', name: 'Élise', on: 'train', total: 9, s: at({ 0: 1, 6: 1, 7: 1, 27: 2 }), m: at({ 0: 1800, 1: 600 }), o: at({ 0: 2, 1: 1 }), q: at({ 0: 3 }), usd: at({ 0: 0.01 }), sc: 80, st: 'loyal' })
const B = person({ h: 'yanis.lift', joined: 3, last: 2, total: 1, s: at({ 2: 1 }), sc: 20 })
const C = person({ name: 'Old Name', last: -1, joined: 12, st: 'never', kids: 2 })
const all = [A, B, C]

describe('the figures of the admin panel', () => {
  it('adds up a period', () => {
    expect(keyFigures(all, 7)).toEqual({ accounts: 3, fresh: 1, active: 2, here: 1, training: 1, workouts: 3, minutes: 20, asks: 3, usd: 0.01 })
    expect(keyFigures(all, 30)).toMatchObject({ fresh: 2, workouts: 6 })
    // Not one minute measured yet is not "0 minutes".
    expect(minutesADay([B, C], 30)).toBeNull()
  })
  it('counts people by day, by an opening or by a workout alone', () => {
    const d = byDay(all, 7)
    expect(d).toHaveLength(7)
    expect(d.map(x => x.people)).toEqual([1, 0, 0, 0, 1, 1, 1])
    expect(d.at(-1)).toMatchObject({ ago: 0, workouts: 1, asks: 3 })
    expect(d[0]?.ago).toBe(6)
    expect(byDay(all, 30).reduce((n, x) => n + x.workouts, 0)).toBe(6)
  })
  it('shows where people stop, and a person\'s last four weeks', () => {
    expect(funnel(all)).toEqual([3, 2, 1, 2])
    expect(weeksOf(A)).toEqual([2, 0, 1, 2])
  })
  it('finds and sorts accounts', () => {
    const names = (o: Parameters<typeof pick>[1]) => pick(all, o).map(p => p.h || p.name)
    expect(names({})).toEqual(['CEO', 'yanis.lift', 'Old Name'])
    expect(names({ words: ' elise' })).toEqual(['CEO'])
    expect(names({ filter: 'on' })).toEqual(['CEO'])
    expect(names({ filter: 'never' })).toEqual(['Old Name'])
    expect(names({ order: 'new' })).toEqual(['yanis.lift', 'Old Name', 'CEO'])
    expect(names({ order: 'kids' })[0]).toBe('Old Name')
    expect(names({ order: 'last' })).toEqual(['CEO', 'yanis.lift', 'Old Name'])
  })
  it('knows who an announcement reaches, who brings people, and the month\'s cost', () => {
    const list = [{ ...A, id: 'a', push: true, kids: 2 }, { ...B, id: 'b', push: true, off: true, by: 'a' }, { ...C, id: 'c', push: true, by: 'a' }]
    expect(audience(list, 'all').map(p => p.id)).toEqual(['a', 'c'])
    expect(audience(list, 'never').map(p => p.id)).toEqual(['c'])
    expect(referrals(list).map(x => [x.p.id, x.kids, x.train])).toEqual([['a', 2, 1], ['c', 2, 0]])
    const cost = [person({ usd: at({ 0: 1, 1: 2, 2: 4 }) })]
    expect([monthUsd(cost, '2026-12-01'), monthUsd(cost, '2026-12-02'), monthUsd(cost, '2026-12-26')]).toEqual([1, 3, 7])
  })
})
