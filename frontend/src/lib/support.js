// GymTrack: "Contact support". A request goes to the support account as a message
// (netlify/chat-core.mjs POST /api/support), so its answer comes back in Messages.

import { api } from './api.js'
import { installedApp } from './media-prefetch.js'

export const SUPPORT_TOPICS = ['bug', 'question', 'idea', 'proposal', 'thanks']
export const SUPPORT_MAX_TEXT = 4000

/** The phone or computer, as far as the browser says. */
export function platformOf(ua = '') {
  if (/iPhone|iPod/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'
  if (/Linux/.test(ua)) return 'Linux'
  return 'Other'
}

/** What a request carries to help with a bug: app version, device, browser, language, screen. */
export function techInfo(win = globalThis, lang = '') {
  const nav = win?.navigator || {}
  const ua = String(nav.userAgent || '')
  return {
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
    platform: platformOf(ua),
    browser: ua.slice(0, 200),
    lang: lang || String(nav.language || ''),
    screen: win?.screen ? `${win.screen.width}x${win.screen.height}` : '',
    installed: !!installedApp(win, nav),
  }
}

/** Sends a request; resolves to the support conversation's id. */
export async function sendSupport(topic, body, info) {
  const r = await api('/api/support', { method: 'POST', body: JSON.stringify({ topic, body, ...(info ? { info } : {}) }) })
  return r?.c || ''
}
