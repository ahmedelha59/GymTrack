// GymTrack: the Profile tab, in two parts. It opens on the showcase, what others see
// (docs/dev/SOCIAL_PROFILES.md); my space (?part=space, views/MySpace.jsx) is my day, seen by me
// alone. The showcase's lifts, activity and records
// come from this device's log, so it works with no profile made, signed out and offline; followers
// and posts need the profile.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { MyFace, avatarSheet } from '../components/Avatar.jsx'
import { openPasswordRegister } from '../components/PasswordAuth.jsx'
import { useSocial, loadMe, loadPosts, syncStats, myStats } from '../lib/social.js'
import { avatarOf } from '../lib/avatar.js'
import { ProfileHead, LiftsBand, ActivityCard, RecordRows, PostCard, MorePosts, peopleSheet, liftSheet } from '../components/Social.jsx'
import { profileEditSheet } from '../components/ProfileEdit.jsx'
import { publishSheet } from '../components/PublishSheet.jsx'
import { useConnectionTrouble } from '../components/SyncBanner.jsx'
import { SeasonDeco } from '../components/Seasonal.jsx'
import MySpace from './MySpace.jsx'
import { MOBILE } from '../lib/mobile.js'
import { FounderTag, founder } from '../components/Handle.jsx'
import { useTour } from '../lib/tour.js'
import { t } from '../lib/i18n.js'

