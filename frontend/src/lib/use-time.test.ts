import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { startUseTime, deviceOf, EVERY_MS, AWAY_MS, type Sign } from './use-time.ts'

let shown = 'visible'
const doc = Object.assign(new EventTarget(), {}) as unknown as Document
Object.defineProperty(doc, 'visibilityState', { get: () => shown })
const turn = (v: string) => { shown = v; doc.dispatchEvent(new Event('visibilitychange')) }

describe('time in the app', () => {
  let sent: Sign[], last: Sign[], train: boolean
  const start = () => startUseTime({ send: s => sent.push(s), leave: s => last.push(s), training: () => train, dev: 'iphone', app: true, doc })
  beforeEach(() => { vi.useFakeTimers(); shown = 'visible'; sent = []; last = []; train = false })
  afterEach(() => { vi.useRealTimers() })

  it('says the app opened, then the seconds on screen every 5 minutes, then that it was left', () => {
    const u = start()
    expect(sent).toEqual([{ s: 0, st: 'on', dev: 'iphone', app: true, fresh: true }])
    vi.advanceTimersByTime(EVERY_MS)
    expect(sent[1]).toEqual({ s: 300, st: 'on', dev: 'iphone', app: true })
    vi.advanceTimersByTime(42e3)
    turn('hidden')
    expect(last).toEqual([{ s: 42, st: 'off', dev: 'iphone', app: true }])
    vi.advanceTimersByTime(EVERY_MS * 3)
    expect(sent).toHaveLength(2)
    u.stop()
    expect(last).toHaveLength(1)
  })

  it('coming back soon is the same visit, coming back later a new one; the time away counts for nothing', () => {
    const u = start()
    turn('hidden'); vi.advanceTimersByTime(60e3); turn('visible')
    expect(sent.at(-1)).toEqual({ s: 0, st: 'on', dev: 'iphone', app: true })
    turn('hidden'); vi.advanceTimersByTime(AWAY_MS + 1); turn('visible')
    expect(sent.at(-1)).toMatchObject({ s: 0, fresh: true })
    u.stop()
  })

  it('a workout that starts is said at once', () => {
    const u = start()
    vi.advanceTimersByTime(10e3)
    train = true
    u.ping()
    expect(sent.at(-1)).toMatchObject({ s: 10, st: 'train' })
    u.stop()
    expect(last).toHaveLength(1)
  })

  it('a device that slept with the app open does not add hours', () => {
    let t = 1e12
    const u = startUseTime({ send: s => sent.push(s), leave: s => last.push(s), training: () => false, now: () => t, doc })
    t += 8 * 3600e3
    u.stop()
    expect(last[0]?.s).toBe(360)
  })

  it('opened behind another tab, nothing is said until it is looked at', () => {
    shown = 'hidden'
    const u = start()
    expect(sent).toHaveLength(0)
    turn('visible')
    expect(sent[0]?.fresh).toBe(true)
    u.stop()
  })

  it('knows the kind of device', () => {
    expect(['Mozilla (iPhone; CPU)', 'Mozilla (Linux; Android 15)', 'Mozilla (Windows NT 10.0)'].map(deviceOf)).toEqual(['iphone', 'android', 'pc'])
  })
})
