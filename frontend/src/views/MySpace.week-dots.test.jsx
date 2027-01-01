// @vitest-environment happy-dom
// Home week strip reflects logged activities (blue) and recovery sessions (teal), matching the month calendar.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useStore } from '../store/useStore.js'
import { isoOf, weekDayOffset } from '../lib/format.ts'
import Home from './MySpace.jsx'

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), bwSheet: vi.fn(), goalSheet: vi.fn(), dayOverrideSheet: vi.fn(), daySheet: vi.fn(),
  calendarSheet: vi.fn(), startFlow: vi.fn(), bwDeltaColor: () => '', weighInsSheet: vi.fn(),
}))

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const weekDates = () => {
  const today = new Date()
  const start = new Date(today)
  start.setDate(today.getDate() - weekDayOffset(today.getDay(), 1))
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    return isoOf(d)
  })
}

const routines = [{ id: 'A', name: 'Push', ex: [] }]
const mountWith = patch => {
  useStore.setState(s => ({
    S: {
      ...s.S,
      routines,
      workouts: [],
      activities: {},
      recoverySessions: {},
      dayNotes: {},
      bodyweight: [],
      dayPlan: {},
      week: {},
      active: null,
      queue: null,
      rotation: null,
      scheduleMode: null,
      weekStart: 1,
      ...patch,
    },
    user: null,
  }))
  act(() => root.render(<Home />))
}

const dotClassAt = idx => host.querySelectorAll('.week .wday .dot')[idx]?.className || ''

describe('Home week strip dots for activities and recovery sessions', () => {
  it('shows sport (blue) and recov (teal) dots and respects calendar priority', () => {
    const [mon, tue, wed, thu, fri, sat, sun] = weekDates()
    mountWith({
      week: { 1: ['A'], 2: ['A'], 5: ['A'] }, // Mon, Tue, Fri planned
      workouts: [{ id: 'w1', d: mon, start: Date.now(), name: 'Push', routineIds: ['A'], entries: [] }],
      activities: {
        a1: { d: wed, sport: 'ruck', min: 65, packKg: 10.886, _ts: 1 },
        // Lifting workout on Mon still takes priority over an activity on the same day.
        a2: { d: mon, sport: 'ruck', min: 30, _ts: 1 },
      },
      recoverySessions: {
        r1: { d: fri, kind: 'walk', min: 40, _ts: 1 },
        // Activity on Wed takes priority over a recovery session on the same day.
        r2: { d: wed, kind: 'walk', min: 20, _ts: 1 },
        r3: { d: sat, kind: 'walk', min: 30, _ts: 1 },
      },
      dayNotes: { [thu]: { tag: 'rest', _ts: 1 } },
    })

    expect(dotClassAt(0)).toBe('dot done')   // Mon: strength workout wins
    expect(dotClassAt(1)).toBe('dot plan')   // Tue: planned lifting day, nothing logged
    expect(dotClassAt(2)).toBe('dot sport')  // Wed: rucking activity logged
    expect(dotClassAt(3)).toBe('dot noted')  // Thu: day note
    expect(dotClassAt(4)).toBe('dot recov')  // Fri: walk logged on planned day
    expect(dotClassAt(5)).toBe('dot recov')  // Sat: walk logged on rest day
    expect(dotClassAt(6)).toBe('dot')        // Sun: nothing planned or logged
    void sun
  })

  it('a tap on a day reads it on the page: its workout, or a day off that says so, and weeks go back', () => {
    const [mon] = weekDates(), before = new Date(mon + 'T12:00:00')
    before.setDate(before.getDate() - 5)
    const old = isoOf(before)
    mountWith({ workouts: [{ id: 'w1', d: old, start: 1, name: 'Push', routineIds: ['A'], entries: [] }] })
    const days = () => [...host.querySelectorAll('.week .wday')], nav = () => [...host.querySelectorAll('.wk-nav button')]
    act(() => nav()[0].click())
    expect(host.querySelector('.day-done .ttl').textContent).toContain('Push')
    expect(host.querySelector('.today-card')).toBeNull()
    expect(nav()[0].disabled).toBe(true)
    act(() => days()[6].click())
    expect(host.querySelector('.day-off').textContent).toContain('Rest day')
    act(() => host.querySelector('.day-panel .day-next').click())
    expect(host.querySelector('.day-done .ttl').textContent).toContain('Push')
    act(() => [...host.querySelectorAll('.day-acts button')].at(-1).click())
    expect(host.querySelector('.today-card')).toBeTruthy()
  })

  it('defines matching CSS dot colors for sport and recov', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../index.css'), 'utf8')
    expect(css).toMatch(/\.wday \.dot\.sport\{background:var\(--blue\)\}/)
    expect(css).toMatch(/\.wday \.dot\.recov\{background:var\(--teal\)\}/)
  })
})
