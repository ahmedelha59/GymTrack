// GymTrack: Home, the news feed (docs/dev/FEED.md). Today's session on one row, then what the
// people I follow published, newest first. My own day (week, food, weight) is the first part of the
// Profile tab (views/MySpace.jsx).
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { useConnectionTrouble } from '../components/SyncBanner.jsx'
import { DuoInviteCard } from '../components/DuoStart.jsx'
import GymTrackNews from '../components/GymTrackNews.jsx'
import InstallOffer from '../components/InstallOffer.jsx'
import { lookOnStart } from '../components/WhatsNew.jsx'
import { openPasswordRegister } from '../components/PasswordAuth.jsx'
import { startOrPreview, startPickerSheet } from '../components/StartSheets.jsx'
import { PostCard, PeopleCards, MorePosts, fail } from '../components/Social.jsx'
import { profileEditSheet } from '../components/ProfileEdit.jsx'
import { publishSheet } from '../components/PublishSheet.jsx'
import { starterPlanSheet, workoutDetailSheet } from '../sheets.jsx'
import { useFeed, useSocial, loadFeed, forgetFeed, syncStats } from '../lib/social.js'
import { useChat, unreadTotal } from '../lib/chat.js'
import { usePull, PULL_AT } from '../lib/use-pull.js'
import { dayState } from '../lib/feed.ts'
import { isOn } from '../lib/modules.js'
import { MOBILE } from '../lib/mobile.js'
import { DAYN, todayISO } from '../lib/format.ts'
import { t, tn } from '../lib/i18n.js'

// Coming back to Home within a minute shows what was read; the app coming back to the front reads
// again after five. Nothing is asked on a timer: every call is billed.
const FRESH = 60000
const BACK = 5 * 60000

const badge = n => n > 0 && <span className="shortcut-badge">{n > 9 ? '9+' : n}</span>

export default function Feed() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const ready = useStore(s => s.ready)
  const uid = (!MOBILE && user?.id) || ''
  const all = useFeed()
  const feed = all.uid === uid ? all : { posts: null, by: {}, people: [], unread: 0 }
  const social = useSocial()
  const me = social.uid === uid ? social.me : undefined
  const unread = useChat(s => unreadTotal(s.convs))
  const trouble = useConnectionTrouble()
  // Once per app start: What's new after an update (components/WhatsNew.jsx), once the profile is in.
  useEffect(() => { if (ready) lookOnStart(useStore.getState().S, () => nav('/settings/about')) }, [ready])   // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = async () => {
    await loadFeed(uid)
    if (useSocial.getState().me) syncStats(useStore.getState().S, uid)
  }
  useEffect(() => {
    if (!uid) { if (ready) forgetFeed(); return }
    const old = ms => { const f = useFeed.getState(); return f.uid !== uid || Date.now() - f.at > ms }
    if (old(FRESH)) refresh().catch(() => {})
    const seen = () => { if (document.visibilityState === 'visible' && old(BACK)) refresh().catch(() => {}) }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [uid, ready])   // eslint-disable-line react-hooks/exhaustive-deps
  const { pull, busy } = usePull(() => uid && refresh())

  const posts = feed.posts || []
  const others = posts.some(p => p.uid !== uid)
  const gone = (_, again) => { if (again) refresh().catch(fail) }
  const card = p => <PostCard key={p.id} post={p} by={feed.by[p.uid] || { id: p.uid, handle: me?.handle || '' }} mine={p.uid === uid} inFeed onGone={gone} />
  const people = title => <PeopleCards people={feed.people} title={title} onFollow={rel => { if (rel === 'ok' && !others) refresh().catch(() => {}) }} />
  const cut = Math.min(posts.length, 3)
  const published = p => p.uid === uid && p.wid
  return <div className="narrow pf fd">
    <div className="hdr">
      <div className="grow"><h1>GymTrack</h1></div>
      {uid && <div className="hdr-actions" data-tour="feed-actions">
        <button className="iconbtn" onClick={() => nav('/people')} aria-label={t('Find people') + (social.requests && me ? ` (${social.requests})` : '')}><Icon name="magnifier" /></button>
        <button className="iconbtn" onClick={() => nav('/chat')} aria-label={t('Messages') + (unread ? ` (${unread})` : '')}><Icon name="chat" />{badge(unread)}</button>
        <button className="iconbtn" onClick={() => nav('/activity')} aria-label={t('Activity') + (feed.unread ? ` (${feed.unread})` : '')}><Icon name="bell" />{badge(feed.unread)}</button>
      </div>}
    </div>
    {(pull > 0 || busy) && <div className="fd-pull" style={{ height: busy ? 44 : pull }} role="status" aria-label={busy ? t('Loading…') : undefined}><Icon name="reset" className={busy ? 'spin' : pull >= PULL_AT ? 'on' : ''} /></div>}
    <GymTrackNews />
    <InstallOffer />
    <DuoInviteCard />
    <DayRow uid={uid} done={posts.filter(published).map(p => p.wid)} />
    {trouble && !uid ? null : feed.off && <div className="muted small fd-off">{posts.length ? t('You are offline. This is the last feed read.') : t('Could not reach GymTrack. Try again.')} <button type="button" className="pf-more" onClick={() => refresh().catch(fail)}>{t('Try again')}</button></div>}

    {!uid ? !MOBILE && <div className="fd-hello">
      <h2>{t('Your friends’ workouts')}</h2>
      <p className="muted">{t('Create an account to follow them, react to their records and share yours.')}</p>
      <Button variant="primary" onClick={() => openPasswordRegister()}>{t('Create an account')}</Button>
      <Button variant="ghost" onClick={() => nav('/profile?part=space')}>{t('My space')}</Button>
    </div>
    : feed.posts === null ? !feed.off && <div className="empty">{t('Loading…')}</div> : <>
      {me === null && <div className="card pf-make"><h2>{t('Show your lifts')}</h2><p className="muted small">{t('Create your profile to be followed, follow your friends and publish your records. Nobody can find you until you do.')}</p><Button variant="primary" onClick={() => profileEditSheet()}>{t('Create my profile')}</Button></div>}
      {others ? <>
        {posts.slice(0, cut).map(card)}
        {people(t('People you may know'))}
        {posts.slice(cut).map(card)}
        {feed.more ? <MorePosts posts={posts} load={async () => { await loadFeed(uid, { older: true }); return useFeed.getState().more ? 20 : 0 }} />
          : <div className="fd-end"><Icon name="checkCircle" /><b>{t('You are up to date')}</b><span>{t('You have seen everything from the people you follow.')}</span><Button variant="ghost" onClick={() => nav('/people')}>{t('Find people')}</Button></div>}
      </> : <>
        <div className="fd-hello">
          <h2>{t('Your feed fills up with your friends')}</h2>
          <p className="muted">{t('Follow someone: their records and workouts show up here.')}</p>
          <Button variant="primary" icon="share" onClick={() => nav('/settings/invites')}>{t('Invite a friend')}</Button>
        </div>
        {people(t('Start with them'))}
        {posts.map(card)}
      </>}
    </>}
  </div>
}

