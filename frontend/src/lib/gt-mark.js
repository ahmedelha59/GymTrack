// The GymTrack mark (logo E4): a chamfered G behind a T that overlaps it, both leaning 14°, filled
// in the brand red. One source for every place that draws it: the app (components/BrandLogo.jsx),
// the boot screen (index.html, copied by hand), shared pictures (card-draw.js), printouts
// (print-doc.js) and the icons (resources/icon.svg).
//
// Grid: 174.34 × 110, flat filled shapes, the G first and the T on top.
export const GT_W = 174.34
export const GT_H = 110
export const GT_PATHS = [
  'M0 77.56L24.35 110L69.47 110L90.64 93.06L102.87 44L73.37 44L59.88 66L90.88 66L90.27 68.44L65.84 88L38.95 88L24.27 68.44L30.98 41.56L55.41 22L80.35 22L83.81 8.14L85.84 0L51.78 0L11.25 32.44Z',
  'M100.34 0L174.34 0L158.85 22L134.85 22L115.4 100L90.91 110L112.85 22L84.85 22L87.84 10Z',
]
export const GT_RED = '#e5191f'

/** The mark as an SVG string, `cls` on the <svg>. Filled, so colour is `fill`. */
export function gtSvg({ cls = '', color = GT_RED } = {}) {
  return `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 ${GT_W} ${GT_H}" aria-hidden="true">`
    + `<g fill="${color}">` + GT_PATHS.map(d => `<path d="${d}"/>`).join('') + '</g></svg>'
}
