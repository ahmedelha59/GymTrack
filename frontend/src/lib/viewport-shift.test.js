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
  it('a keyboard iOS still counts after it has gone: the bar comes back down to the edge', () => {
    // The user's iPhone, 27 Dec 2026: 852 px screen, a 336 px keyboard long closed, page scrolled down.
    const gone = { ...win(852, 516, 336), document: { activeElement: null } }
    expect(viewportDrop(gone)).toBe(336)
    expect(viewportDrop({ ...gone, visualViewport: { height: 516, offsetTop: 272 } })).toBe(272)
    // The same numbers with a weight being typed are a real keyboard.
    expect(viewportDrop({ ...gone, document: { activeElement: { tagName: 'INPUT', type: 'text' } } })).toBe(0)
    expect(viewportDrop({ ...gone, visualViewport: { height: 516, offsetTop: 100, scale: 1.6 } })).toBe(0)
  })
  it('nothing without a visual viewport, and ignores a sub-pixel difference', () => {
    expect(viewportDrop({ innerHeight: 800 })).toBe(0)
    expect(viewportDrop(win(800, 800.6))).toBe(0)
  })

  it('the installed iPhone app laid out a status bar short after the keyboard (iOS 26)', () => {
    const app = (inner, extra = {}) => ({ innerWidth: 440, innerHeight: inner, visualViewport: { height: inner, offsetTop: 0 }, navigator: { standalone: true }, screen: { width: 440, height: 956 }, ...extra })
    expect(viewportDrop(app(956))).toBe(0)
    expect(viewportDrop(app(894))).toBe(62)
    // A Safari tab is shorter than the screen by its toolbars: never moved.
    expect(viewportDrop({ ...app(800), navigator: {} })).toBe(0)
    // More than a status bar short is something else (a keyboard, a split screen): left alone.
    expect(viewportDrop(app(600))).toBe(0)
    // Held sideways: the screen's short side is the height.
    expect(viewportDrop({ ...app(400), innerWidth: 956 })).toBe(40)
    // The keyboard up in the app: nothing to move.
    expect(viewportDrop({ ...app(894), visualViewport: { height: 500, offsetTop: 0 } })).toBe(0)
  })
})
