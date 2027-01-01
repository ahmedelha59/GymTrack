// GymTrack: someone else's profile (/u/:id). What a private one hides, the server never sends
// (netlify/social-core.mjs): here it only says so.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, Navigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import PersonFace from '../components/PersonFace.jsx'
import { menuSheet } from '../sheets.jsx'
import { battlesOf, tally } from '../lib/battles.ts'
import { useSocial, useTogether, loadTogether, isGymbro, loadMe, loadPerson, seenPerson, loadPosts, unfollow, hide, socialError } from '../lib/social.js'
import { GymbroTag, followPerson, stopAsk, writeTo } from '../components/Gymbro.jsx'
import { FounderTag, founder } from '../components/Handle.jsx'
import { trainWith } from '../components/DuoStart.jsx'
import { openDm } from '../lib/chat.js'
import { proposeSheet } from '../components/ChatCards.jsx'
import { agedStats, bestLifts, featured, versus } from '../lib/social-stats.ts'
import { ProfileHead, LiftsBand, ActivityCard, RecordRows, PostCard, MorePosts, peopleSheet, reportSheet, blockAsk, liftSheet, liftName, liftLine, fail } from '../components/Social.jsx'
import { todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

export default function Person() {
  const { id } = useParams()
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const uid = useStore(s => s.user?.id)
  const known = useSocial(s => (s.uid === uid ? s.me : undefined))
  const [p, setP] = useState(() => seenPerson(id))
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('posts')
  const [busy, setBusy] = useState(false)
  const load = () => loadPerson(id).then(x => { setP(x); setErr('') }).catch(e => setErr(socialError(e)))
  useEffect(() => { setP(seenPerson(id)); load(); if (known === undefined) loadMe(uid).catch(() => {}) }, [id])   // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => (p?.stats ? agedStats(p.stats, todayISO()) : null), [p])
  const top = useMemo(() => (stats ? featured(stats.best, (p.lifts || []).length ? p.lifts : stats.best.slice(0, 3).map(l => l.id)) : []), [stats])   // eslint-disable-line react-hooks/exhaustive-deps
  const vs = useMemo(() => (stats ? versus(bestLifts(S), stats.best) : []), [stats, S.workouts])   // eslint-disable-line react-hooks/exhaustive-deps
  // Our battles, for a gymbro: who leads, next to their counts.
  const near = !!p && isGymbro(p)
  const together = useTogether(s => (s.uid === uid ? s.list : null))
  useEffect(() => { if (near && !together) loadTogether(uid).catch(() => {}) }, [near, uid])   // eslint-disable-line react-hooks/exhaustive-deps
  const fights = useMemo(() => battlesOf(near ? together : null, id), [near, together, id])
  if (id === uid) return <Navigate to="/profile?part=show" replace />
  const back = <button className="iconbtn" data-back="/people" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/people'))} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
  if (!p) return <div className="narrow pf"><div className="hdr">{back}<div className="grow" /></div><div className="empty">{err || t('Loading…')}</div></div>

  const run = async fn => { setBusy(true); try { await fn() } catch (e) { fail(e) } finally { setBusy(false) } }
  const bro = isGymbro(p)
  const who = { id, handle: p.handle, av: p.av, rel: p.rel, back: p.back }
  const challenge = () => run(async () => { const c = await openDm(id); nav('/chat/' + c); proposeSheet(c, { battle: true }) })
  const menu = () => menuSheet({ title: p.handle, items: [
    bro && { icon: 'chartLine', label: t('Our history together'), sub: t('Sessions, battles and records'), onClick: () => nav('/duo/' + id) },
    p.rel === 'ok' && { icon: p.muted ? 'bell' : 'bellSlash', label: p.muted ? t('Show their posts in my feed') : t('Hide their posts from my feed'), onClick: () => hide(id, 'feed', !p.muted).then(load).catch(fail) },
    bro && { icon: 'person', label: t('Unfollow'), onClick: () => stopAsk(who, load) },
    { icon: 'flag', label: t('Report'), onClick: () => reportSheet({ uid: id }) },
    { icon: 'xmark', danger: true, label: t('Block'), onClick: () => blockAsk({ id, handle: p.handle }, () => nav('/home')) },
  ] })
  const face = cls => <PersonFace id={id} name={p.handle} av={p.av} className={cls} />
  const open = lift => liftSheet({ lift, who: p.handle, nav })
  const people = kind => p.full ? () => peopleSheet({ kind, uid: id, nav }) : undefined
  return <div className="narrow pf">
    <div className="hdr">{back}<div className="grow"><h1 className="pf-h1">{p.handle}</h1></div>
      <button className="iconbtn" onClick={menu} aria-label={t('More')}><Icon name="more" /></button></div>
    <ProfileHead face={face('chat-face pf-face')} bio={p.bio} streak={stats?.streak} level={stats?.level}
      tag={(founder(p) || bro || p.back) && <>{founder(p) && <FounderTag />}{bro ? <GymbroTag /> : p.back && <span className="pf-tag">{t('Follows you')}</span>}</>}
      counts={[{ label: t('Workouts'), n: p.n }, { label: t('Followers'), n: p.followers, onClick: people('followers') }, { label: t('Following'), n: p.following, onClick: people('following') },
        ...(fights.length ? [{ label: t('Your battles'), n: `${tally(fights).me} – ${tally(fights).them}`, onClick: () => nav('/duo/' + id) }] : [])]} />
    {/* The one thing to do next: follow, or, between gymbros, write, train together, challenge. */}
    <div className="pf-acts">
      {bro ? <>
        <Button variant="primary" icon="chat" disabled={busy} onClick={() => run(() => writeTo(id, nav))}>{t('Message')}</Button>
        <Button className="grey" icon="play" onClick={() => trainWith(who)}>{t('Train')}</Button>
        <Button className="grey pf-act-i" icon="bolt" disabled={busy} onClick={challenge} aria-label={t('Challenge')} />
      </> : p.rel === 'ok' ? <Button className="grey" icon="check" onClick={() => stopAsk(who, load)}>{t('You follow them')}</Button>
        : p.rel === 'pending' ? <Button className="grey" disabled={busy} onClick={() => run(async () => { await unfollow(id); await load() })}>{t('Requested')}</Button>
        : <Button variant="primary" disabled={busy} onClick={() => run(() => followPerson(who, nav, load))}>{p.back ? t('Follow back') : p.priv ? t('Ask to follow') : t('Follow')}</Button>}
    </div>
    {!bro && (p.back || p.rel === 'ok') && <p className="gb-hint"><Icon name="people" />{p.back ? t('Follow them too and you become gymbros: messages, sessions together and battles.') : t('As soon as they follow you back, you are gymbros.')}</p>}
    <LiftsBand lifts={top} onOpen={open} />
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
      {tab === 'recs' ? <RecordRows recs={stats?.recs} onOpen={open} /> : p.posts?.length ? <>
        {p.posts.map(x => <PostCard key={x.id} post={x} mine={x.uid === uid} by={x.by || { id, handle: p.handle, av: p.av }} onGone={() => nav('/home')} />)}
        <MorePosts posts={p.posts} load={async at => { const more = await loadPosts(id, at); setP(o => ({ ...o, posts: [...o.posts, ...more] })); return more.length }} />
      </> : <div className="empty">{t('Nothing published yet.')}</div>}
    </>}
  </div>
}