/** Today's session, one tap away whatever the feed holds. Gone once it is published. */
function DayRow({ uid, done }) {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const d = dayState(S, todayISO())
  if (d.k === 'done' && done.includes(d.w.id)) return null
  const streak = isOn(S, 'motivation')
  const row = {
    live: () => ({ icon: 'play', title: d.title || t('Workout'), sub: t('In progress'), go: t('Resume'), on: () => nav('/workout') }),
    edit: () => ({ icon: 'pencil', title: d.title || t('Workout'), sub: t('Edit workout'), go: t('Resume'), on: () => nav('/workout') }),
    next: () => ({ icon: 'dumbbell', title: d.title, sub: t('Today’s plan'), go: t('Start'), on: () => startOrPreview(d.ids) }),
    done: () => ({ icon: 'checkCircle', title: d.title || t('Workout'), sub: streak && d.prs ? tn('Done, {0} record beaten', 'Done, {0} records beaten', d.prs) : t('Done'),
      ...(uid ? { go: t('Publish'), on: () => publishSheet(d.w.id) } : { go: t('See'), on: () => workoutDetailSheet(d.w) }) }),
    rest: () => ({ icon: 'moon', title: t('Rest day'), sub: d.next ? t('Next session: {0}, {1}', t(DAYN[d.next.weekday]), d.next.name) : '', go: t('Start'), on: startPickerSheet, quiet: true }),
    new: () => ({ icon: 'calendar', title: t('Welcome!'), sub: t('Pick a plan to get going'), go: t('Choose'), on: starterPlanSheet }),
  }[d.k]()
  return <div className={'fd-day' + (row.quiet ? ' quiet' : '')} data-tour="today">
    <span className="fd-day-i"><Icon name={row.icon} /></span>
    <button type="button" className="fd-day-t" onClick={() => nav('/profile?part=space')}><b>{row.title}</b>{row.sub && <span>{row.sub}</span>}</button>
    <button type="button" className="fd-go" onClick={row.on}>{row.go}</button>
  </div>
}
