// GymTrack: iOS (Safari and the home-screen app) sometimes leaves the page out of place after the
// keyboard closes: the visual viewport is back to full height but the layout viewport is not, so
// whatever is fixed to the bottom edge (the tab bar, the rest timer) floats in
// the middle of the screen until the next scroll. --vv-drop on <html> is how far the visible
// bottom sits below the layout one (0 when they agree, and while the keyboard is up), and the
// stylesheet moves the tab bar, the timer and the back-to-top button down by it.

/** How far below the layout viewport's bottom the visible bottom is, in CSS pixels; never negative. */
export function viewportDrop(win) {
  const vv = win?.visualViewport
  if (!vv || !(vv.height > 0) || !(win.innerHeight > 0)) return 0
  const d = (vv.offsetTop || 0) + vv.height - win.innerHeight
  return d > 1 ? Math.round(d) : 0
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
