// @vitest-environment happy-dom
// GymTrack: the fatigue chips and the note at the end of a workout write onto the saved workout.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { useStore } from '../store/useStore.js'
import { SessionFeel } from './SessionFeel.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root, host
const mount = el => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root.render(el)) }
afterEach(() => { act(() => root?.unmount()); host?.remove() })
const saved = () => useStore.getState().S.workouts.find(x => x.id === 'w1')

describe('SessionFeel', () => {
  it('saves the fatigue, unsaves it on a second tap, and says a 5 excuses a miss', () => {
    useStore.setState(s => ({ S: { ...s.S, workouts: [{ id: 'w1', d: '2026-12-16', entries: [] }] } }))
    mount(<SessionFeel w={{ id: 'w1' }} />)
    const chips = [...host.querySelectorAll('button.feel-chip')]
    expect(chips).toHaveLength(5)
    act(() => chips[4].click())
    expect(saved().fatigue).toBe(5)
    expect(host.textContent).toContain('will not count against your progression')
    act(() => host.querySelectorAll('button.feel-chip')[4].click())
    expect(saved().fatigue).toBeUndefined()
    act(() => host.querySelectorAll('button.feel-chip')[2].click())
    expect(saved().fatigue).toBe(3)
  })

  it('writes the note when the sheet closes', () => {
    useStore.setState(s => ({ S: { ...s.S, workouts: [{ id: 'w1', d: '2026-12-16', entries: [] }] } }))
    mount(<SessionFeel w={{ id: 'w1' }} />)
    const area = host.querySelector('textarea')
    const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    act(() => { set.call(area, '  Épaule qui tire  '); area.dispatchEvent(new Event('input', { bubbles: true })) })
    act(() => root.unmount()); root = null
    expect(saved().note).toBe('Épaule qui tire')
  })
})
