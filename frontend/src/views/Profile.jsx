// GymTrack: my profile, the last tab (docs/dev/SOCIAL_PROFILES.md). The lifts, the activity and the
// records come from this device's log, so it works with no profile made, signed out and offline;
// followers and posts need the profile.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { AvatarFace } from '../components/Avatar.jsx'
import { openPasswordRegister } from '../components/PasswordAuth.jsx'
import { useSocial, loadMe, loadPosts, syncStats, myStats } from '../lib/social.js'
import { ProfileHead, LiftsBand, ActivityCard, RecordRows, PostCard, MorePosts, peopleSheet, fail } from '../components/Social.jsx'
import { profileEditSheet } from '../components/ProfileEdit.jsx'
import { publishSheet } from '../components/PublishSheet.jsx'
import { calendarSheet } from '../sheets.jsx'
import { isOn } from '../lib/modules.js'
import { MOBILE } from '../lib/mobile.js'
import { t } from '../lib/i18n.js'

export default function Profile() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const social = useSocial()
  const [tab, setTab] = useState('posts')
  const uid = !MOBILE && user?.id || ''
  const mine = social.uid === uid ? social : { me: undefined, posts: [] }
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
    ...(me ? [{ label: t('Followers'), n: mine.followers, onClick: () => peopleSheet({ kind: 'followers', uid, nav }) },
      { label: t('Following'), n: mine.following, onClick: () => peopleSheet({ kind: 'following', uid, nav }) }] : [])]
  const go = [['dumbbell', t('Exercises'), () => nav('/library')], isOn(S, 'body') && ['ruler', t('Measurements'), () => nav('/measurements')], ['calendar', t('Calendar'), () => calendarSheet()]].filter(Boolean)
  return <div className="narrow pf">
    <div className="hdr">
      <div className="grow"><h1 className="pf-h1">{me?.handle || user?.name || t('Profile')}</h1></div>
      <div className="hdr-actions">
        {me && <button className="iconbtn" onClick={() => nav('/people')} aria-label={t('Find people') + (mine.requests ? ` (${mine.requests})` : '')}><Icon name="magnifier" />{mine.requests > 0 && <span className="shortcut-badge">{mine.requests > 9 ? '9+' : mine.requests}</span>}</button>}
        {me && <button className="iconbtn" onClick={share} aria-label={t('Share')}><Icon name="share" /></button>}
        <button className="iconbtn" onClick={() => nav('/settings')} aria-label={t('Settings')}><Icon name="gear" /></button>
      </div>
    </div>
    <ProfileHead face={<AvatarFace name={me?.handle || user?.name} className="sp-avatar pf-face" />} counts={counts} bio={me?.bio} streak={stats.streak} level={stats.level} />
    <LiftsBand lifts={stats.best.slice(0, 3)} />
    {me ? <div className="pf-acts">
      <Button className="grey" icon="pencil" onClick={() => profileEditSheet()}>{t('Edit')}</Button>
      <Button variant="primary" onClick={() => publishSheet()}>{t('Publish')}</Button>
    </div>
      : !uid ? !MOBILE && <div className="card pf-make"><h2>{t('Show your lifts')}</h2><p className="muted small">{t('Create your profile to be followed, follow your friends and publish your records. Nobody can find you until you do.')}</p><Button variant="primary" onClick={() => openPasswordRegister()}>{t('Create an account')}</Button></div>
      : me === null ? <div className="card pf-make"><h2>{t('Show your lifts')}</h2><p className="muted small">{t('Create your profile to be followed, follow your friends and publish your records. Nobody can find you until you do.')}</p><Button variant="primary" onClick={() => profileEditSheet()}>{t('Create my profile')}</Button></div>
      : err && <div className="muted small pf-off">{t('Could not reach GymTrack. Your followers and posts will be back once you are online.')}</div>}
    <ActivityCard stats={stats} />
    <div className="pf-go" style={{ '--n': go.length }}>{go.map(([icon, label, on]) => <button key={icon} type="button" onClick={on}><Icon name={icon} />{label}</button>)}</div>
    {me && <div className="pf-tabs" role="tablist">
      {[['posts', t('Posts')], ['recs', t('Records')]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>}
    {me && tab === 'posts' ? (mine.posts.length ? <>
      {mine.posts.map(p => <PostCard key={p.id} post={p} mine who={me.handle} face={<AvatarFace name={me.handle} className="chat-face lg pf-face-s" />} />)}
      <MorePosts posts={mine.posts} load={async at => { const more = await loadPosts(uid, at); useSocial.setState(s => ({ posts: [...s.posts, ...more] })); return more.length }} />
    </> : <div className="empty">{t('Nothing published yet.')}</div>)
      : <>{!me && <h2 className="sect-t pf-rec-t">{t('Records')}</h2>}<RecordRows recs={stats.recs} /></>}
  </div>
}
