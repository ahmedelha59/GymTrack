import { describe, it, expect } from 'vitest'
import { KINDS, BRANDS } from './machines-data.js'
import { DIAGRAMS } from './machine-diagrams.js'
import {
  flatten, searchMachines, namesBrand, machinesFor, brandsOf, machineLabel, labelParts, machineOf, withMachine, lastOnMachine, myMachines, onMachine,
} from './machines.ts'
import { BRAND_MAX, gymSplitView } from './gym-split.js'
import { lastEntryFor } from './history.ts'
import { EXIDX } from './exercises.ts'

const list = flatten({ KINDS, BRANDS })
const LEG = '0585'
const TG = 'Technogym · Selection 900 · Leg Extension', HS = 'Hammer Strength · Select · Leg Extension'
const names = id => EXIDX[id].n
const w = (d, id, weight, r, brand) => ({ id: d, d, entries: [{ id, ...(brand ? { brand } : {}), target: { mode: 'reps' }, sets: [{ w: weight, r, done: true }] }] })

describe('the machine list', () => {
  it('ties every machine to exercises of the catalogue and a drawing', () => {
    expect(list.length).toBeGreaterThan(2000)
    for (const k of Object.values(KINDS)) {
      for (const id of k.ex) expect(EXIDX[id], id).toBeTruthy()
      expect(DIAGRAMS[k.d], k.d).toBeTruthy()
    }
  })
  it('has an https page for each and labels that are unique and never cut', () => {
    for (const m of list) {
      expect(m.url).toMatch(/^https:\/\/[^/]+\/./)
      expect([m.b, m.s, m.n].filter(Boolean).join(' · ').length, m.label).toBeLessThanOrEqual(BRAND_MAX)
    }
    expect(new Set(list.map(m => m.label.toLowerCase())).size).toBe(list.length)
  })
})

describe('search', () => {
  it('finds a machine by brand and name, in any order and without spaces', () => {
    for (const q of ['technogym leg extension', 'leg ext technogym', 'Technogym legextension']) expect(searchMachines(list, q).map(m => m.label), q).toContain(TG)
    expect(searchMachines(list, 'lifefitness row').every(m => m.b === 'Life Fitness')).toBe(true)
    expect(searchMachines(list, 'technogym zzz')).toEqual([])
    expect(searchMachines(list, '  ')).toEqual([])
  })
  it('puts your brands first and reads the exercise name too', () => {
    expect(searchMachines(list, 'leg extension', { mine: ['Matrix'], names })[0].b).toBe('Matrix')
    expect(searchMachines(list, 'leg extension', { mine: ['Matrix'], used: [TG] })[0].label).toBe(TG)
    expect(searchMachines(list, 'technogym jambes', { names: id => (id === LEG ? 'extension des jambes' : '') }).length).toBeGreaterThan(0)
  })
  it('answers beside the exercises only when a maker is named', () => {
    for (const q of ['technogym', 'techno', 'hammer strength row', 'lifefitness', 'life fitness press']) expect(namesBrand(list, q), q).toBe(true)
    for (const q of ['leg press', 'curl', 'leg', 'dos', '', 'bench press']) expect(namesBrand(list, q), q).toBe(false)
  })
  it('lists the machines of an exercise, variants included, and the brands', () => {
    expect(machinesFor(list, LEG, ['Hammer Strength'])[0].b).toBe('Hammer Strength')
    expect(machinesFor(list, LEG).every(m => m.ex.includes(LEG))).toBe(true)
    expect(brandsOf(list, ['Watson'])[0]).toMatchObject({ b: 'Watson', mine: true })
    expect(onMachine(EXIDX[LEG])).toBe(true)
    expect(onMachine(EXIDX['0025'])).toBe(false)   // barbell bench press
  })
})

describe('the machine of an exercise', () => {
  it('labels a machine and reads it back', () => {
    expect(machineLabel('Panatta', '', ' Super  Lat ')).toBe('Panatta · Super Lat')
    expect(labelParts(TG)).toEqual({ name: 'Leg Extension', from: 'Technogym · Selection 900' })
    expect(labelParts('Life Fitness')).toEqual({ name: 'Life Fitness', from: '' })
  })
  it('works with no gym set up, and each machine keeps its own numbers', () => {
    const S = { workouts: [w('2026-12-01', LEG, 40, 10), w('2026-12-08', LEG, 60, 12, TG), w('2026-12-15', LEG, 45, 10, HS)] }
    expect(machineOf(S, LEG)).toBe('')
    expect(lastEntryFor(S, LEG).sets[0].w).toBe(45)
    S.exGym = withMachine(S, LEG, TG, 1)
    expect(machineOf(S, LEG)).toBe(TG)
    expect(lastEntryFor(S, LEG).sets[0].w).toBe(60)
    S.exGym = withMachine(S, LEG, HS, 2)
    expect(lastEntryFor(S, LEG).sets[0].w).toBe(45)
    S.exGym = withMachine(S, LEG, '', 3)
    expect(machineOf(S, LEG)).toBe('')
    expect(gymSplitView(S, LEG)).toBe(S)   // everything counts again
  })
  it('keeps the machine of each gym, and a split made by hand stays on', () => {
    const S = { equipProfiles: [{ id: 'a' }, { id: 'b' }], activeEquipId: 'a' }
    S.exGym = withMachine(S, LEG, TG, 1)
    S.activeEquipId = 'b'
    expect(machineOf(S, LEG)).toBe('')
    S.exGym = withMachine(S, LEG, HS, 2)
    S.activeEquipId = 'a'
    expect(machineOf(S, LEG)).toBe(TG)
    S.exGym = withMachine(S, LEG, '', 3)
    expect(S.exGym[LEG]).toMatchObject({ split: true, brands: { b: HS } })
  })
  it('gives the heaviest work set of the last session on that machine only', () => {
    const S = { workouts: [w('2026-12-01', LEG, 60, 12, TG), w('2026-12-09', LEG, 70, 5, HS)] }
    S.workouts[0].entries[0].sets.push({ w: 65, r: 8, done: true }, { w: 90, r: 3, done: false }, { w: 80, r: 5, done: true, phase: 'warmup' })
    expect(lastOnMachine(S, LEG, TG.toUpperCase())).toEqual({ d: '2026-12-01', w: 65, r: 8 })
    expect(lastOnMachine(S, LEG, 'Matrix · Leg Extension')).toBe(null)
    S.exGym = withMachine(S, LEG, HS, 1)
    expect(myMachines(S)).toEqual([{ exId: LEG, label: HS }, { exId: LEG, label: TG }])
  })
})
