// GymTrack: a long press on an element that is not in a reorderable list (a programme's days):
// after HOLD_MS with the finger still, onHold runs, and the tap that follows the release is not
// a tap. Spread its handlers on the element beside tappable()'s.
import { HOLD_MS, SLOP } from './use-list-reorder.js'
import { vibrate } from './sound.js'

export function holdPress(onHold) {
  let h = null, swallowUntil = 0
  const cancel = () => { if (h) clearTimeout(h.timer); h = null }
  return {
    onPointerDown: e => {
      if (e.button != null && e.button !== 0) return
      cancel()
      const me = { x: e.clientX, y: e.clientY }
      me.timer = setTimeout(() => { if (h !== me) return; h = null; swallowUntil = Date.now() + 600; vibrate(12); onHold() }, HOLD_MS)
      h = me
    },
    onPointerMove: e => { if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > SLOP) cancel() },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: e => e.preventDefault(),
    onClickCapture: e => { if (Date.now() < swallowUntil) { swallowUntil = 0; e.preventDefault(); e.stopPropagation() } },
  }
}
