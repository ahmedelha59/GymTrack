import { describe, it, expect } from 'vitest'
import { setGymtrackCoach, gymtrackCoachOn, gymtrackDevice, relayBase, GYMTRACK_MODEL } from './coach-gymtrack.js'
import { coachAvailable } from './coach.js'

describe('GymTrack Coach mode', () => {
  it('is on only when the server has the relay and someone is signed in', () => {
    expect(setGymtrackCoach({ gymtrack_coach: true }, { id: 'u' })).toBe(true)
    expect(gymtrackCoachOn()).toBe(true)
    expect(setGymtrackCoach({ gymtrack_coach: true }, null)).toBe(false)
    expect(setGymtrackCoach({ gymtrack_coach: false }, { id: 'u' })).toBe(false)
    expect(setGymtrackCoach(null, { id: 'u' })).toBe(false)
    expect(gymtrackCoachOn()).toBe(false)
  })
  it('fixes the device to Anthropic through the relay, keeping a chosen Claude model', () => {
    expect(relayBase('https://gymtraack.netlify.app/')).toBe('https://gymtraack.netlify.app/api/coach/claude')
    expect(gymtrackDevice({ mode: 'off', provider: null, model: null, handle: 'h' }, 'https://x.app'))
      .toEqual({ mode: 'byok', provider: 'anthropic', model: GYMTRACK_MODEL, baseUrl: 'https://x.app/api/coach/claude', handle: 'h' })
    expect(gymtrackDevice({ provider: 'anthropic', model: 'claude-opus-5-5' }, 'https://x.app').model).toBe('claude-opus-5-5')
    expect(gymtrackDevice({ provider: 'openai', model: 'gpt-5' }, 'https://x.app').model).toBe(GYMTRACK_MODEL)
  })
  it('makes the Coach available on the web to a signed-in user', () => {
    expect(coachAvailable({ gymtrack_coach: true }, { id: 'u' })).toBe(true)
    expect(coachAvailable({ gymtrack_coach: true }, null)).toBe(false)
    expect(coachAvailable({ coach: null }, { id: 'u' })).toBe(false)
  })
})

describe('GymTrack Coach mode and the device settings', () => {
  it('maps every read, the cached one included, and keeps the file free of the relay', async () => {
    const dev = await import('./coach-device.js')
    dev._resetCoachDevice()
    setGymtrackCoach({ gymtrack_coach: true }, { id: 'u' })
    expect((await dev.loadCoachDevice()).provider).toBe('anthropic')
    expect((await dev.loadCoachDevice()).provider).toBe('anthropic')   // second read: from the cache
    const saved = await dev.saveCoachDevice({ daily: { d: '2026-12-15', n: 1 } })
    expect(saved.baseUrl).toMatch(/\/api\/coach\/claude$/)
    setGymtrackCoach(null, null)
    expect((await dev.loadCoachDevice()).provider).not.toBe('anthropic')
  })
})
