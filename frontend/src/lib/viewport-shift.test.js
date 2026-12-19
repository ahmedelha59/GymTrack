import { describe, it, expect } from 'vitest'
import { viewportDrop } from './viewport-shift.js'

const win = (inner, height, offsetTop = 0) => ({ innerHeight: inner, visualViewport: { height, offsetTop } })

describe('viewportDrop: how far the docked timer must come down', () => {
  it('nothing when the layout and the visible screen agree', () => {
    expect(viewportDrop(win(800, 800))).toBe(0)
  })
  it('nothing while the keyboard is up (the visible screen is shorter)', () => {
    expect(viewportDrop(win(800, 480))).toBe(0)
  })
  it('the gap when iOS left the layout short after the keyboard closed', () => {
    expect(viewportDrop(win(600, 800))).toBe(200)
  })
  it('counts a visual viewport scrolled down', () => {
    expect(viewportDrop(win(800, 700, 150))).toBe(50)
  })
  it('nothing without a visual viewport, and ignores a sub-pixel difference', () => {
    expect(viewportDrop({ innerHeight: 800 })).toBe(0)
    expect(viewportDrop(win(800, 800.6))).toBe(0)
  })
})
