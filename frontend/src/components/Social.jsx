// GymTrack: the parts a social profile is made of (docs/dev/SOCIAL_PROFILES.md), shared by mine
// (views/Profile.jsx) and someone else's (views/Person.jsx).
import { useMemo, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, Segmented, TextField } from './ui.jsx'
import Icon from './Icon.jsx'
import PersonFace from './PersonFace.jsx'
import LineChart from './LineChart.jsx'
import { AvatarFace } from './Avatar.jsx'
import { menuSheet, confirmSheet, workoutDetailSheet } from '../sheets.jsx'
import { POST_REACTIONS, useSocial, react, comment, deleteComment, deletePost, patchPost, tagPost, report, block, hide, isGymbro, socialError, loadPeople } from '../lib/social.js'
import { FollowButton, GymbroTag, writeTo } from './Gymbro.jsx'
import { ScoreCard, DuelRows, duelCount } from './Battle.jsx'
import { liftHistory, workoutOfLift, routineFromPost } from '../lib/feed.ts'
import { bestSet } from '../lib/chat-perf.js'
import { liftFigure, liftText, GRID_WEEKS } from '../lib/social-stats.ts'
import { LEVEL_NAME } from '../lib/strength-level.js'
import { exName } from '../lib/wrapped-cards.js'
import { fmtAgo, fmtDate } from '../lib/format.ts'
import { FounderTag, founder } from './Handle.jsx'
import { t, tn, dateLocale } from '../lib/i18n.js'

export const fail = e => useUI.getState().toast(socialError(e))
export const liftName = l => l.n || exName(l.id, l.id)
const reps = v => t('{0} reps', String(v))
export const liftLine = l => liftText(l, reps)
const n = v => Number(v || 0).toLocaleString()

/** Picture, counts, bio, and the two badges. */
export function ProfileHead({ face, name, counts, bio, streak, level, tag }) {
  return <>
    <div className="pf-who">
      {face}
      <div className="pf-counts">{counts.map(c => {
        const body = <><b>{c.n === undefined ? '–' : typeof c.n === 'string' ? c.n : n(c.n)}</b><span>{c.label}</span></>
        return c.onClick ? <button key={c.label} type="button" onClick={c.onClick}>{body}</button> : <div key={c.label}>{body}</div>
      })}</div>
    </div>
    {name && <div className="pf-name">{name}</div>}
    {bio && <p className="pf-bio">{bio}</p>}
    {(streak > 0 || level || tag) && <div className="pf-tags">
      {tag}
      {streak > 0 && <span className="pf-tag"><Icon name="flame" className="fl" />{tn('{0} week', '{0} weeks', streak)}</span>}
      {level && <span className="pf-tag"><Icon name="medal" className="md" />{t(LEVEL_NAME[level])}</span>}
    </div>}
  </>
}

/** The three lifts, big. A tap opens where each comes from. */
export function LiftsBand({ lifts, onOpen }) {
  if (!lifts?.length) return null
  return <div className="pf-lifts" style={{ '--n': lifts.length }}>{lifts.map(l => {
    const f = liftFigure(l)
    return <button key={l.id} type="button" onClick={() => onOpen(l)}><b>{f.big}<small>{f.unit === 'reps' ? t('reps') : f.unit}</small></b><span>{liftName(l)}</span></button>
  })}</div>
}

const gain = l => (l.up ? `+${n(l.up)} ${l.u}` : l.upr ? '+' + reps(l.upr) : '')

/** One lift: how it grew, for mine; next to mine, for someone else's. */
export const liftSheet = o => useUI.getState().openSheet(close => <Lift {...o} close={close} />)
function Lift({ lift: l, who, post, nav, close }) {
  const S = useStore(s => s.S)
  const points = useMemo(() => liftHistory(S, l.id), [S.workouts, l.id])   // eslint-disable-line react-hooks/exhaustive-deps
  const w = who ? null : workoutOfLift(S, l)
  const mine = useMemo(() => {
    let best = null
    if (who) for (const x of S.workouts || []) {
      const b = bestSet((x.entries || []).find(e => e.id === l.id))
      if (b && (!best || b.w > best.w || (b.w === best.w && (b.r || 0) > (best.r || 0)))) best = b
    }
    return best && liftLine({ ...l, w: best.w, r: best.r || undefined, sec: best.r ? undefined : best.sec || undefined, u: S.unit === 'lb' ? 'lb' : 'kg' })
  }, [who, S.workouts, l])   // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <h3>{liftName(l)}</h3>
    <div className="pf-big">{liftLine(l)}</div>
    <div className="muted small">{[who, l.d && fmtDate(l.d, true), gain(l)].filter(Boolean).join(' · ')}</div>
    {who && <div className="pf-mine"><span>{t('Your best')}</span><b>{mine || t('Not done yet')}</b></div>}
    {points.length > 1 && <>
      {who && <div className="lbl2 pf-mine-t">{t('Your progress')}</div>}
      <LineChart points={points} h={140} unit={l.w > 0 ? l.u : l.r ? t('reps') : 's'} ariaLabel={t('Your progress')} />
    </>}
    {(w || post) && <div className="pf-acts"><Button variant="primary" onClick={() => { close(); if (w) workoutDetailSheet(w); else nav('/p/' + post) }}>{t('See the workout')}</Button></div>}
  </>
}

