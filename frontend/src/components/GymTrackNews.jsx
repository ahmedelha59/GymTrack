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
import { t } from '../lib/i18n.js'
import { NEWS } from '../lib/gt-news.js'
import { ProNews } from './ProWall.jsx'
import { foodScanSheet } from './FoodScan.jsx'
import { isOn } from '../lib/modules.js'

// GymTrack: what the app does beyond openGym, shown once on Home to a profile that had the app
// before (S.newsSeen below NEWS). A new profile gets the tour instead, which shows the same things
// on the real screens (lib/tour.js), and starts with newsSeen set (store/useStore.js freshState).
// Bump NEWS (lib/gt-news.js) and add a RELEASES entry when a new batch deserves the sheet again.
export { NEWS }

// `go` is a screen, `open` a sheet; an item with neither (max tests) lives inside the coach.
const ITEMS = [
  { icon: 'person', tint: 'var(--acc)', go: '/settings/invites', short: () => t('Gymbros'), title: () => t('Train together'), text: () => t('Invite your friends. You see each other’s sets live, exercise by exercise.') },
  { icon: 'chat', tint: 'var(--blue)', go: '/coach', short: () => t('Coach'), title: () => t('AI coach'), text: () => t('Ask about your training. It knows your programme and your numbers, and can change your sessions.') },
  { icon: 'target', tint: 'var(--orange)', go: '/coach', title: () => t('Max tests'), text: () => t('The coach suggests a real max at the right moment. Your result sets your next weights.') },
  { icon: 'apple', tint: 'var(--green)', open: nutritionSheet, title: () => t('Nutrition'), text: () => t('Your calorie and protein targets. Log a meal, the coach estimates it.') },
  { icon: 'calendar', tint: 'var(--teal)', open: weekSheet, title: () => t('My week'), text: () => t('Your last 7 days in one card: workouts, fatigue, food. Share it with the coach.') },
  { icon: 'music', tint: 'var(--green)', go: '/settings/music', short: () => t('Spotify'), title: () => t('Spotify'), text: () => t('Your playlist, one tap before the warm-up.') },
  { icon: 'bell', tint: 'var(--red)', go: '/settings/guide', short: () => t('Install'), title: () => t('Install the app'), text: () => t('On your home screen, with reminders and gymbro invitations as notifications.') },
]

// GymTrack: what each release brought, newest first. The sheet opens on the newest, once.
const RELEASES = [
  { v: 7, items: [
    { icon: 'machine', tint: 'var(--acc)', go: '/machines', title: () => t('Find your gym’s machine'), text: () => t('Technogym, Hammer Strength, Matrix… search by brand, add it to your plan and keep your weights for each machine.') },
    { icon: 'calendar', tint: 'var(--blue)', go: '/profile?part=space', title: () => t('Choose and look back at your workouts'), text: () => t('Tap a day to see its workout again, or choose the one you want to do.') },
    { icon: 'trophy', tint: 'var(--yellow)', go: '/stats', title: () => t('Publish your battles'), text: () => t('Tag your gymbro, show both scores and who leads. Find all your battles in Stats.') },
  ] },
  { v: 6, items: [
    { icon: 'person', tint: 'var(--green)', go: '/profile', title: () => t('Sign up without a code'), text: () => t('Share the app with your friends: they no longer need an invite to join.') },
  ] },
  { v: 5, items: [
    { icon: 'key', tint: 'var(--acc)', go: '/settings', title: () => t('Forgot your password?'), text: () => t('Get a code by e-mail and choose a new one.') },
    { icon: 'person', tint: 'var(--blue)', go: '/profile?part=show', title: () => t('Your profile opens on your Showcase'), text: () => t('Your private space is right beside it.') },
    { icon: 'lock', tint: 'var(--green)', go: '/settings', title: () => t('Accounts better protected'), text: () => t('Too many password tries, and signing in is blocked for a while.') },
  ] },
  { v: 4, items: [
    { icon: 'people', tint: 'var(--acc)', go: '/people', title: () => t('You follow each other? You are gymbros'), text: () => t('Messages, live sessions and battles open as soon as you follow each other. Your current gymbros stay.') },
    { icon: 'crown', tint: 'var(--blue)', go: '/people', title: () => t('A username for everyone'), text: () => t('Yours alone. Your friends find you with it, and you can sign in with it.') },
    { icon: 'gift', tint: 'var(--orange)', go: '/settings/invites', title: () => t('Refer a friend'), text: () => t('With your link, your friend makes an account and you are gymbros right away.') },
    { icon: 'house', tint: 'var(--acc)', go: '/home', title: () => t('Your friends’ feed'), text: () => t('Home shows their workouts and records. React and comment.') },
    { icon: 'lock', tint: 'var(--blue)', go: '/profile?part=space', title: () => t('My space'), text: () => t('Your week, your food and your weight are now in your Profile, visible only to you.') },
    { icon: 'bell', tint: 'var(--orange)', go: '/activity', title: () => t('The bell'), text: () => t('Who follows you, who reacted, who went past your record.') },
    { icon: 'plus', tint: 'var(--green)', go: '/home', title: () => t('Take a friend’s workout'), text: () => t('One tap adds it to your routines, without their weights.') },
    { icon: 'person', tint: 'var(--blue)', go: '/profile?part=show', title: () => t('Your profile photo'), text: () => t('Tap the circle on your profile to choose it.') },
  ] },
  { v: 3, items: [
    { icon: 'person', tint: 'var(--acc)', go: '/profile?part=show', title: () => t('Your profile'), text: () => t('Your 3 best lifts, your weekly streak, your level and your activity on one screen. Choose private or public.') },
    { icon: 'trophy', tint: 'var(--yellow, #ffd60a)', go: '/profile?part=show', title: () => t('Publish your records'), text: () => t('At the end of a workout, tap Publish. Nothing goes out without your say.') },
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

/** My space, at the end: one tap to what has no card there. Messages sit on top of the feed. */
export function ShortcutsRow() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const fresh = (S.newsSeen || 0) < NEWS
  const items = [
    ['chat', t('Coach'), () => nav('/coach')],
    ['gift', t('Invite'), () => nav('/settings/invites')],
    ['dumbbell', t('Exercises'), () => nav('/library')],
    isOn(S, 'body') && ['ruler', t('Measurements'), () => nav('/measurements')],
    ['calendar', t('Calendar'), () => import('../sheets.jsx').then(m => m.calendarSheet())],
    ['music', t('Spotify'), () => nav('/settings/music')],
    // The install guide goes once the app is installed.
    !isInstalled() && ['phoneScreen', t('Install'), () => nav('/settings/guide')],
    ['sparkles', t('What’s new'), openNews],
  ].filter(Boolean)
  return <div className="pf-go" style={{ '--n': 4 }} data-tour="home-shortcuts">{items.map(([icon, label, on]) => <button key={label} type="button" onClick={on}>
    <Icon name={icon} />{label}{icon === 'sparkles' && fresh && <span className="fd-dot" aria-label={t('New')} />}
  </button>)}</div>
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
  return <ProNews />
}
