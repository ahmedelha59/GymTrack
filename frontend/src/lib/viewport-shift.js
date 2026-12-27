import { isTyping } from './page-scroll.ts'

// GymTrack: iOS (Safari and the home-screen app) sometimes leaves the page out of place after the
// keyboard closes: the visual viewport is back to full height but the layout viewport is not, so
// whatever is fixed to the bottom edge (the tab bar, the rest timer) floats in
// the middle of the screen until the next scroll. --vv-drop on <html> is how far the visible
// bottom sits below the layout one (0 when they agree, and while the keyboard is up), and the
// stylesheet moves the tab bar, the timer and the back-to-top button down by it.

//
// The second case is the app installed from Safari on iOS 26 (WebKit bug 301108, index.css body):
// once a keyboard has closed, the whole page is laid out one status bar short of the screen it is
// drawn on, the visual viewport included, so the two viewports agree and only the screen shows
// the gap. The workout is where it shows, being the screen where weights and reps are typed. In
// the installed iPhone app (navigator.standalone, iOS only) the page is the whole screen, so a
// layout shorter than the screen by up to a status bar and a bit is that bug.
const STATUS_BAR_MAX = 120

/** The installed iPhone app's screen height in CSS pixels, for the way the phone is held; 0 otherwise. */
function standaloneScreenHeight(win) {
  if (win?.navigator?.standalone !== true) return 0
  const a = win.screen?.width || 0, b = win.screen?.height || 0
  if (!a || !b) return 0
  return (win.innerWidth || 0) > (win.innerHeight || 0) ? Math.min(a, b) : Math.max(a, b)
}

/** How far below the layout viewport's bottom the visible bottom is, in CSS pixels; never negative. */
export function viewportDrop(win) {
  const vv = win?.visualViewport
  if (!vv || !(vv.height > 0) || !(win.innerHeight > 0)) return 0
  const d = (vv.offsetTop || 0) + vv.height - win.innerHeight
  if (d > 1) return Math.round(d)
  // The visible screen is shorter. With a field being typed in that is the keyboard: nothing to move.
  // With none, iOS still counts a keyboard that has gone (lib/page-scroll.ts) and has pushed the bar
  // up by as much as the visible part sits down the page.
  if (win.innerHeight - vv.height > 100) return isTyping(win) || (vv.scale || 1) > 1.01 ? 0 : Math.max(0, Math.round(vv.offsetTop || 0))
  const screenH = standaloneScreenHeight(win)
  const gap = screenH - win.innerHeight
  return gap > 1 && gap <= STATUS_BAR_MAX ? Math.round(gap) : 0
}

/** Keeps --vv-drop current. Returns stop(). */
export function watchViewportDrop(win = typeof window !== 'undefined' ? window : null) {
  const vv = win?.visualViewport
  if (!vv) return () => {}
  const root = win.document.documentElement
  let last = -1
  const sync = () => {
    const d = viewportDrop(win)
    if (d === last) return
    last = d
    if (d) root.style.setProperty('--vv-drop', d + 'px'); else root.style.removeProperty('--vv-drop')
  }
  // The keyboard closing: iOS settles a moment later, so measure again once it has.
  const later = () => { sync(); win.setTimeout(sync, 120); win.setTimeout(sync, 400) }
  vv.addEventListener('resize', sync)
  vv.addEventListener('scroll', sync)
  win.addEventListener('resize', sync)
  win.addEventListener('scroll', sync, { passive: true })
  win.document.addEventListener('focusout', later)
  win.document.addEventListener('visibilitychange', later)
  win.addEventListener('pageshow', later)
  win.addEventListener('orientationchange', later)
  sync()
  return () => {
    vv.removeEventListener('resize', sync)
    vv.removeEventListener('scroll', sync)
    win.removeEventListener('resize', sync)
    win.removeEventListener('scroll', sync)
    win.document.removeEventListener('focusout', later)
    win.document.removeEventListener('visibilitychange', later)
    win.removeEventListener('pageshow', later)
    win.removeEventListener('orientationchange', later)
    root.style.removeProperty('--vv-drop')
  }
}