export default function Profile() {
  const nav = useNavigate()
  const [q, setQ] = useSearchParams()
  // The guided tour points at things of my space, so it finds that part open.
  const tour = useTour()
  const part = q.get('part') === 'space' || (tour && q.get('part') !== 'show') ? 'space' : 'show'
  // The banner switched off and the sync stuck: a dot on the gear (Settings → Show connection status).
  const trouble = useConnectionTrouble()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const social = useSocial()
  const [tab, setTab] = useState('posts')
  const uid = !MOBILE && user?.id || ''
  const mine = social.uid === uid ? social : { me: undefined, posts: null }
  const me = uid ? mine.me : null
  const [err, setErr] = useState(false)
  useEffect(() => {
    if (!uid) return
    loadMe(uid).then(p => { setErr(false); if (p) syncStats(useStore.getState().S, uid) }).catch(() => setErr(true))
  }, [uid])
  const picks = me?.lifts || []
  const stats = useMemo(() => myStats(S, picks), [S.workouts, S.bodyweight, S.unit, S.modules, S.keyLifts, picks.join()])   // eslint-disable-line react-hooks/exhaustive-deps
  const share = async () => {
    const url = location.origin + location.pathname + '#/u/' + uid
    try {
      if (navigator.share) await navigator.share({ title: me.handle, text: t('Follow me on GymTrack: {0}', me.handle), url })
      else { await navigator.clipboard.writeText(url); useUI.getState().toast(t('Copied')) }
    } catch (e) { if (e?.name !== 'AbortError') useUI.getState().toast(url) }
  }
  const counts = [{ label: t('Workouts'), n: stats.n, onClick: () => nav('/history') },
    // Until the first answer ever: a dash in their place, so that nothing jumps.
    ...(me || (uid && me === undefined) ? [{ label: t('Followers'), n: mine.followers, onClick: () => peopleSheet({ kind: 'followers', uid, nav }) },
      { label: t('Following'), n: mine.following, onClick: () => peopleSheet({ kind: 'following', uid, nav }) }] : [])]
  const seenBy = me?.visibility === 'private' ? t('Followers') : t('Public')
  const open = lift => liftSheet({ lift, nav })
  return <div className="narrow pf">
    <div className="hdr">
      <SeasonDeco spot="header-bats" />
      <div className="grow"><h1 className="pf-h1">{me?.handle || (uid && me === undefined && !err ? '\u00a0' : user?.name || t('Profile'))}</h1></div>
      <div className="hdr-actions">
        {me && <button className="iconbtn" onClick={share} aria-label={t('Share')}><Icon name="share" /></button>}
        <button className="iconbtn" data-tour="settings-gear" onClick={() => nav('/settings')} aria-label={trouble ? t('Settings') + ', ' + t('Connection problem') : t('Settings')}><Icon name="gear" />{trouble && <span className="tab-dot" aria-hidden="true" />}</button>
      </div>
    </div>
    <div className="pf-part" role="tablist" data-tour="profile-parts">
      {[['show', t('Showcase'), me?.visibility === 'private' ? 'people' : 'globe', me === null ? t('What others see') : seenBy], ['space', t('My space'), 'lock', t('Private')]].map(([k, label, icon, sub]) =>
        <button key={k} type="button" role="tab" aria-selected={part === k} onClick={() => { if (part !== k) setQ({ part: k }, { replace: true }) }}><b>{label}</b><span><Icon name={icon} />{sub}</span></button>)}
    </div>
    {part === 'space' ? <MySpace /> : <>
    <ProfileHead face={<MyFace name={me?.handle || user?.name} />} counts={counts} bio={me?.bio} streak={stats.streak} level={stats.level} tag={founder(me) && <FounderTag />} />
    <LiftsBand lifts={stats.best.slice(0, 3)} onOpen={open} />
    {me ? <div className="pf-acts">
      <Button className="grey" icon="pencil" onClick={() => profileEditSheet()}>{t('Edit')}</Button>
      <Button variant="primary" onClick={() => publishSheet()}>{t('Publish')}</Button>
    </div>
      : !uid ? !MOBILE && <div className="card pf-make"><h2>{t('Show your lifts')}</h2><p className="muted small">{t('Create your profile to be followed, follow your friends and publish your records. Nobody can find you until you do.')}</p><Button variant="primary" onClick={() => openPasswordRegister()}>{t('Create an account')}</Button></div>
      : me === null ? <div className="card pf-make"><h2>{t('Show your lifts')}</h2><p className="muted small">{t('Create your profile to be followed, follow your friends and publish your records. Nobody can find you until you do.')}</p><Button variant="primary" onClick={() => profileEditSheet()}>{t('Create my profile')}</Button></div>
      : err && <div className="muted small pf-off">{t('Could not reach GymTrack. Your followers and posts will be back once you are online.')}</div>}
    {me && <Steps S={S} me={me} uid={uid} />}
    <ActivityCard stats={stats} />
    {me && <div className="pf-tabs" role="tablist">
      {[['posts', t('Posts')], ['recs', t('Records')]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>}
    {me && tab === 'posts' ? (!mine.posts ? !err && <div className="empty">{t('Loading…')}</div> : mine.posts.length ? <>
      {mine.posts.map(p => <PostCard key={p.id} post={p} mine={!p.by} by={p.by || { id: uid, handle: me.handle }} />)}
      <MorePosts posts={mine.posts} load={async at => { const more = await loadPosts(uid, at); useSocial.setState(s => ({ posts: [...s.posts, ...more] })); return more.length }} />
    </> : <div className="empty">{t('Nothing published yet.')}</div>)
      : <>{!me && <h2 className="sect-t pf-rec-t">{t('Records')}</h2>}<RecordRows recs={stats.recs} onOpen={open} /></>}
    </>}
  </div>
}

/** What a new profile still misses, until it is done or put away. */
function Steps({ S, me, uid }) {
  const key = 'gt_steps:' + uid
  const [off, setOff] = useState(() => { try { return !!localStorage.getItem(key) } catch { return false } })
  const steps = [[t('Add a photo'), !!avatarOf(S), () => avatarSheet(me.handle)], [t('Write your bio'), !!me.bio, () => profileEditSheet()], [t('Choose your 3 lifts'), (me.lifts || []).length > 0, () => profileEditSheet()]]
  const done = steps.filter(x => x[1]).length
  if (off || done === steps.length) return null
  const hide = () => { try { localStorage.setItem(key, '1') } catch { /* private mode */ } setOff(true) }
  return <div className="card pf-steps">
    <div className="pf-card-h"><h2>{t('Profile {0} of {1} complete', String(done), String(steps.length))}</h2><button type="button" className="fd-x" aria-label={t('Hide')} onClick={hide}><Icon name="xmark" /></button></div>
    <div className="pf-prog" aria-hidden="true"><i style={{ width: (100 * done) / steps.length + '%' }} /></div>
    {steps.map(([label, ok, on]) => <button key={label} type="button" className="pf-step" disabled={ok} onClick={on}><span className={'pf-ck' + (ok ? ' on' : '')}><Icon name="check" /></span>{label}{!ok && <Icon name="chevronRight" className="chev" />}</button>)}
  </div>
}
