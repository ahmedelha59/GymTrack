// GymTrack: someone's round face in the chat. Their photo (GET /api/avatar, netlify/profile-core.mjs),
// their built-in icon, else the first letter of their name. `av` comes with each member of a
// conversation: a preset's id, or the photo's version (a number).
import { useState } from 'react'
import Glyph from './Glyph.jsx'
import Icon from './Icon.jsx'
import { AVATAR_PRESETS, initialOf } from '../lib/avatar.js'
import { appBase } from '../lib/api.js'

const PRESET = Object.fromEntries(AVATAR_PRESETS.map(p => [p.id, p]))

export default function PersonFace({ id, name, av, group = false, className = 'chat-face' }) {
  const [broken, setBroken] = useState(false)
  if (group) return <span className={className + ' group'} aria-hidden="true"><Icon name="people" /></span>
  if (typeof av === 'number' && av > 0 && id && !broken) {
    const src = appBase().replace(/\/$/, '') + `/api/avatar?u=${encodeURIComponent(id)}&v=${av}`
    return <span className={className + ' photo'} aria-hidden="true"><img src={src} alt="" draggable="false" decoding="async" loading="lazy" onError={() => setBroken(true)} /></span>
  }
  const p = typeof av === 'string' ? PRESET[av] : null
  if (p) return <span className={className + ' preset'} aria-hidden="true"><Glyph icon={p.icon} emoji={p.emoji} /></span>
  const letter = initialOf(name)
  return <span className={className} aria-hidden="true">{letter || <Icon name="person" />}</span>
}
