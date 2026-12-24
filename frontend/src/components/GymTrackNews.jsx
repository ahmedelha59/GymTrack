import { useEffect } from 'react'
import { isInstalled } from '../lib/install-offer.js'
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
import { NEWS } from '../lib/gt-news.js'
import { foodScanSheet } from './FoodScan.jsx'

// GymTrack: what the app does beyond openGym, shown once on Home to a profile that had the app
// before (S.newsSeen below NEWS). A new profile gets the tour instead, which shows the same things
// on the real screens (lib/tour.js), and starts with newsSeen set (store/useStore.js freshState).
// Bump NEWS (lib/gt-news.js) and add a RELEASES entry when a new batch deserves the sheet again.
export { NEWS }

// `go` is a screen, `open` a sheet; an item with neither (max tests) lives inside the coach.
const ITEMS = [
  { icon: 'person', tint: 'var(--acc)', go: '/settings/gymbros', short: () => t('Gymbros'), title: () => t('Train together'), text: () => t('Invite your friends. You see each other’s sets live, exercise by exercise.') },
  { icon: 'chat', tint: 'var(--blue)', go: '/coach', short: () => t('Coach'), title: () => t('AI coach'), text: () => t('Ask about your training. It knows your programme and your numbers, and can change your sessions.') },
  { icon: 'target', tint: 'var(--orange)', go: '/coach', title: () => t('Max tests'), text: () => t('The coach suggests a real max at the right moment. Your result sets your next weights.') },
  { icon: 'apple', tint: 'var(--green)', open: nutritionSheet, title: () => t('Nutrition'), text: () => t('Calorie and protein targets on Home. Log a meal, the coach estimates it.') },
  { icon: 'calendar', tint: 'var(--teal)', open: weekSheet, title: () => t('My week'), text: () => t('Your last 7 days in one card: workouts, fatigue, food. Share it with the coach.') },
  { icon: 'music', tint: 'var(--green)', go: '/settings/music', short: () => t('Spotify'), title: () => t('Spotify'), text: () => t('Your playlist on Home, one tap before the warm-up.') },
  { icon: 'bell', tint: 'var(--red)', go: '/settings/guide', short: () => t('Install'), title: () => t('Install the app'), text: () => t('On your home screen, with reminders and gymbro invitations as notifications.') },
]

// GymTrack: what each release brought, newest first. The sheet opens on the newest, once.
const RELEASES = [
  { v: 3, items: [
    { icon: 'person', tint: 'var(--acc)', go: '/profile', title: () => t('Your profile'), text: () => t('Your 3 best lifts, your weekly streak, your level and your activity on one screen. Choose private or public.') },
    { icon: 'trophy', tint: 'var(--yellow, #ffd60a)', go: '/profile', title: () => t('Publish your records'), text: () => t('At the end of a workout, tap Publish. Nothing goes out without your say.') },
    { icon: 'magnifier', tint: 'var(--blue)', go: '/people', title: () => t('Follow your friends'), text: () => t('Find them by username, compare your lifts, react and comment.') },
    { icon: 'stopwatch', tint: 'var(--orange)', go: '/plan', title: () => t('Tempo as a curve'), text: () => t('Launch your set and follow the ball on screen to keep the right pace.') },
    { icon: 'dumbbell', tint: 'var(--teal)', go: '/library', title: () => t('Where are the exercises?'), text: () => t('The list now opens from your profile, or with the dumbbell at the top of Programme.') },
  ] },
  { v: 2, items: [
    { icon: 'barcode', tint: 'var(--acc)', open: () => foodScanSheet(), title: () => t('Product scanner'), text: () => t('Scan a pack’s barcode: calories, protein, carbs, fat and Nutri-Score. One tap adds it to your day.') },
    { icon: 'house', tint: 'var(--blue)', go: '/home', title: () => t('A new Home'), text: () => t('Your week, today’s session, what you ate and your weight on one screen. Start or rest in one tap.') },
    { icon: 'person', tint: 'var(--acc)', go: '/home', title: () => t('Invite a gymbro to the session'), text: () => t('The button now sits in today’s session card.') },
    { icon: 'stopwatch', tint: 'var(--orange)', go: '/plan', title: () => t('Tempo and time under tension'), text: () => t('Set a tempo for each exercise. After each set you see your time under tension and how it compares with last time.') },
    { icon: 'magnifier', tint: 'var(--teal)', go: '/library', title: () => t('Find exercises in your own words'), text: () => t('Type “rear delts”, “upper chest” or “hamstrings”: the best-known exercises come first.') },
    { icon: 'calendar', tint: 'var(--green)', go: '/plan', title: () => t('Tidier programmes'), text: () => t('Move a routine into a programme with ⋯, and reorder the days of a cycle by holding and dragging.') },
    { icon: 'chat', tint: 'var(--blue)', go: '/chat', title: () => t('Instant chat'), text: () => t('Messages arrive at once, without reopening the app.') },
    { icon: 'trophy', tint: 'var(--yellow, #ffd60a)', go: '/stats', title: () => t('Clearer stats'), text: () => t('A shorter overview, and your badges in a tab of their own.') },
  ] },
]
const LATEST = RELEASES[0]

function NewsItem({ it, go }) {
  return <button type="button" className="item" onClick={() => go(it)}>
    <span className="news-i" style={{ color: it.tint }}><Icon name={it.icon} /></span>
    <div className="grow"><div className="tt">{it.title()}</div><div className="muted small">{it.text()}</div></div>
    <Icon name="chevronRight" className="chev" />
  </button>
}

function NewsSheet({ close }) {
  const nav = useNavigate()
  const done = () => useStore.getState().update(s => { s.newsSeen = NEWS })
  const go = it => { done(); close(); if (it.go) nav(it.go); else setTimeout(it.open, 0) }
  return <>
    <h3 style={{ marginBottom: 4 }}>{t('What’s new in GymTrack')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('Here is what just arrived. Tap a line to try it.')}</p>
    <div className="lbl2 news-sec">{t('In this version')}</div>
    <div className="list news-list">{LATEST.items.map(it => <NewsItem key={it.title()} it={it} go={go} />)}</div>
    <div className="lbl2 news-sec">{t('Already in GymTrack')}</div>
    <div className="list news-list">{ITEMS.map(it => <NewsItem key={it.icon + it.title()} it={it} go={go} />)}</div>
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
  // GymTrack (design audit 2026-12): Nutrition and My week have their place on Home itself, the
  // install shortcut goes once the app is installed. What's new is back last, with a dot until seen.
  const items = ITEMS.filter(it => it.short && !(it.go === '/settings/guide' && isInstalled()))
  const user = useStore(s => s.user)
  const unread = useChat(s => unreadTotal(s.convs))
  const fresh = useStore(s => (s.S.newsSeen || 0) < NEWS)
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
      <span className="shortcut-i" style={{ color: 'var(--yellow, #ffd60a)' }}><Icon name="sparkles" />{fresh && <span className="shortcut-dot" aria-label={t('New')} />}</span>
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
