// GymTrack: pull down at the top of a page to read it again. Only the finger's move is watched
// (passive listeners): the page keeps scrolling as it always does.
import { useEffect, useRef, useState } from 'react'
import { pageLocked, pageY } from './page-scroll.ts'

export const PULL_AT = 70

/** `run` is called, once, when the page is let go pulled far enough. Returns { pull, busy }. */
export function usePull(run) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const fn = useRef(run)
  fn.current = run
  useEffect(() => {
    let from = null, far = 0, live = true, on = false
    const set = v => { far = v; setPull(v) }
    const start = e => { from = !on && pageY() <= 0 && e.touches.length === 1 && !pageLocked() ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null }
    const move = e => {
      if (!from) return
      const dy = e.touches[0].clientY - from.y, dx = Math.abs(e.touches[0].clientX - from.x)
      // Sideways first is a swipe (the people cards, the edge swipe back), not a pull.
      if (!far && dx > Math.max(8, dy)) { from = null; return }
      set(dy > 10 && pageY() <= 0 ? Math.min(90, (dy - 10) * 0.5) : 0)
    }
    const end = async () => {
      const go = from && far >= PULL_AT
      from = null
      if (far) set(0)
      if (!go) return
      on = true; setBusy(true)
      try { await fn.current() } catch { /* the page says so */ }
      on = false
      if (live) setBusy(false)
    }
    const o = { passive: true }
    window.addEventListener('touchstart', start, o); window.addEventListener('touchmove', move, o)
    window.addEventListener('touchend', end, o); window.addEventListener('touchcancel', end, o)
    return () => { live = false; window.removeEventListener('touchstart', start, o); window.removeEventListener('touchmove', move, o); window.removeEventListener('touchend', end, o); window.removeEventListener('touchcancel', end, o) }
  }, [])
  return { pull, busy }
}
