import { describe, it, expect } from 'vitest'
import { offerKind, phoneOf, isInstalled, readSeen, markSeen, shownThisVisit, markShownThisVisit } from './install-offer.js'

const base = { signedIn: true, installed: false, phone: 'ios', now: 1_000_000_000_000 }

describe('install offer', () => {
  it('only once signed in, on a phone, in the browser', () => {
    expect(offerKind(base)).toBe('ios')
    expect(offerKind({ ...base, signedIn: false })).toBe(null)
    expect(offerKind({ ...base, installed: true })).toBe(null)
    expect(offerKind({ ...base, native: true })).toBe(null)
    expect(offerKind({ ...base, phone: null })).toBe(null)
  })

  it('Android gets the install button when Chrome offered it, the menu steps otherwise', () => {
    expect(offerKind({ ...base, phone: 'android', prompt: true })).toBe('android')
    expect(offerKind({ ...base, phone: 'android' })).toBe('android-steps')
  })

  it('comes back at every visit until "Do not show again"', () => {
    expect(offerKind({ ...base, seen: { at: base.now - 1000 } })).toBe('ios')   // "Got it" yesterday: shown again
    expect(offerKind({ ...base, shown: true })).toBe(null)                       // once per visit
    expect(offerKind({ ...base, seen: { never: true, at: 1 } })).toBe(null)
  })

  it('remembers a visit per account, in this tab only', () => {
    const m = new Map(), store = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
    expect(shownThisVisit('u1', store)).toBe(false)
    markShownThisVisit('u1', store)
    expect(shownThisVisit('u1', store)).toBe(true)
    expect(shownThisVisit('u2', store)).toBe(false)
  })

  it('reads the phone from the browser, and the installed app from its display mode', () => {
    expect(phoneOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('ios')
    expect(phoneOf('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('android')
    expect(phoneOf('Mozilla/5.0 (Windows NT 10.0)')).toBe(null)
    expect(isInstalled({ matchMedia: () => ({ matches: true }), navigator: {} })).toBe(true)
    expect(isInstalled({ matchMedia: () => ({ matches: false }), navigator: { standalone: true } })).toBe(true)
    expect(isInstalled({ matchMedia: () => ({ matches: false }), navigator: {} })).toBe(false)
  })

  it('keeps the answer on this device', () => {
    const m = new Map(), store = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
    expect(readSeen(store)).toBe(null)
    markSeen(false, store, 5)
    expect(readSeen(store)).toEqual({ at: 5 })
    markSeen(true, store, 6)
    expect(readSeen(store)).toEqual({ never: true, at: 6 })
  })
})
