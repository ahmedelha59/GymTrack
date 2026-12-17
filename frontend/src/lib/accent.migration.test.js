// @vitest-environment happy-dom
// GymTrack: the accent is the logo's red (#e5191f), for a new profile and for every copy that
// carries no usable choice. openGym's greens are gone: its lime brand is now the red, and a copy
// still saved on its old "lime" preset draws the red too. A picked preset or an own colour stays
// as it was, whichever way the copy reaches the app (saved copy, server pull, backup, merge).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api.js', () => ({ api: vi.fn(), setRemoteAuth: vi.fn() }))
vi.mock('../store/useUI.js', () => ({ useUI: { getState: () => ({ toast: vi.fn() }) } }))

import { DEF, freshState, restartedState, restoredStateFor, useStore } from '../store/useStore.js'
import { ACCENTS, ACCENT_INK, ACCENT_NAMES } from './format.ts'
import { NEW_ACCENT, DEFAULT_ACCENT, accentKey, accentValue, accentPair, sanitizeAccent, contrast } from './accent.js'
import { mergeStates } from './sync-merge.ts'
import { watchAccent } from './watch-sync.ts'
import { garminLook } from './garmin-snapshot.ts'

const clone = v => JSON.parse(JSON.stringify(v))
const KEY = 'gym_state_v1'

describe('one default: the red', () => {
  it('a new profile and one that never picked both wear the red', () => {
    expect(NEW_ACCENT).toBe('brand')
    expect(DEFAULT_ACCENT).toBe('brand')
    expect(ACCENTS.brand).toBe('#e5191f')
    expect(DEF.accent).toBe('brand')
  })
  it('the red comes first in the picker, and no green preset is left', () => {
    expect(Object.keys(ACCENTS)[0]).toBe('brand')
    expect('lime' in ACCENTS).toBe(false)
    expect(ACCENT_NAMES.brand).toBe('GymTrack red')
    expect(Object.keys(ACCENT_NAMES)).toEqual(Object.keys(ACCENTS))
    expect(Object.keys(ACCENT_INK)).toEqual(Object.keys(ACCENTS))
  })
  it('freshState and a start over wear the red', () => {
    expect(freshState().accent).toBe('brand')
    expect(restartedState({ lang: 'de', accent: 'sky' }).accent).toBe('brand')
  })
})

describe('a copy saved on this device', () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules() })
  afterEach(() => localStorage.clear())
  const boot = async () => (await import('../store/useStore.js')).useStore.getState().S

  it('nothing saved, no accent field, {} or junk: the red', async () => {
    expect((await boot()).accent).toBe('brand')
    vi.resetModules()
    localStorage.setItem(KEY, JSON.stringify({ unit: 'kg', workouts: [{ id: 'w1' }], routines: [] }))
    expect(accentKey(await boot())).toBe('brand')
    vi.resetModules()
    localStorage.setItem(KEY, '{}')
    expect(accentKey(await boot())).toBe('brand')
    vi.resetModules()
    localStorage.setItem(KEY, JSON.stringify({ accent: '"><x>' }))
    expect(accentKey(await boot())).toBe('brand')
  })
  it('saved on openGym\'s old "lime": drawn red', async () => {
    localStorage.setItem(KEY, JSON.stringify({ ...clone(DEF), accent: 'lime' }))
    expect(accentKey(await boot())).toBe('brand')
  })
  it('a picked preset or an own colour stays as it was', async () => {
    localStorage.setItem(KEY, JSON.stringify({ ...clone(DEF), accent: 'sky' }))
    expect((await boot()).accent).toBe('sky')
    vi.resetModules()
    localStorage.setItem(KEY, JSON.stringify({ ...clone(DEF), accent: 'custom', accentCustom: '#FF00AA' }))
    expect(accentValue(await boot())).toBe('#ff00aa')
  })
})

describe('a copy that arrives from elsewhere', () => {
  it('a server pull without the field or on "lime" draws the red; a pick comes as it is', () => {
    expect(accentKey(restoredStateFor(freshState(), { workouts: [{ id: 'w1' }], routines: [] }))).toBe('brand')
    expect(accentKey(restoredStateFor(freshState(), { accent: 'lime' }))).toBe('brand')
    expect(restoredStateFor(freshState(), { accent: 'violet' }).accent).toBe('violet')
    expect(accentValue(restoredStateFor(freshState(), { accent: 'custom', accentCustom: '#123456' }))).toBe('#123456')
  })
  it('a backup laid over DEF without the field, and two devices that never picked: the red', () => {
    expect(sanitizeAccent(Object.assign(clone(DEF), { unit: 'kg', workouts: [{ id: 'w1' }] })).accent).toBe('brand')
    expect(mergeStates({ ...clone(DEF), _ts: 10 }, { ...clone(DEF), _ts: 20 }).accent).toBe('brand')
  })
})

describe('a backup imported on this device', () => {
  afterEach(() => { localStorage.clear(); useStore.setState({ S: clone(DEF), user: null, ready: false }) })
  it('one without an accent draws the red', () => {
    useStore.setState({ S: freshState(), user: null, ready: true })
    useStore.getState().importBackup({ unit: 'kg', workouts: [{ id: 'w1', d: '2026-09-01', entries: [] }], routines: [] })
    expect(accentKey(useStore.getState().S)).toBe('brand')
  })
})

describe('the red everywhere it is drawn', () => {
  it('carries white text, readable past the 3:1 bar for button text', () => {
    expect(accentPair('brand')).toEqual({ accent: '#e5191f', ink: '#ffffff' })
    expect(contrast('#e5191f', '#ffffff')).toBeGreaterThan(3)
  })
  it('goes to the watches as it is, with its ink, also from an old "lime"', () => {
    expect(watchAccent({ accent: 'brand' })).toEqual({ accent: '#e5191f', onAccent: '#ffffff' })
    expect(watchAccent({ accent: 'lime' })).toEqual({ accent: '#e5191f', onAccent: '#ffffff' })
    expect(garminLook(watchAccent({ accent: 'brand' }))).toMatchObject({ accent: '#e5191f', onAccent: '#ffffff' })
  })
  it('the ink of every preset reads at 3:1 (button text, large) or better on its swatch', () => {
    for (const [k, c] of Object.entries(ACCENTS)) expect(contrast(c, ACCENT_INK[k]), k).toBeGreaterThanOrEqual(3)
  })
})
