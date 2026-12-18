import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useTour, startTour } from '../lib/tour.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { t } from '../lib/i18n.js'

// GymTrack: what the app does beyond openGym, shown once on Home to a profile that had the app
// before (S.newsSeen below NEWS). A new profile gets the tour instead, which shows the same things
// on the real screens (lib/tour.js), and starts with newsSeen set (store/useStore.js freshState).
// Bump NEWS when a new batch of features deserves the sheet again.
export const NEWS = 1

const ITEMS = [
  { icon: 'person', tint: 'var(--acc)', go: '/settings/gymbros', title: () => t('Train together'), text: () => t('Invite your friends. You see each other’s sets live, exercise by exercise.') },
  { icon: 'chat', tint: 'var(--blue)', go: '/coach', title: () => t('AI coach'), text: () => t('Ask about your training. It knows your programme and your numbers, and can change your sessions.') },
  { icon: 'target', tint: 'var(--orange)', go: null, title: () => t('Max tests'), text: () => t('The coach suggests a real max at the right moment. Your result sets your next weights.') },
  { icon: 'apple', tint: 'var(--green)', go: null, title: () => t('Nutrition'), text: () => t('Calorie and protein targets on Home. Log a meal, the coach estimates it.') },
  { icon: 'calendar', tint: 'var(--teal)', go: null, title: () => t('My week'), text: () => t('Your last 7 days in one card: workouts, fatigue, food. Share it with the coach.') },
  { icon: 'music', tint: 'var(--green)', go: '/settings/music', title: () => t('Spotify'), text: () => t('Your playlist on Home, one tap before the warm-up.') },
  { icon: 'bell', tint: 'var(--red)', go: '/settings/guide', title: () => t('Install the app'), text: () => t('On your home screen, with reminders and gymbro invitations as notifications.') },
]

function NewsSheet({ close }) {
  const nav = useNavigate()
  const done = () => useStore.getState().update(s => { s.newsSeen = NEWS })
  const go = path => { done(); close(); nav(path) }
  return <>
    <h3 style={{ marginBottom: 4 }}>{t('What’s new in GymTrack')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('Everything you knew is still here. This is what came with it.')}</p>
    <div className="list news-list">
      {ITEMS.map(it => {
        const body = <>
          <span className="news-i" style={{ color: it.tint }}><Icon name={it.icon} /></span>
          <div className="grow"><div className="tt">{it.title()}</div><div className="muted small">{it.text()}</div></div>
          {it.go && <Icon name="chevronRight" className="chev" />}
        </>
        return it.go
          ? <button key={it.icon + it.go} type="button" className="item" onClick={() => go(it.go)}>{body}</button>
          : <div key={it.icon} className="item">{body}</div>
      })}
    </div>
    <div className="duo-actions">
      <Button variant="primary" onClick={() => { done(); close() }}>{t('Let’s go')}</Button>
      <Button variant="ghost" onClick={() => { done(); close(); nav('/home'); startTour() }}>{t('Take the tour')}</Button>
    </div>
  </>
}

/** On Home: opens the sheet once, when nothing else is in the way (a workout, the tour). */
export default function GymTrackNews() {
  const seen = useStore(s => s.S.newsSeen || 0)
  const busy = useStore(s => !!s.S.active || !!s.tourSandbox)
  const tour = useTour()
  useEffect(() => {
    if (seen >= NEWS || busy || tour) return
    const id = setTimeout(() => {
      if (useUI.getState().sheets.length) return
      useUI.getState().openSheet(close => <NewsSheet close={close} />)
    }, 800)
    return () => clearTimeout(id)
  }, [seen, busy, tour])
  return null
}