const hours = min => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''}` : `${min} min`)

/** Eight weeks as bars, or the days trained as a grid. */
export function ActivityCard({ stats }) {
  const [k, setK] = useState('dur')
  const s = stats
  const a = s.act[k] || []
  const max = Math.max(1, ...a)
  const last = a[a.length - 1] || 0
  const now = k === 'dur' ? hours(last) : k === 'vol' ? `${n(last)} ${s.unit}` : reps(last)
  const trained = [...s.days].filter(x => x !== '0').length
  return <div className="card">
    <div className="pf-card-h"><h2>{t('Activity')}</h2><span>{k === 'days' ? t('Days trained: {0}', String(trained)) : now}</span></div>
    <Segmented value={k} onChange={setK} options={[{ value: 'dur', label: t('Duration') }, { value: 'vol', label: t('Volume') }, { value: 'reps', label: t('Reps') }, { value: 'days', label: t('Days') }]} />
    {k === 'days'
      ? <div className="pf-grid" role="img" aria-label={t('Days trained: {0}', String(trained))} style={{ '--weeks': GRID_WEEKS }}>{[...s.days].map((x, i) => <i key={i} className={'d' + x} />)}</div>
      : <div className="pf-bars" role="img" aria-label={a.map(v => (k === 'dur' ? hours(v) : n(v))).join(', ')}>{a.map((v, i) => <div key={i} className={v ? '' : 'none'} style={{ height: Math.max(3, (100 * v) / max) + '%' }} />)}</div>}
    <div className="pf-ax" aria-hidden="true"><span>{t('This week')}</span></div>
  </div>
}

export function RecordRows({ recs, onOpen }) {
  if (!recs?.length) return <div className="empty">{t('No records yet.')}</div>
  return <div className="list">{recs.map(l => <button key={l.id} type="button" className="item pf-rec" onClick={() => onOpen(l)}>
    <Icon name="trophy" className="gold" />
    <span className="grow"><span className="tt">{liftName(l)}</span>{l.d && <span className="muted small">{fmtDate(l.d, true)}</span>}</span>
    <b>{liftLine(l)}</b><Icon name="chevronRight" className="chev" />
  </button>)}</div>
}

const REASONS = [['spam', () => t('Spam')], ['abuse', () => t('Insults or harassment')], ['fake', () => t('Fake profile or fake lifts')], ['other', () => t('Something else')]]
/** What is wrong with a profile, a post or a comment; the answer goes to support. */
export function reportSheet(what) {
  menuSheet({
    title: t('Report'), subtitle: t('The GymTrack team reads it. The person is not told.'),
    items: REASONS.map(([reason, label]) => ({ icon: 'flag', label: label(), onClick: async () => {
      try { await report({ ...what, reason }); useUI.getState().toast(t('Thanks, we will look at it.')) } catch (e) { fail(e) }
    } })),
  })
}

/** The comments of a post, and the field that stays under the thumb. `reload` reads them again. */
export function Comments({ post, list, reload }) {
  const nav = useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async ev => {
    ev.preventDefault()
    const v = text.trim()
    if (!v || busy) return
    setBusy(true)
    try { await comment(post.id, v); setText(''); await reload() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const me = useStore(s => s.user?.id)
  const known = useSocial(s => s.me)
  const menu = c => menuSheet({ title: c.by.handle, items: [
    c.del && { icon: 'trash', danger: true, label: t('Delete the comment'), onClick: () => deleteComment(c.id).then(reload).catch(fail) },
    c.by.id !== me && { icon: 'flag', label: t('Report'), onClick: () => reportSheet({ uid: c.by.id, comment: c.id }) },
  ] })
  return <>
    <div className="pf-com">
      {!list.length ? <p className="muted small">{t('No comments yet. Say something.')}</p> : list.map(c => <div key={c.id} className="pf-com-r">
        <PersonFace id={c.by.id} name={c.by.handle} av={c.by.av} className="chat-face sm" />
        <div className="grow"><button type="button" className="pf-com-n" onClick={() => nav(c.by.id === me ? '/profile?part=show' : '/u/' + c.by.id)}>{c.by.handle}</button> <bdi>{c.body}</bdi><div className="muted small">{fmtAgo(c.at)}</div></div>
        <button type="button" className="pf-com-m" aria-label={t('More')} onClick={() => menu(c)}><Icon name="more" /></button>
      </div>)}
    </div>
    <div className="pf-com-bar">{known === null
      ? <Button variant="primary" onClick={() => profileEditSheet()}>{t('Create your profile to comment')}</Button>
      : <form className="pf-com-f" onSubmit={send}>
        <TextField id="pf-com-t" value={text} maxLength={500} onChange={e => setText(e.target.value)} placeholder={t('Write a comment…')} aria-label={t('Comment')} />
        <button type="submit" className="iconbtn" disabled={busy || !text.trim()} aria-label={t('Send')}><Icon name="arrowUp" /></button>
      </form>}</div>
  </>
}

/** Copies someone's workout into my routines, with my own weights. */
function CopyWorkout({ post, handle }) {
  const nav = useNavigate()
  const [id, setId] = useState('')
  const copy = () => {
    const { S, update } = useStore.getState()
    const { routine, missing } = routineFromPost(S, post.data, (post.data.title || t('Workout')) + ' · ' + handle)
    if (!routine) { useUI.getState().toast(t('None of these exercises are in your library.')); return }
    update(s => { s.routines.push(routine) })
    setId(routine.id)
    useUI.getState().toast(missing ? t('Added to your routines. Left out, not in your library: {0}', missing) : t('Added to your routines, with your own weights.'))
  }
  return id ? <Button className="grey pf-copy" icon="check" onClick={() => nav('/plan/r/' + id)}>{t('Open the routine')}</Button>
    : <Button className="grey pf-copy" icon="plus" onClick={copy}>{t('Add to my routines')}</Button>
}

/** One published workout. `page`: on its own screen, everything open. `inFeed`: its author can be
 *  put aside. `by`: { id, handle, av }. */
export function PostCard({ post, by, mine, page, inFeed, onGone, onComment }) {
  const nav = useNavigate()
  const d = post.data || {}
  const re = post.re || {}, my = post.my || []
  const [local, setLocal] = useState(null)
  const cur = local || { re, my }
  useEffect(() => setLocal(null), [post])
  const tap = async e => {
    const on = !cur.my.includes(e), was = cur
    const next = { re: { ...cur.re, [e]: Math.max(0, (cur.re[e] || 0) + (on ? 1 : -1)) }, my: on ? [...cur.my, e] : cur.my.filter(x => x !== e) }
    setLocal(next); patchPost(post.id, next)
    try { await react(post.id, e, on) } catch (x) { setLocal(was); patchPost(post.id, was); fail(x) }
  }
  const gone = () => onGone?.(post.id)
  // Done together (docs/dev/BATTLES.md): `mate` once they said yes; `ask` is who still has to.
  const uid = useStore(s => s.user?.id)
  const mate = post.with, duo = mate && post.duo, inIt = mate?.id === uid
  const openOn = p => nav(p.id === uid ? '/profile?part=show' : '/u/' + p.id)
  const untag = { icon: 'person', label: inIt ? t('Take my name off') : t('Take {0} off this post', (mate || post.ask)?.handle), sub: t('The names and both scores go. The post stays.'), onClick: () => tagPost(post.id, false).then(() => { if (page) gone() }).catch(fail) }
  const menu = () => menuSheet({ title: mine ? d.title || t('Workout') : by.handle, items: mine
    ? [(mate || post.ask) && untag, { icon: 'trash', danger: true, label: t('Remove from my profile'), onClick: () => confirmSheet({
        title: t('Remove this post?'), message: t('Its reactions and comments go with it. The workout stays in your history.'), confirmText: t('Remove'), danger: true,
        onConfirm: () => deletePost(post.id).then(gone).catch(fail) }) }]
    : [
      inIt && untag,
      inFeed && { icon: 'bellSlash', label: t('Hide their posts from my feed'), sub: t('You still follow them. They are not told.'), onClick: () => hide(by.id, 'feed').then(() =>
        useUI.getState().toast(t('{0} is out of your feed.', by.handle), { action: t('Undo'), onAction: () => hide(by.id, 'feed', false).then(() => onGone?.('', true)).catch(fail) })).catch(fail) },
      { icon: 'flag', label: t('Report'), onClick: () => reportSheet({ uid: post.uid, post: post.id }) },
      { icon: 'xmark', danger: true, label: t('Block'), onClick: () => blockAsk(by, gone) },
    ] })
  const prs = d.prs || [], ex = d.ex || []
  const shown = page ? ex : ex.slice(0, 3)
  return <article className="pf-post">
    <div className="pf-by">
      {mate ? <div className="pf-by-m bt-by">
        <span className="bt-faces">{[by, mate].map(p => (p.id === uid ? <AvatarFace key={p.id} name={p.handle} className="chat-face lg pf-face-s" /> : <PersonFace key={p.id} id={p.id} name={p.handle} av={p.av} className="chat-face lg" />))}</span>
        <span className="grow"><span className="bt-names">{t('{0} with {1}', '\u0001', '\u0002').split(/([\u0001\u0002])/).map((x, i) => (x === '\u0001' ? <button key={i} type="button" onClick={() => openOn({ id: post.uid })}>{by.handle}</button> : x === '\u0002' ? <button key={i} type="button" onClick={() => openOn(mate)}>{mate.handle}</button> : x))}</span>
          <span className="muted small">{fmtAgo(post.at)}{d.title ? ' · ' + d.title : ''}{post.audience === 'gymbros' ? ' · ' + t('Gymbros only') : ''}</span></span>
      </div> : <button type="button" className="pf-by-m" onClick={() => nav(mine ? '/profile?part=show' : '/u/' + by.id)}>
        {mine ? <AvatarFace name={by.handle} className="chat-face lg pf-face-s" /> : <PersonFace id={by.id} name={by.handle} av={by.av} className="chat-face lg" />}
        <span className="grow"><span className="pf-nm"><b>{by.handle}</b>{founder(by) && <FounderTag />}</span><span className="muted small">{fmtAgo(post.at)}{d.title ? ' · ' + d.title : ''}{post.audience === 'gymbros' ? ' · ' + t('Gymbros only') : ''}</span></span>
      </button>}
      <button type="button" className="iconbtn plain" aria-label={t('More')} onClick={menu}><Icon name="more" /></button>
    </div>
    {post.body && <p dir="auto">{post.body}</p>}
    {mine && post.ask && <p className="bt-note">{t('Waiting for {0}: their name and the scores show once they accept. Only you see this.', post.ask.handle)}</p>}
    {duo && <>
      <ScoreCard a={{ ...by, id: post.uid }} b={mate} ra={duo.a} rb={duo.b} battle={duo.battle} h={duo.h} onName={openOn} />
      <DuelRows ra={duo.a} rb={duo.b} names={duo.names} max={page ? 99 : 3} />
      {!page && duelCount(duo.a, duo.b) > 3 && <button type="button" className="pf-more" onClick={() => nav('/p/' + post.id)}>{t('See the {0} exercises', String(duelCount(duo.a, duo.b)))}</button>}
    </>}
    {prs.length > 0 && <div className={'pf-prs' + (prs.length > 1 ? ' many' : '')}>{prs.map(l => <button key={l.id} type="button" onClick={() => liftSheet({ lift: mine ? { ...l, d: d.d } : l, who: mine ? '' : by.handle, post: mine || page ? '' : post.id, nav })}>
      <span>{liftName(l)}</span><b>{liftLine(l)}</b>{gain(l) && <em>{gain(l)}</em>}
    </button>)}</div>}
    {ex.length > 0 && <>
      {!duo && <ul className="pf-ex">{shown.map((l, i) => <li key={l.id + i}><span>{liftName(l)}</span><b>{l.sets} × </b><span>{liftLine(l)}</span></li>)}</ul>}
      {!duo && ex.length > shown.length && <button type="button" className="pf-more" onClick={() => nav('/p/' + post.id)}>{tn('and {0} other exercise', 'and {0} other exercises', ex.length - shown.length)}</button>}
      {!mine && <CopyWorkout post={post} handle={by.handle} />}
    </>}
    {!duo && <div className="pf-nums">
      {d.dur > 0 && <span>{t('Duration')} <b>{hours(d.dur)}</b></span>}
      {d.vol > 0 && <span>{t('Volume')} <b>{n(d.vol)} {d.unit}</b></span>}
      <span>{t('Sets')} <b>{n(d.sets)}</b></span>
    </div>}
    <div className="pf-re">
      {POST_REACTIONS.map(e => <button key={e} type="button" aria-pressed={cur.my.includes(e)} aria-label={t('React {0}', e)} onClick={() => tap(e)}>{e}{cur.re[e] > 0 && <span>{cur.re[e]}</span>}</button>)}
      <button type="button" aria-label={t('Comments')} onClick={() => (page ? onComment?.() : nav('/p/' + post.id))}><Icon name="chat" />{post.com > 0 && <span>{post.com}</span>}</button>
    </div>
  </article>
}

export const blockAsk = (p, done) => confirmSheet({
  title: t('Block {0}?', p.handle), message: t('Neither of you will see the other’s profile, posts or comments, and your private chat stops. They are not told.'), confirmText: t('Block'), danger: true,
  onConfirm: () => block(p.id).then(done).catch(fail) })

/** Why someone is proposed (netlify/social-core.mjs suggest). */
export function whyText(w) {
  if (!w) return ''
  if (w.k === 'follows') return t('Follows you')
  if (w.k !== 'via' || !w.by?.length) return t('Public profile')
  if (w.n > w.by.length) return t('Followed by {0}', tn('{1} and {0} other', '{1} and {0} others', w.n - w.by.length, w.by.join(', ')))
  return t('Followed by {0}', new Intl.ListFormat(dateLocale(), { type: 'conjunction' }).format(w.by))
}

/** People I may know, to swipe through. */
export function PeopleCards({ people, title, onFollow }) {
  const nav = useNavigate()
  if (!people?.length) return null
  return <section className="fd-ppl" aria-label={title}>
    <div className="fd-ppl-h"><h2>{title}</h2><button type="button" className="pf-more" onClick={() => nav('/people')}>{t('Show all')}</button></div>
    <div className="fd-cards">{people.map(p => <div key={p.id} className="fd-pc">
      <button type="button" className="fd-x" aria-label={t('Do not suggest {0} again', p.handle)} onClick={() => hide(p.id, 'suggest').catch(fail)}><Icon name="xmark" /></button>
      <button type="button" className="fd-pc-m" onClick={() => nav('/u/' + p.id)}>
        <PersonFace id={p.id} name={p.handle} av={p.av} className="chat-face fd-face" /><b>{p.handle}</b><span>{whyText(p.why)}</span>
      </button>
      <FollowButton p={p} nav={nav} onDone={onFollow} />
    </div>)}</div>
  </section>
}

/** A person in a list: the face and handle open the profile; `children` is what can be done. */
export function PersonRow({ p, sub, onOpen, children }) {
  return <div className="item pf-person">
    <button type="button" className="pf-person-m" onClick={onOpen}>
      <PersonFace id={p.id} name={p.handle} av={p.av} className={'chat-face lg' + (founder(p) ? ' hd-gold' : '')} />
      <span className="grow"><span className="pf-nm"><b>{p.handle}</b>{founder(p) ? <FounderTag /> : isGymbro(p) && <GymbroTag />}</span>{(sub || p.bio) && <span className="muted small">{sub || p.bio}</span>}</span>
    </button>
    {children}
  </div>
}

/** Followers, or whom someone follows. */
export function peopleSheet({ kind, uid, nav }) {
  useUI.getState().openSheet(close => <People kind={kind} uid={uid} nav={x => { close(); nav(x) }} />)
}
function People({ kind, uid, nav }) {
  const me = useStore(s => s.user?.id)
  const [list, setList] = useState(null)
  useEffect(() => { loadPeople(kind, uid).then(setList).catch(e => { setList([]); fail(e) }) }, [kind, uid])
  return <>
    <h3>{kind === 'following' ? t('Following') : t('Followers')}</h3>
    {list == null ? <div className="empty">{t('Loading…')}</div>
      : !list.length ? <div className="empty">{t('Nobody yet.')}</div>
      : <div className="list">{list.map(p => <PersonRow key={p.id} p={p}
        sub={isGymbro(p) ? '' : p.back ? t('Follows you') : uid === me && kind === 'following' ? t('Does not follow you yet') : ''}
        onOpen={() => (p.bare ? writeTo(p.id, nav) : nav(p.id === me ? '/profile?part=show' : '/u/' + p.id))}>
        {p.id !== me && <FollowButton p={p} nav={nav} />}
      </PersonRow>)}</div>}
  </>
}

/** Older posts, a page at a time (the server sends 20). */
export function MorePosts({ posts, load }) {
  const [end, setEnd] = useState(false)
  const [busy, setBusy] = useState(false)
  if (end || posts.length < 20) return null
  return <Button variant="ghost" disabled={busy} onClick={async () => {
    setBusy(true)
    try { if ((await load(posts[posts.length - 1].at)) < 20) setEnd(true) } catch (e) { fail(e) } finally { setBusy(false) }
  }}>{t('Older posts')}</Button>
}
