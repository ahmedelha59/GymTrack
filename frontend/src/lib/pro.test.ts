// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { lockedIn, needsPro, euros } from './pro.ts'
import { jobErrorText } from './coach-api.js'

describe('what is for subscribers', () => {
  it('is open unless the server says otherwise', () => {
    for (const c of [null, undefined, {}, { pro: {} }, { pro: { locked: [] } }]) expect(lockedIn(c, 'stats')).toBe(false)
    expect(lockedIn({ pro: { locked: ['stats'] } }, 'stats')).toBe(true)
    expect(lockedIn({ pro: { locked: ['stats'] } }, 'coach')).toBe(false)
  })
  it('knows the refusal of the Coach from any other', () => {
    expect(needsPro('402 gt-pro')).toBe(true)
    for (const d of ['429 rate limit', '', null, undefined]) expect(needsPro(d)).toBe(false)
    expect(jobErrorText('quota', '402 gt-pro')).toContain('free Coach requests')
    expect(jobErrorText('quota', '429 slow down')).not.toContain('free Coach requests')
  })
  it('writes prices', () => { expect(euros(4.99, 'en')).toBe('€4.99'); expect(euros(39.99, 'fr')).toMatch(/^39,99\s€$/) })
})
