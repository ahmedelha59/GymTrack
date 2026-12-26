import { describe, expect, it } from 'vitest'
import { cleanHandle, handleFrom, handleProblem, HANDLE_MAX, isFounder, otherHandles, showHandle } from './handle.js'

describe('a username', () => {
  it('is kept in lower case, without accents, a dot for a space', () => {
    expect(cleanHandle(' @Mehdi.Lift')).toBe('mehdi.lift')
    expect(cleanHandle('Élodie Fit')).toBe('elodie.fit')
    expect(cleanHandle(null)).toBe('')
  })
  it('takes 7 to 20 letters, digits, dots and underscores', () => {
    for (const h of ['mehdi_7', '7mehdi.', 'x'.repeat(20)]) expect(handleProblem(h), h).toBe('')
    expect([ '', 'mehdi-lift', '.mehdi.lift', '_mehdi_', 'mehdi6', 'x'.repeat(21) ].map(handleProblem))
      .toEqual(['empty', 'chars', 'start', 'start', 'short', 'long'])
  })
  it('refuses one that looks official', () => {
    for (const h of ['ceo.fit', 'ceo1234', 'c.e.o.1.2', 'gymtrack.fr', 'gym_track_1', 'admin_paris', 'support.app']) expect(handleProblem(h), h).toBe('reserved')
    for (const h of ['oceocean', 'supporters', 'badminton']) expect(handleProblem(h), h).toBe('')
    expect(handleProblem('ceo')).toBe('short')
  })
  it('shows the founder’s in capitals, and no other', () => {
    expect([showHandle('ceo'), showHandle('mehdi.lift')]).toEqual(['CEO', 'mehdi.lift'])
    // A sign-up name of "ceo" is not it.
    expect([isFounder('CEO'), isFounder('ceo'), isFounder(undefined)]).toEqual([true, false, false])
  })
  it('proposes others that could be taken, however long it is', () => {
    for (const h of ['mehdi.lift', 'x'.repeat(20), 'mehdi__']) {
      const o = otherHandles(h, () => 0.5)
      expect(o.length).toBeGreaterThanOrEqual(3)
      expect(o.every(x => !handleProblem(x) && x.length <= HANDLE_MAX && x !== h)).toBe(true)
      expect(new Set(o).size).toBe(o.length)
    }
  })
  it('starts from the sign-up name when that makes one', () => {
    expect(handleFrom('Ahmed Él-Hariri')).toBe('ahmed.el.hariri')
    expect(handleFrom('someone@mail.test')).toBe('someone')
    expect([handleFrom('李'), handleFrom('Ana'), handleFrom('')]).toEqual(['', '', ''])
    expect(handleProblem(handleFrom('__Yanis__ le Grand Bonhomme'))).toBe('')
  })
})
