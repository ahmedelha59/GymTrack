// GymTrack: someone else's profile (/u/:id). What a private one hides, the server never sends
// (netlify/social-core.mjs): here it only says so.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, Navigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import PersonFace from '../components/PersonFace.jsx'
import { menuSheet, confirmSheet } from '../sheets.jsx'
import { useSocial, loadMe, loadPerson, loadPosts, follow, unfollow, block, socialError } from '../lib/social.js'
import { addGymbroById, gymbroError } from '../lib/gymbros-api.js'
import { openDm } from '../lib/chat.js'
import { proposeSheet } from '../components/ChatCards.jsx'
import { agedStats, bestLifts, featured, versus } from '../lib/social-stats.ts'
import { ProfileHead, LiftsBand, ActivityCard, RecordRows, PostCard, MorePosts, peopleSheet, reportSheet, liftName, liftLine, fail } from '../components/Social.jsx'
import { profileEditSheet } from '../components/ProfileEdit.jsx'
import { todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

export default function Person() {
  const { id } = useParams()
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const uid = useStore(s => s.user?.id)
  const known = useSocial(s => (s.uid === uid ? s.me : undefined))
  const [p, setP] = useState(null)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('posts')
  const [busy, setBusy] = useState(false)
  const load = () => loadPerson(id).then(x => { setP(x); setErr('') }).catch(e => setErr(socialError(e)))
  useEffect(() => { setP(null); load(); if (known === undefined) loadMe(uid).catch(() => {}) }, [id])   // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => (p?.stats ? agedStats(p.stats, todayISO()) : null), [p])
  const top = useMemo(() => (stats ? featured(stats.best, (p.lifts || []).length ? p.lifts : stats.best.slice(0, 3).map(l => l.id)) : []), [stats])   // eslint-disable-line react-hooks/exhaustive-deps
  const vs = useMemo(() => (stats ? versus(bestLifts(S), stats.best) : []), [stats, S.workouts])   // eslint-disable-line react-hooks/exhaustive-deps
  if (id === uid) return <Navigate to="/profile" replace />
  const back = <button className="iconbtn" data-back="/people" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/people'))} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
  if (!p) return <div className="narrow pf"><div className="hdr">{back}<div className="grow" /></div><div className="empty">{err || t('Loading…')}</div></div>

  const run = async fn => { setBusy(true); try { await fn() } catch (e) { fail(e) } finally { setBusy(false) } }
  const doFollow = () => {
    if (known === null) { profileEditSheet(doFollow); return }
    run(async () => { await follow(id); await load() })
  }
  const stop = () => run(async () => { await unfollow(id); await load() })
  const toast = m => useUI.getState().toast(m)
  const challenge = () => run(async () => { const c = await openDm(id); nav('/chat/' + c); proposeSheet(c, { battle: true }) })
  const befriend = async () => {
    try { const r = await addGymbroById(id); toast(r?.gymbro?.status === 'ok' ? t('{0} is your gymbro now.', p.handle) : t('Request sent to {0}.', p.handle)); load() } catch (e) { toast(gymbroError(e)) }
  }
  const menu = () => menuSheet({ title: p.handle, items: [
    !p.gymbro && p.mutual && { icon: 'people', label: t('Ask to be gymbros'), sub: t('To chat and train together live'), onClick: befriend },
    { icon: 'flag', label: t('Report'), onClick: () => reportSheet({ uid: id }) },
    { icon: 'xmark', danger: true, label: t('Block'), onClick: () => confirmSheet({
      title: t('Block {0}?', p.handle), message: t('Neither of you will see the other’s profile, posts or comments, and your private chat stops. They are not told.'), confirmText: t('Block'), danger: true,
      onConfirm: () => run(async () => { await block(id); nav('/profile') }) }) },
  ] })
  const face = cls => <PersonFace id={id} name={p.handle} av={p.av} className={cls} />
  const people = kind => p.full ? () => peopleSheet({ kind, uid: id, nav }) : undefined
  return <div className="narrow pf">
    <div className="hdr">{back}<div className="grow"><h1 className="pf-h1">{p.handle}</h1></div>
      <button className="iconbtn" onClick={menu} aria-label={t('More')}><Icon name="more" /></button></div>
    <ProfileHead face={face('chat-face pf-face')} bio={p.bio} streak={stats?.streak} level={stats?.level}
      counts={[{ label: t('Workouts'), n: p.n }, { label: t('Followers'), n: p.followers, onClick: people('followers') }, { label: t('Following'), n: p.following, onClick: people('following') }]} />
    <LiftsBand lifts={top} />
    <div className="pf-acts">
      {p.rel === 'ok' ? <Button className="grey" icon="check" disabled={busy} onClick={() => confirmSheet({ title: t('Stop following {0}?', p.handle), confirmText: t('Stop following'), onConfirm: stop })}>{t('Followed')}</Button>
        : p.rel === 'pending' ? <Button className="grey" disabled={busy} onClick={stop}>{t('Requested')}</Button>
        : <Button variant="primary" disabled={busy} onClick={doFollow}>{p.priv ? t('Ask to follow') : t('Follow')}</Button>}
      {p.gymbro && <Button className="grey" icon="bolt" disabled={busy} onClick={challenge}>{t('Challenge')}</Button>}
    </div>
    {!p.full ? <div className="card pf-make"><Icon name="lock" className="pf-lock" /><h2>{t('This profile is private')}</h2><p className="muted small">{t('Once {0} accepts you, their lifts, records and workouts show here.', p.handle)}</p></div> : <>
      {vs.length > 0 && <div className="card pf-vs">
        <div className="pf-card-h"><h2>{t('You and {0}', p.handle)}</h2></div>
        {vs.map(v => <div key={v.id} className="pf-vs-r">
          <span className="l">{liftName(v.them)}</span>
          <b className={v.win === 'me' ? 'w' : ''}>{liftLine(v.me)}</b><b className={v.win === 'them' ? 'w' : ''}>{liftLine(v.them)}</b>
          <div className="pf-vs-b" aria-hidden="true"><i className={v.win === 'me' ? 'w' : ''} style={{ width: v.share + '%' }} /><i className={v.win === 'them' ? 'w' : ''} style={{ width: 100 - v.share + '%' }} /></div>
        </div>)}
      </div>}
      {stats && <ActivityCard stats={stats} />}
      <div className="pf-tabs" role="tablist">
        {[['posts', t('Posts')], ['recs', t('Records')]].map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {tab === 'recs' ? <RecordRows recs={stats?.recs} /> : p.posts?.length ? <>
        {p.posts.map(x => <PostCard key={x.id} post={x} who={p.handle} face={face('chat-face lg')} />)}
        <MorePosts posts={p.posts} load={async at => { const more = await loadPosts(id, at); setP(o => ({ ...o, posts: [...o.posts, ...more] })); return more.length }} />
      </> : <div className="empty">{t('Nothing published yet.')}</div>}
    </>}
  </div>
}
