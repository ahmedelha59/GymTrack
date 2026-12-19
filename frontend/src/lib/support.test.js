import { describe, it, expect } from 'vitest'
import { platformOf, techInfo } from './support.js'

describe('the technical details of a support request', () => {
  it('names the device from the browser', () => {
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone')
    expect(platformOf('Mozilla/5.0 (Linux; Android 15; SM-S921B)')).toBe('Android')
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows')
    expect(platformOf('')).toBe('Other')
  })
  it('carries the version, device, browser, language, screen, and whether the app is installed', () => {
    const win = { navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 15)', language: 'fr-FR' }, screen: { width: 412, height: 915 }, matchMedia: () => ({ matches: true }) }
    const info = techInfo(win, 'fr')
    expect(info.platform).toBe('Android')
    expect(info.lang).toBe('fr')
    expect(info.screen).toBe('412x915')
    expect(typeof info.installed).toBe('boolean')
    expect(info.browser.length).toBeLessThanOrEqual(200)
  })
})
