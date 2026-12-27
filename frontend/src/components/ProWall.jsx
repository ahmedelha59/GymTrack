import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { t } from '../lib/i18n.js'
import { lockedIn } from '../lib/pro.ts'
import { NEWS } from '../lib/gt-news.js'
import { useTour } from '../lib/tour.js'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'

// GymTrack: where a member meets a subscription (views/Pro.jsx is the page itself). Nothing here
// shows while the sale is closed, and nothing ever comes up during a workout.

export const useLocked = feat => useStore(s => lockedIn(s.config, feat))

/** True when it is for subscribers and this account is not one: a sheet then says so. */
export function proWall(feat) {
  if (!lockedIn(useStore.getState().config, feat)) return false
  useUI.getState().openSheet(close => <WallSheet close={close} />)
  return true
}

function WallSheet({ close, title = t('This is part of GymTrack Pro'), text = t('Your workouts, history, records and gymbros stay free.') }) {
  const nav = useNavigate()
  return <div className="pro-wall">
    <h2>{title}</h2>
    <p className="muted">{text}</p>
    <Button variant="primary" onClick={() => { close(); nav('/pro') }}>{t('See GymTrack Pro')}</Button>
    <Button variant="ghost" onClick={close}>{t('Later')}</Button>
  </div>
}

/** In the place of a card kept for subscribers. */
export function ProCard({ title }) {
  const nav = useNavigate()
  return <div className="card pro-card"><h2>{title}</h2><p className="muted">{t('This is part of GymTrack Pro')}</p><Button size="sm" onClick={() => nav('/pro')}>{t('See GymTrack Pro')}</Button></div>
}

/** Once, the first time the app opens after the sale did: what changes, and what does not. */
export function ProNews() {
  const due = useStore(s => !!s.config?.pro?.locked?.length && !s.S.proSeen && (s.S.newsSeen || 0) >= NEWS && !s.S.active && !s.tourSandbox)
  const tour = useTour()
  useEffect(() => {
    if (!due || tour) return
    const id = setTimeout(() => {
      if (useUI.getState().sheets.length) return
      useStore.getState().update(s => { s.proSeen = true })
      useUI.getState().openSheet(close => <WallSheet close={close} title={t('GymTrack Pro is here')} text={t('Your workouts, history, records and gymbros stay free.') + ' ' + t('A few extras now come with a subscription.')} />)
    }, 800)
    return () => clearTimeout(id)
  }, [due, tour])
  return null
}
