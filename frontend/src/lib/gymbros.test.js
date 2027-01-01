import { describe, it, expect } from 'vitest'
import { liveSummary, liveKey, buddySetLabel, buddiesOn, inviteFromUrl, inviteLink, duoPlan, activePlan, openDuoInvite, duoJoined, DUO_INVITE_MS } from './gymbros.ts'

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

describe('sessions together', () => {
  it('offers today’s exercises with their sets, reps and rest, never the weights', () => {
    const plan = duoPlan([
      { ex: [{ id: '1030', sets: 2, reps: 16, repsMin: 12, prog: 'double', weight: 65 }, { id: '' }] },
      { ex: [{ id: '0047', sets: 3, reps: 14, rest: 120 }] }
    ])
    expect(plan).toEqual([{ id: '1030', sets: 2, reps: 16, repsMin: 12, side: false }, { id: '0047', sets: 3, reps: 14, rest: 120, side: false }])
    expect(duoPlan(null)).toEqual([])
  })
  it('says what is done per side, from a routine and from a running session', () => {
    expect(duoPlan([{ ex: [{ id: 'x', sets: 3, reps: 20, mode: 'reps', side: true }] }])).toEqual([{ id: 'x', sets: 3, reps: 20, mode: 'reps', side: true }])
    const sides = { L: { w: 7.5, r: 12 }, R: { w: 7.5, r: 12 } }
    expect(activePlan({ entries: [
      { id: 'x', sets: [{ w: 7.5, r: 24, sides }, { w: 7.5, r: 20, sides }] },
      { id: 'plank', sets: [{ sec: 30, side: 'L' }, { sec: 30, side: 'R' }] },
      { id: 'y', sets: [{ w: 50, r: 8 }] }
    ] })).toEqual([
      { id: 'x', sets: 2, reps: 24, side: true },
      { id: 'plank', sets: 1, sec: 30, mode: 'time', side: true },
      { id: 'y', sets: 1, reps: 8, side: false }
    ])
  })
  it('finds the newest open invitation, not a stale or set-aside one', () => {
    const now = 10 * DUO_INVITE_MS
    const live = [
      { id: 'a', name: 'A', at: 0, data: {}, invite: { title: 'Old', plan: [{ id: '1' }], at: now - DUO_INVITE_MS - 1 } },
      { id: 'b', name: 'B', at: 0, data: {}, invite: { title: 'Upper 3', plan: [{ id: '1' }], at: now - 1000 } },
      { id: 'c', name: 'C', at: 0, data: {}, invite: { title: 'Empty', plan: [], at: now } },
      { id: 'd', name: 'D', at: 0, data: {} }
    ]
    expect(openDuoInvite(live, now)?.id).toBe('b')
    expect(openDuoInvite(live, now, [now - 1000])).toBe(null)
    expect(duoJoined([{ id: 'b', joined: true }], 'b')).toBe(true)
    expect(duoJoined([{ id: 'b' }], 'b')).toBe(false)
  })
})
