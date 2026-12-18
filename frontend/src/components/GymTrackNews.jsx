import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useTour, startTour } from '../lib/tour.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { nutritionSheet } from './NutritionCard.jsx'
import { weekSheet } from './WeekCard.jsx'
import { useChat, unreadTotal } from '../lib/chat.js'
import { t } from '../lib/i18n.js'

// GymTrack: what the app does beyond openGym, shown once on Home to a profile that had the app
// before (S.newsSeen below NEWS). A new profile gets the tour instead, which shows the same things
// on the real screens (lib/tour.js), and starts with newsSeen set (store/useStore.js freshState).
// Bump NEWS when a new batch of features deserves the sheet again.
export const NEWS = 1

// `go` is a screen, `open` a sheet; an item with neither (max tests) lives inside the coach.
const ITEMS = [
  { icon: 'person', tint: 'var(--acc)', go: '/settings/gymbros', short: () => t('Gymbros'), title: () => t('Train together'), text: () => t('Invite your friends. You see each other’s sets live, exercise by exercise.') },
  { icon: 'chat', tint: 'var(--blue)', go: '/coach', short: () => t('Coach'), title: () => t('AI coach'), text: () => t('Ask about your training. It knows your programme and your numbers, and can change your sessions.') },
  { icon: 'target', tint: 'var(--orange)', go: '/coach', title: () => t('Max tests'), text: () => t('The coach suggests a real max at the right moment. Your result sets your next weights.') },
  { icon: 'apple', tint: 'var(--green)', open: nutritionSheet, short: () => t('Nutrition'), title: () => t('Nutrition'), text: () => t('Calorie and protein targets on Home. Log a meal, the coach estimates it.') },
  { icon: 'calendar', tint: 'var(--teal)', open: weekSheet, short: () => t('My week'), title: () => t('My week'), text: () => t('Your last 7 days in one card: workouts, fatigue, food. Share it with the coach.') },
  { icon: 'music', tint: 'var(--green)', go: '/settings/music', short: () => t('Spotify'), title: () => t('Spotify'), text: () => t('Your playlist on Home, one tap before the warm-up.') },
  { icon: 'bell', tint: 'var(--red)', go: '/settings/guide', short: () => t('Install'), title: () => t('Install the app'), text: () => t('On your home screen, with reminders and gymbro invitations as notifications.') },
]

function NewsSheet({ close }) {
  const nav = useNavigate()
  const done = () => useStore.getState().update(s => { s.newsSeen = NEWS })
  const go = it => { done(); close(); if (it.go) nav(it.go); else setTimeout(it.open, 0) }
  return <>
    <h3 style={{ marginBottom: 4 }}>{t('What’s new in GymTrack')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('Everything you knew is still here. This is what came with it.')}</p>
    <div className="list news-list">
      {ITEMS.map(it => {
        const body = <>
          <span className="news-i" style={{ color: it.tint }}><Icon name={it.icon} /></span>
          <div className="grow"><div className="tt">{it.title()}</div><div className="muted small">{it.text()}</div></div>
          <Icon name="chevronRight" className="chev" />
        </>
        return <button key={it.icon} type="button" className="item" onClick={() => go(it)}>{body}</button>
      })}
    </div>
    <div className="duo-actions news-actions">
      <Button variant="primary" onClick={() => { done(); close() }}>{t('Let’s go')}</Button>
      <Button variant="ghost" onClick={() => { done(); close(); nav('/home'); startTour() }}>{t('Take the tour')}</Button>
    </div>
  </>
}

export const openNews = () => useUI.getState().openSheet(close => <NewsSheet close={close} />)

/** Home, under the greeting: one tap to each new feature, and to the sheet itself. */
export function ShortcutsRow() {
  const nav = useNavigate()
  const items = ITEMS.filter(it => it.short)
  const user = useStore(s => s.user)
  const unread = useChat(s => unreadTotal(s.convs))
  return <div className="shortcuts" data-tour="home-shortcuts">
    {user && <button type="button" className="shortcut" onClick={() => nav('/chat')}>
      <span className="shortcut-i" style={{ color: 'var(--acc)' }}><Icon name="chat" />{unread > 0 && <span className="shortcut-badge">{unread > 9 ? '9+' : unread}</span>}</span>
      <span className="shortcut-l">{t('Messages')}</span>
    </button>}
    {items.map(it => <button key={it.icon} type="button" className="shortcut" onClick={() => it.go ? nav(it.go) : it.open()}>
      <span className="shortcut-i" style={{ color: it.tint }}><Icon name={it.icon} /></span>
      <span className="shortcut-l">{it.short()}</span>
    </button>)}
    <button type="button" className="shortcut" onClick={openNews}>
      <span className="shortcut-i" style={{ color: 'var(--yellow, #ffd60a)' }}><Icon name="sparkles" /></span>
      <span className="shortcut-l">{t('What’s new')}</span>
    </button>
  </div>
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
      openNews()
    }, 800)
    return () => clearTimeout(id)
  }, [seen, busy, tour])
  return null
}
