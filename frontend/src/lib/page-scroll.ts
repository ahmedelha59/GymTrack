// GymTrack: what scrolls when the page scrolls, asked in one place.
//
// In a browser tab it is the window, as it always was. In the app installed on an iPhone it is the
// #page box inside the app (App.jsx, index.css `html.shell`), and the document itself never moves.
//
// Why the iPhone needs it: iOS can go on believing its keyboard is up after it has gone (a set's
// field removed from the page while it still had the focus is enough). The part of the screen it
// thinks is free then stays a keyboard (336 px) short, and as the *document* scrolls down
// everything `position:fixed` rides up by as much: the tab bar and the rest timer in the middle of
// the screen. Nothing the page can read tells that keyboard from a real one, so correcting the
// position afterwards never held. A document that does not scroll has nothing to push: the bars
// are laid out on the app's own box, the height of the screen, and stay on its bottom edge.

type Win = Window & typeof globalThis

const winOr = (win?: Win): Win | null => win || (typeof window !== 'undefined' ? window : null)

/** The web app opened from an iPhone's Home Screen. Only iOS has `navigator.standalone`. */
export const isIosApp = (win?: Win): boolean => (winOr(win)?.navigator as { standalone?: boolean } | undefined)?.standalone === true

/** The box that scrolls in the installed iPhone app; null where the window does. */
export function pageBox(win?: Win): HTMLElement | null {
  const doc = winOr(win)?.document
  return doc?.documentElement?.classList?.contains('shell') ? doc.getElementById('page') : null
}

/** How far down the page is. */
export function pageY(win?: Win): number {
  const box = pageBox(win)
  return box ? box.scrollTop : winOr(win)?.scrollY || 0
}

/** Scrolls the page. The two arguments window.scrollTo takes, or its options. */
export function pageTo(to: number | ScrollToOptions, win?: Win): void {
  const w = winOr(win)
  if (!w) return
  const box = pageBox(win)
  if (typeof to === 'number') { if (box) box.scrollTop = to; else w.scrollTo(0, to); return }
  if (box) { if (typeof box.scrollTo === 'function') box.scrollTo(to); else box.scrollTop = to.top || 0; return }
  w.scrollTo(to)
}

/** The page's whole height, what is out of sight included. */
export function pageHeight(win?: Win): number {
  const box = pageBox(win)
  if (box) return box.scrollHeight
  const doc = winOr(win)?.document
  return Math.max(doc?.body?.scrollHeight || 0, doc?.documentElement?.scrollHeight || 0)
}

/** The page is held still behind an open sheet (components/Modals.jsx). */
export function pageLocked(win?: Win): boolean {
  const doc = winOr(win)?.document
  return doc?.body?.style?.position === 'fixed' || doc?.documentElement?.classList?.contains('page-held') === true
}

/** Calls `fn` as the page scrolls, not as a strip or a list inside it does. Returns stop(). */
export function onPageScroll(fn: () => void, win?: Win): () => void {
  const w = winOr(win)
  if (!w) return () => {}
  // A box's scroll event does not bubble: it is caught on the way down.
  const on = (e: Event) => { if ((e.target as Node | null)?.nodeType !== 1 || e.target === pageBox(win)) fn() }
  w.addEventListener('scroll', on, { passive: true, capture: true })
  return () => w.removeEventListener('scroll', on, { capture: true })
}

/** The IntersectionObserver root that lets a rootMargin reach past the edge of the page. */
export const pageRootOf = (el: Element | null | undefined): HTMLElement | null => {
  const box = pageBox()
  return box && el && box.contains(el) ? box : null
}

const NOT_TYPED = /^(button|checkbox|radio|range|color|file|image|reset|submit|hidden)$/
/** Something one types in, so a keyboard comes with it. */
export function isTextField(el: Element | null | undefined): boolean {
  if (!el) return false
  if (el.tagName === 'INPUT') return !NOT_TYPED.test((el as HTMLInputElement).type || 'text')
  return el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable === true
}

/** A field is being typed in. Without one there is no keyboard, whatever the viewport says. */
export const isTyping = (win?: Win): boolean => isTextField(winOr(win)?.document?.activeElement)

/** Lets go of the field being typed in when it is inside `root`, while it is still on the page:
 *  a field removed with the focus in it is what leaves iOS believing in its keyboard. */
export function leaveField(root: Element | null | undefined, win?: Win): void {
  const a = winOr(win)?.document?.activeElement as HTMLElement | null | undefined
  if (a && root?.contains(a) && isTextField(a)) a.blur()
}

const SETTLE_MS = [0, 120, 400]   // the keyboard takes about 350 ms to go

/**
 * The installed iPhone app: the document stays where it is. iOS may still move it while a field is
 * typed in, to show the field above the keys; once nothing is, the top is the only right place, so
 * it is put back without measuring anything. Returns stop().
 */
export function keepShellStill(win?: Win): () => void {
  const w = winOr(win)
  if (!w || !w.document.documentElement.classList.contains('shell')) return () => {}
  const root = w.document.documentElement
  const vv = w.visualViewport
  const timers = new Set<number>()
  const settle = () => {
    const typing = isTyping(w)
    root.classList.toggle('typing', typing)
    if (typing || (vv?.scale || 1) > 1.01) return
    if ((w.scrollY || 0) > 0 || (vv?.offsetTop || 0) > 0 || (vv?.pageTop || 0) > 0) w.scrollTo(0, 0)
  }
  const later = () => {
    for (const ms of SETTLE_MS) {
      const id = w.setTimeout(() => { timers.delete(id); settle() }, ms)
      timers.add(id)
    }
  }
  const targets: [EventTarget | null | undefined, string, () => void][] = [
    [w.document, 'focusin', settle], [w.document, 'focusout', later], [w.document, 'visibilitychange', later],
    [w, 'pageshow', later], [w, 'orientationchange', later], [w, 'resize', settle], [w.document, 'scroll', settle],
    [vv, 'resize', later], [vv, 'scroll', settle],
  ]
  for (const [t, type, fn] of targets) t?.addEventListener(type, fn)
  settle()
  return () => {
    for (const [t, type, fn] of targets) t?.removeEventListener(type, fn)
    timers.forEach(id => w.clearTimeout(id))
    root.classList.remove('typing')
  }
}

/**
 * Gives the installed iPhone app the shell layout, before the first render.
 * NOT CALLED since 2026-12-28: on a real iPhone the whole screen went black as soon as a field took
 * the focus and the keyboard came up. The window scrolls there again, as in a tab. Do not turn it
 * back on without trying a weight field, on a real iPhone, in the app added to the Home Screen.
 */
export function applyShell(win?: Win): boolean {
  const w = winOr(win)
  if (!w || !isIosApp(w)) return false
  w.document.documentElement.classList.add('shell')
  return true
}
