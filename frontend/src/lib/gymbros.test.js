import { describe, it, expect } from 'vitest'
import { liveSummary, liveKey, buddySetLabel, buddiesOn, inviteFromUrl, inviteLink } from './gymbros.ts'

const t = (k, ...a) => k.replace(/\{(\d)\}/g, (_, i) => a[i])

describe('gymbros', () => {
  it('shares only the done work sets of each exercise', () => {
    const active = {
      name: 'Lower 2', start: 1000, cur: 1,
      entries: [
        { id: '0032', sets: [{ w: 60, r: 5, done: true, phase: 'warmup' }, { w: 140, r: 6, done: true }, { w: 140, r: 6 }] },
        { id: '0739', sets: [{ w: null, r: 12, done: true }, { sec: 45, done: true }] }
      ]
    }
    const d = liveSummary(active, 'kg')
    expect(d).toEqual({
      name: 'Lower 2', start: 1000, unit: 'kg', cur: '0739',
      ex: [{ id: '0032', sets: [{ w: 140, r: 6, sec: null }] }, { id: '0739', sets: [{ w: null, r: 12, sec: null }, { w: null, r: null, sec: 45 }] }]
    })
    expect(liveSummary(null, 'kg')).toBe(null)
    // A set ticked changes the key; the same session read twice does not.
    const again = liveKey(liveSummary(active, 'kg'))
    expect(liveKey(d)).toBe(again)
    active.entries[0].sets[2].done = true
    expect(liveKey(liveSummary(active, 'kg'))).not.toBe(again)
  })

  it('reads a gymbro set in my unit', () => {
    expect(buddySetLabel({ w: 100, r: 8 }, 'kg', 'kg', t)).toBe('100×8')
    expect(buddySetLabel({ w: 100, r: 8 }, 'kg', 'lb', t)).toBe('220.5×8')
    expect(buddySetLabel({ w: 225, r: 5 }, 'lb', 'kg', t)).toBe('102.1×5')
    expect(buddySetLabel({ w: null, r: 12 }, 'kg', 'kg', t)).toBe('12 reps')
    expect(buddySetLabel({ sec: 45 }, 'kg', 'kg', t)).toBe('45 s')
    expect(buddySetLabel({}, 'kg', 'kg', t)).toBe('')
  })

  it('lists the gymbros who did this exercise', () => {
    const live = [
      { id: 'k', name: 'Karim', at: 1, data: { unit: 'kg', ex: [{ id: '0032', sets: [{ w: 140, r: 6 }, { w: 140, r: 5 }] }] } },
      { id: 'y', name: 'Yanis', at: 1, data: { unit: 'kg', ex: [{ id: '0032', sets: [] }, { id: '0739', sets: [{ r: 10 }] }] } }
    ]
    expect(buddiesOn(live, '0032', 'kg', t)).toEqual([{ id: 'k', name: 'Karim', sets: ['140×6', '140×5'] }])
    expect(buddiesOn(live, 'nope', 'kg', t)).toEqual([])
    expect(buddiesOn(null, '0032', 'kg', t)).toEqual([])
  })

  it('reads and writes the invite link', () => {
    expect(inviteFromUrl('https://gymtraack.netlify.app/?invite=abcd2345')).toBe('ABCD2345')
    expect(inviteFromUrl('https://gymtraack.netlify.app/#/?invite=ABCD-2345')).toBe('ABCD2345')
    expect(inviteFromUrl('https://gymtraack.netlify.app/')).toBe('')
    expect(inviteFromUrl('not a url')).toBe('')
    expect(inviteLink('https://gymtraack.netlify.app/', 'ABCD2345')).toBe('https://gymtraack.netlify.app/?invite=ABCD2345')
  })
})
