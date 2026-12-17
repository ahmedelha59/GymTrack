import { expect, it } from 'vitest'
import { bootWait } from './boot.js'

it('lets the GT mark finish drawing before it goes', () => {
  expect(bootWait(100, false)).toBe(780)
  expect(bootWait(900, false)).toBe(0)
})

it('waits for the pulse to be back at full strength once it is pulsing', () => {
  expect(bootWait(950, false)).toBe(0)
  expect(bootWait(950 + 300, false)).toBe(1100)
  expect(bootWait(950 + 1400 * 3 + 1350, false)).toBe(50)
})

it('goes at once with reduced motion or no timing to read', () => {
  expect(bootWait(300, true)).toBe(0)
  expect(bootWait(NaN, false)).toBe(0)
})
