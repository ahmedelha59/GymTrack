// GymTrack: the offer to put the web app on the home screen, once someone is signed in.
// Android's Chrome lets a site ask to be installed (the beforeinstallprompt event, kept here as
// soon as the page loads); Safari on iPhone does not, so there the offer shows the two steps.
// Whether to offer is a pure rule (offerKind), the dismissals live on this device only.

const KEY = 'gt_install_offer'
const LATER_MS = 7 * 24 * 60 * 60 * 1000

let deferred = null
const listeners = new Set()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault()          // keep Chrome's own mini bar away: ours comes after sign-in
    deferred = e
    listeners.forEach(f => f())
  })
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach(f => f()) })
}
export const onInstallChange = f => { listeners.add(f); return () => listeners.delete(f) }
export const canPromptInstall = () => !!deferred

/** Chrome's own install dialog. Resolves true when the person said yes. */
export async function promptInstall() {
  const e = deferred
  if (!e) return false
  deferred = null
  e.prompt()
  try { return (await e.userChoice)?.outcome === 'accepted' } catch { return false }
}

export function isInstalled(win = typeof window !== 'undefined' ? window : null) {
  try { return !!(win?.matchMedia?.('(display-mode: standalone)').matches || win?.navigator?.standalone === true) } catch { return false }
}

export function phoneOf(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  return null
}

/**
 * Which offer to show now, or null: 'ios' (the steps in Safari), 'android' (the install button),
 * 'android-steps' (Chrome's menu, when it gave no install event). Only signed in, on a phone, in
 * the browser (not the installed app, not the store app), and not dismissed for good or in the
 * last week.
 */
export function offerKind({ signedIn, installed, phone, native = false, prompt = false, seen = null, now = Date.now() }) {
  if (!signedIn || installed || native || !phone) return null
  if (seen?.never) return null
  if (seen?.at && now - seen.at < LATER_MS) return null
  if (phone === 'ios') return 'ios'
  return prompt ? 'android' : 'android-steps'
}

export function readSeen(store = typeof localStorage !== 'undefined' ? localStorage : null) {
  try { return JSON.parse(store?.getItem(KEY) || 'null') } catch { return null }
}
export function markSeen(never, store = typeof localStorage !== 'undefined' ? localStorage : null, now = Date.now()) {
  try { store?.setItem(KEY, JSON.stringify(never ? { never: true, at: now } : { at: now })) } catch { /* private mode */ }
}
