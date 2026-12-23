import { describe, it, expect } from 'vitest'
import {
  makeProgram, createProgram, cycleOf, routinesOf, follow, unfollow, addRoutine, addRest, removeAt,
  repeatAt, moveAt, moveTo, copyRoutineTo, moveRoutineTo, deleteProgram, endedProgram, monthsAfter, setEnd, progsOf,
} from './gt-programs.js'

const T = '2026-12-18'
let n = 0
const id = () => 'x' + (++n)
const base = () => ({ workouts: [], routines: [{ id: 'oly1', name: 'Olympia Upper 1', ex: [] }], week: {}, dayPlan: {}, rotation: { id: 'rot0', sequence: ['oly1'], label: 'Olympia' }, queue: null, scheduleMode: 'rotation' })

describe('GymTrack programmes', () => {
  it('a new Upper/Lower has Upper, Lower and a rest day, routines empty and named', () => {
    const m = makeProgram('ul', { name: 'Mon UL', end: '2027-06-18', id })
    expect(m.prog.type).toBe('ul')
    expect(m.prog.end).toBe('2027-06-18')
    expect(m.routines.map(r => r.name)).toEqual(['Upper', 'Lower'])
    expect(m.routines.every(r => r.ex.length === 0 && r.prog === m.prog.id)).toBe(true)
    expect(m.prog.seq).toEqual([m.routines[0].id, m.routines[1].id, 'rest'])
  })

  it('split comes with Chest, Back, Arms, Legs; full body, HYROX and custom start empty', () => {
    expect(makeProgram('split', { id }).routines.map(r => r.name)).toEqual(['Chest', 'Back', 'Arms', 'Legs'])
    for (const k of ['full', 'hyrox', 'custom']) expect(makeProgram(k, { id }).prog.seq).toEqual([])
    expect(makeProgram('nope', { id }).prog.type).toBe('custom')
  })

  it('following one makes its cycle the rotation, and stopping gives the old loop back', () => {
    const s = base()
    const m = makeProgram('ul', { name: 'UL', id }); createProgram(s, m)
    follow(s, m.prog.id, T)
    expect(s.prog).toBe(m.prog.id)
    expect(s.rotation.sequence).toEqual(m.prog.seq)
    expect(s.rotation.label).toBe('UL')
    expect(s.rotationBefore.id).toBe('rot0')
    unfollow(s, T)
    expect(s.prog).toBe(null)
    expect(s.rotation.id).toBe('rot0')
    expect(s.routines.some(r => r.id === 'oly1')).toBe(true)
  })

  it('removing a rest day, repeating and moving change the followed rotation too', () => {
    const s = base()
    const m = makeProgram('ul', { id }); createProgram(s, m); follow(s, m.prog.id, T)
    const [u, l] = m.routines.map(r => r.id)
    removeAt(s, m.prog.id, 2, T)                      // no rest: Upper, Lower, Upper, Lower…
    expect(cycleOf(s, s.progs[m.prog.id])).toEqual([u, l])
    repeatAt(s, m.prog.id, 0, T); addRest(s, m.prog.id, T)
    expect(cycleOf(s, s.progs[m.prog.id])).toEqual([u, l, u, 'rest'])
    moveAt(s, m.prog.id, 3, -1, T)
    expect(s.rotation.sequence).toEqual([u, l, 'rest', u])
  })

  it('taking a routine out of the cycle for good deletes it; a repeated one stays', () => {
    const s = base()
    const m = makeProgram('ppl', { id }); createProgram(s, m)
    const [push] = m.routines.map(r => r.id)
    repeatAt(s, m.prog.id, 0, T)
    removeAt(s, m.prog.id, 0, T)
    expect(s.routines.some(r => r.id === push)).toBe(true)
    removeAt(s, m.prog.id, cycleOf(s, s.progs[m.prog.id]).indexOf(push), T)
    expect(s.routines.some(r => r.id === push)).toBe(false)
  })

  it('a routine copies to another programme with its exercises, as its own', () => {
    const s = base()
    const a = makeProgram('ul', { id }); createProgram(s, a)
    const b = makeProgram('custom', { name: 'UL avancé', id }); createProgram(s, b)
    const legs = a.routines[1]
    s.routines.find(r => r.id === legs.id).ex = [{ id: '0043', sets: 4 }]
    const copy = copyRoutineTo(s, legs.id, b.prog.id, T, id)
    expect(copy.prog).toBe(b.prog.id)
    expect(copy.ex).toEqual([{ id: '0043', sets: 4 }])
    copy.ex[0].sets = 5
    expect(s.routines.find(r => r.id === legs.id).ex[0].sets).toBe(4)
    expect(routinesOf(s, b.prog.id).map(r => r.id)).toEqual([copy.id])
    expect(cycleOf(s, s.progs[b.prog.id])).toEqual([copy.id])
  })

  it('a routine moves to another programme, out of the one it was in (or out of Other routines)', () => {
    const s = base()
    const a = makeProgram('ul', { id }); createProgram(s, a)
    const b = makeProgram('custom', { name: 'UL avancé', id }); createProgram(s, b)
    follow(s, a.prog.id, T)
    const upper = a.routines[0]
    repeatAt(s, a.prog.id, 0, T)   // Upper twice in the cycle
    expect(moveRoutineTo(s, upper.id, b.prog.id, T)).toBe(true)
    expect(s.routines.find(r => r.id === upper.id).prog).toBe(b.prog.id)
    expect(cycleOf(s, s.progs[a.prog.id])).not.toContain(upper.id)
    expect(cycleOf(s, s.progs[b.prog.id])).toEqual([upper.id])
    expect(s.routines.filter(r => r.id === upper.id)).toHaveLength(1)   // moved, not copied
    // Already there: nothing to do.
    expect(moveRoutineTo(s, upper.id, b.prog.id, T)).toBe(false)
    // A routine in no programme (Olympia's) moves in the same way.
    s.routines.push({ id: 'olymp', name: 'Upper 1', ex: [{ id: '0025' }] })
    expect(moveRoutineTo(s, 'olymp', a.prog.id, T)).toBe(true)
    expect(cycleOf(s, s.progs[a.prog.id]).at(-1)).toBe('olymp')
    expect(s.routines.find(r => r.id === 'olymp').ex).toEqual([{ id: '0025' }])
  })

  it('a new routine goes at the end of the cycle; deleting the programme takes its routines', () => {
    const s = base()
    const m = makeProgram('hyrox', { id }); createProgram(s, m); follow(s, m.prog.id, T)
    const r = addRoutine(s, m.prog.id, 'Course + stations', T, id)
    expect(s.rotation.sequence).toEqual([r.id])
    deleteProgram(s, m.prog.id, T)
    expect(s.progs[m.prog.id]).toBeUndefined()
    expect(s.routines.map(x => x.id)).toEqual(['oly1'])
    expect(s.prog).toBe(null)
    expect(s.rotation.id).toBe('rot0')
  })

  it('the end date: a default some months on, and the followed one once it has passed', () => {
    expect(monthsAfter('2026-12-18', 6)).toBe('2027-06-18')
    const s = base()
    const m = makeProgram('ul', { end: '2027-01-31', id }); createProgram(s, m); follow(s, m.prog.id, T)
    expect(endedProgram(s, '2027-01-31')).toBe(null)
    expect(endedProgram(s, '2027-02-01').id).toBe(m.prog.id)
    setEnd(s, m.prog.id, '2027-06-30', T)
    expect(endedProgram(s, '2027-02-01')).toBe(null)
    expect(progsOf(s)).toHaveLength(1)
  })
})

describe('moveTo (drag a day of the cycle)', () => {
  it('lifts the rest day from the end to the top, everything else keeps its order', () => {
    const s = base()
    const m = makeProgram('ul', { id }); createProgram(s, m)
    const [u, l] = m.routines.map(r => r.id)
    moveTo(s, m.prog.id, 2, 0, T)
    expect(cycleOf(s, s.progs[m.prog.id])).toEqual(['rest', u, l])
    moveTo(s, m.prog.id, 0, 1, T)
    expect(cycleOf(s, s.progs[m.prog.id])).toEqual([u, 'rest', l])
  })
  it('ignores a move onto itself or outside the cycle', () => {
    const s = base()
    const m = makeProgram('ppl', { id }); createProgram(s, m)
    const before = cycleOf(s, s.progs[m.prog.id])
    moveTo(s, m.prog.id, 0, 0, T); moveTo(s, m.prog.id, 0, 99, T); moveTo(s, m.prog.id, 99, 0, T)
    expect(cycleOf(s, s.progs[m.prog.id])).toEqual(before)
  })
})
