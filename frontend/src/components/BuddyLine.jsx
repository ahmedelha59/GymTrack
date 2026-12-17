import { Fragment } from 'react'
import { useGymbros } from '../lib/gymbros-api.js'
import { buddiesOn } from '../lib/gymbros.ts'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'

// Under an exercise in the workout: what a gymbro training now has done on it, live
// (components/GymbrosLive.jsx). "Karim: 140×6, 140×5". Nothing when nobody has.
export default function BuddyLine({ exId, unit }) {
  const live = useGymbros(s => s.live)
  const rows = buddiesOn(live, exId, unit, t)
  if (!rows.length) return null
  return <div className="buddy-line small" aria-live="polite">
    <Icon name="person" />
    <span>{rows.map((b, i) => <Fragment key={b.id}>{i ? ' · ' : ''}<b>{b.name}</b>{': '}{b.sets.map((l, j) => <Fragment key={j}>{j ? ', ' : ''}<bdi dir="ltr">{l}</bdi></Fragment>)}</Fragment>)}</span>
  </div>
}
