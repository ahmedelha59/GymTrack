// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyShell, isTextField, isTyping, keepShellStill, leaveField, onPageScroll, pageHeight, pageLocked, pageRootOf, pageTo, pageY } from './page-scroll.ts'
import { sheetKeyboardInsets } from './use-sheet-keyboard.js'

const root = document.documentElement
const shell = () => {
  root.classList.add('shell')
  document.body.innerHTML = '<div id="page"><div id="app"><input id="kg"><button id="b">x</button></div></div><nav id="tabbar"></nav>'
  return document.getElementById('page') as HTMLElement
}

beforeEach(() => { window.scrollTo = vi.fn() as unknown as typeof window.scrollTo })
afterEach(() => { root.className = ''; document.body.innerHTML = ''; document.body.removeAttribute('style'); vi.useRealTimers() })

describe('which box scrolls', () => {
  it('only the app opened from an iPhone gets the shell', () => {
    expect(applyShell()).toBe(false)
    expect(root.classList.contains('shell')).toBe(false)
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    expect(applyShell()).toBe(true)
    expect(root.classList.contains('shell')).toBe(true)
    Object.defineProperty(navigator, 'standalone', { value: undefined, configurable: true })
  })
  it('a browser tab scrolls the window, as before', () => {
    pageTo(120); expect(window.scrollTo).toHaveBeenCalledWith(0, 120)
    pageTo({ top: 5, behavior: 'smooth' }); expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 5, behavior: 'smooth' })
    document.body.style.position = 'fixed'
    expect(pageLocked()).toBe(true)
  })
  it('the installed app scrolls #page and never the window', () => {
    const page = shell()
    Object.defineProperty(page, 'scrollHeight', { value: 3000 })
    pageTo(240)
    expect(page.scrollTop).toBe(240)
    expect(pageY()).toBe(240)
    expect(pageHeight()).toBe(3000)
    expect(window.scrollTo).not.toHaveBeenCalled()
    expect(pageRootOf(document.getElementById('kg'))).toBe(page)
    expect(pageRootOf(document.getElementById('tabbar'))).toBe(null)
    root.classList.add('page-held')
    expect(pageLocked()).toBe(true)
  })
  it('hears the page scroll, not a strip inside it', () => {
    const page = shell(), fn = vi.fn(), stop = onPageScroll(fn)
    page.dispatchEvent(new Event('scroll')); window.dispatchEvent(new Event('scroll')); document.dispatchEvent(new Event('scroll'))
    expect(fn).toHaveBeenCalledTimes(3)
    document.getElementById('app')!.dispatchEvent(new Event('scroll'))
    expect(fn).toHaveBeenCalledTimes(3)
    stop(); page.dispatchEvent(new Event('scroll'))
    expect(fn).toHaveBeenCalledTimes(3)
  })
})

describe('the keyboard', () => {
  it('a field one types in, not a tick box or a slider', () => {
    const el = (h: string) => { const d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild }
    expect(isTextField(el('<input>'))).toBe(true)
    expect(isTextField(el('<input type="number">'))).toBe(true)
    expect(isTextField(el('<textarea></textarea>'))).toBe(true)
    expect(isTextField(el('<input type="checkbox">'))).toBe(false)
    expect(isTextField(el('<input type="range">'))).toBe(false)
    expect(isTextField(el('<button></button>'))).toBe(false)
    expect(isTextField(null)).toBe(false)
  })
  it('a page taken away lets go of its field first, and of nobody else\'s', () => {
    const page = shell(), kg = document.getElementById('kg') as HTMLInputElement
    kg.focus(); expect(isTyping()).toBe(true)
    leaveField(document.getElementById('tabbar')); expect(isTyping()).toBe(true)
    leaveField(page); expect(isTyping()).toBe(false)
  })
  it('the document goes back to the top once nothing is typed in, and is left alone before', () => {
    vi.useFakeTimers()
    shell()
    const kg = document.getElementById('kg') as HTMLInputElement
    const at = (y: number) => Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
    at(0)
    const stop = keepShellStill()
    expect(window.scrollTo).not.toHaveBeenCalled()
    kg.focus()
    expect(root.classList.contains('typing')).toBe(true)
    at(336); document.dispatchEvent(new Event('scroll'))
    expect(window.scrollTo).not.toHaveBeenCalled()
    kg.blur(); vi.advanceTimersByTime(500)
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
    expect(root.classList.contains('typing')).toBe(false)
    stop(); at(0)
  })
  it('a sheet stays on the bottom edge when iOS counts a keyboard that has gone', () => {
    const w = (el: unknown) => ({ innerHeight: 852, visualViewport: { height: 516, offsetTop: 0 }, document: { activeElement: el, documentElement: null } })
    expect(sheetKeyboardInsets(w(null))).toEqual({ bottomInset: 0, visualHeight: 852 })
    expect(sheetKeyboardInsets(w({ tagName: 'INPUT', type: 'text' }))).toEqual({ bottomInset: 336, visualHeight: 516 })
  })
})
