// GymTrack: the "GT" mark (lib/gt-mark.js) in brand red, and the name as "Gym" plus "Track" in red.
// Brand colours, not the accent: the accent is the user's, the logo is not. Never mirrored in RTL.
import { GT_W, GT_H, GT_PATHS, GT_RED } from '../lib/gt-mark.js'

function Shapes({ color = 'currentColor' }) {
  return (
    <g fill={color}>
      {GT_PATHS.map(d => <path key={d} d={d} />)}
    </g>
  )
}

/** The mark alone, `height` px high (width follows). `color` only for a one-colour use. */
export function BrandMark({ height = 24, color = GT_RED, className, style }) {
  return (
    <svg className={className} viewBox={`0 0 ${GT_W} ${GT_H}`} width={height * GT_W / GT_H} height={height}
      aria-hidden="true" focusable="false" style={{ flex: 'none', ...style }}>
      <Shapes color={color} />
    </svg>
  )
}

/** The lockup at `size` px type: the mark, then "Gym" (follows the theme) and "Track" in red. */
export default function BrandLogo({ size = 34, as: Tag = 'span', className = '', style }) {
  return (
    <Tag className={('brand-lockup ' + className).trim()} dir="ltr" style={{ fontSize: size, ...style }}>
      <svg className="brand-lockup-mark" viewBox={`0 0 ${GT_W} ${GT_H}`} aria-hidden="true" focusable="false">
        <Shapes />
      </svg>
      <span className="brand-lockup-open">Gym</span><span className="brand-lockup-gym">Track</span>
    </Tag>
  )
}
