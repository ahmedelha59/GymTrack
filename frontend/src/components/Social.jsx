// GymTrack: the parts a social profile is made of (docs/dev/SOCIAL_PROFILES.md), shared by mine
// (views/Profile.jsx) and someone else's (views/Person.jsx).
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { Button, Segmented, TextField } from './ui.jsx'
import Icon from './Icon.jsx'
import PersonFace from './PersonFace.jsx'
import { menuSheet, confirmSheet } from '../sheets.jsx'
import { POST_REACTIONS, useSocial, react, loadComments, comment, deleteComment, deletePost, report, socialError, loadPeople } from '../lib/social.js'
import { liftFigure, liftText, GRID_WEEKS } from '../lib/social-stats.ts'
import { LEVEL_NAME } from '../lib/strength-level.js'
import { exName } from '../lib/wrapped-cards.js'
import { fmtChatTimestamp, fmtDate } from '../lib/format.ts'
import { t, tn } from '../lib/i18n.js'

export const fail = e => useUI.getState().toast(socialError(e))
export const liftName = l => l.n || exName(l.id, l.id)
const reps = v => t('{0} reps', String(v))
export const liftLine = l => liftText(l, reps)
const n = v => Number(v || 0).toLocaleString()

/** Picture, counts, bio, and the two badges. */
export function ProfileHead({ face, name, counts, bio, streak, level }) {
  return <>
    <div className="pf-who">
      {face}
      <div className="pf-counts">{counts.map(c => {
        const body = <><b>{n(c.n)}</b><span>{c.label}</span></>
        return c.onClick ? <button key={c.label} type="button" onClick={c.onClick}>{body}</button> : <div key={c.label}>{body}</div>
      })}</div>
    </div>
    {name && <div className="pf-name">{name}</div>}
    {bio && <p className="pf-bio">{bio}</p>}
    {(streak > 0 || level) && <div className="pf-tags">
      {streak > 0 && <span className="pf-tag"><Icon name="flame" className="fl" />{tn('{0} week', '{0} weeks', streak)}</span>}
      {level && <span className="pf-tag"><Icon name="medal" className="md" />{t(LEVEL_NAME[level])}</span>}
    </div>}
  </>
}

/** The three lifts, big. */
export function LiftsBand({ lifts }) {
  if (!lifts?.length) return null
  return <div className="pf-lifts" style={{ '--n': lifts.length }}>{lifts.map(l => {
    const f = liftFigure(l)
    return <div key={l.id}><b>{f.big}<small>{f.unit === 'reps' ? t('reps') : f.unit}</small></b><span>{liftName(l)}</span></div>
  })}</div>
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

export function RecordRows({ recs }) {
  if (!recs?.length) return <div className="empty">{t('No records yet.')}</div>
  return <div className="list">{recs.map(l => <div key={l.id} className="item pf-rec">
    <Icon name="trophy" className="gold" />
    <div className="grow"><div className="tt">{liftName(l)}</div>{l.d && <div className="muted small">{fmtDate(l.d, true)}</div>}</div>
    <b>{liftLine(l)}</b>
  </div>)}</div>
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

function Comments({ post, onCount }) {
  const nav = useNavigate()
  const [list, setList] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => loadComments(post.id).then(l => { setList(l); onCount(l.length) })
  useEffect(() => { load().catch(e => { setList([]); fail(e) }) }, [post.id])   // eslint-disable-line react-hooks/exhaustive-deps
  const send = async ev => {
    ev.preventDefault()
    const v = text.trim()
    if (!v || busy) return
    setBusy(true)
    try { await comment(post.id, v); setText(''); await load() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const me = useSocial(s => s.uid)
  const menu = c => menuSheet({ title: c.by.handle, items: [
    c.del && { icon: 'trash', danger: true, label: t('Delete the comment'), onClick: () => deleteComment(c.id).then(load).catch(fail) },
    c.by.id !== me && { icon: 'flag', label: t('Report'), onClick: () => reportSheet({ uid: c.by.id, comment: c.id }) },
  ] })
  return <div className="pf-com">
    {list == null ? <div className="muted small">{t('Loading…')}</div> : list.map(c => <div key={c.id} className="pf-com-r">
      <PersonFace id={c.by.id} name={c.by.handle} av={c.by.av} className="chat-face sm" />
      <div className="grow"><button type="button" className="pf-com-n" onClick={() => c.by.id !== me && nav('/u/' + c.by.id)}>{c.by.handle}</button> <bdi>{c.body}</bdi></div>
      <button type="button" className="pf-com-m" aria-label={t('More')} onClick={() => menu(c)}><Icon name="more" /></button>
    </div>)}
    <form className="pf-com-f" onSubmit={send}>
      <TextField value={text} maxLength={500} onChange={e => setText(e.target.value)} placeholder={t('Write a comment…')} aria-label={t('Comment')} />
      <button type="submit" className="iconbtn" disabled={busy || !text.trim()} aria-label={t('Send')}><Icon name="arrowUp" /></button>
    </form>
  </div>
}

/** One published workout. */
export function PostCard({ post, who, face, mine, onGone }) {
  const d = post.data || {}
  const [re, setRe] = useState(post.re || {})
  const [my, setMy] = useState(post.my || [])
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [com, setCom] = useState(post.com || 0)
  const tap = async e => {
    const on = !my.includes(e)
    const apply = v => { setMy(m => (v ? [...m, e] : m.filter(x => x !== e))); setRe(r => ({ ...r, [e]: Math.max(0, (r[e] || 0) + (v ? 1 : -1)) })) }
    apply(on)
    try { await react(post.id, e, on) } catch (x) { apply(!on); fail(x) }
  }
  const menu = () => menuSheet({ title: d.title || t('Workout'), items: mine
    ? [{ icon: 'trash', danger: true, label: t('Remove from my profile'), onClick: () => confirmSheet({
        title: t('Remove this post?'), message: t('Its reactions and comments go with it. The workout stays in your history.'), confirmText: t('Remove'), danger: true,
        onConfirm: () => deletePost(post.id).then(() => onGone?.(post.id)).catch(fail) }) }]
    : [{ icon: 'flag', label: t('Report'), onClick: () => reportSheet({ uid: post.uid, post: post.id }) }] })
  return <article className="pf-post">
    <div className="pf-by">
      {face}
      <div className="grow"><b>{who}</b><div className="muted small">{fmtChatTimestamp(post.at)}{d.title ? ' · ' + d.title : ''}{post.audience === 'gymbros' ? ' · ' + t('Gymbros only') : ''}</div></div>
      <button type="button" className="iconbtn plain" aria-label={t('More')} onClick={menu}><Icon name="more" /></button>
    </div>
    {post.body && <p dir="auto">{post.body}</p>}
    {(d.prs || []).map(l => <div key={l.id} className="pf-pr">
      <Icon name="trophy" className="gold" />
      <div className="grow"><span>{liftName(l)}</span><b>{liftLine(l)}</b></div>
      {(l.up || l.upr) && <em>+{l.up ? `${n(l.up)} ${l.u}` : reps(l.upr)}</em>}
    </div>)}
    <div className="pf-nums">
      {d.dur > 0 && <span>{t('Duration')} <b>{hours(d.dur)}</b></span>}
      {d.vol > 0 && <span>{t('Volume')} <b>{n(d.vol)} {d.unit}</b></span>}
      <span>{t('Sets')} <b>{n(d.sets)}</b></span>
    </div>
    {!!d.ex?.length && <>
      <button type="button" className="pf-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{t('Exercises')} ({d.ex.length})<Icon name={all ? 'chevronUp' : 'chevronDown'} /></button>
      {all && <ul className="pf-ex">{d.ex.map((l, i) => <li key={l.id + i}><span>{liftName(l)}</span><b>{l.sets} × </b><span>{liftLine(l)}</span></li>)}</ul>}
    </>}
    <div className="pf-re">
      {POST_REACTIONS.map(e => <button key={e} type="button" aria-pressed={my.includes(e)} aria-label={t('React {0}', e)} onClick={() => tap(e)}>{e}{re[e] > 0 && <span>{re[e]}</span>}</button>)}
      <button type="button" aria-expanded={open} aria-label={t('Comments')} onClick={() => setOpen(v => !v)}><Icon name="chat" />{com > 0 && <span>{com}</span>}</button>
    </div>
    {open && <Comments post={post} onCount={setCom} />}
  </article>
}

/** A person in a list: the face and handle open the profile; `children` is what can be done. */
export function PersonRow({ p, sub, onOpen, children }) {
  return <div className="item pf-person">
    <button type="button" className="pf-person-m" onClick={onOpen}>
      <PersonFace id={p.id} name={p.handle} av={p.av} className="chat-face lg" />
      <span className="grow"><b>{p.handle}</b>{(sub || p.bio) && <span className="muted small">{sub || p.bio}</span>}</span>
    </button>
    {children}
  </div>
}

/** Followers, or whom someone follows. */
export function peopleSheet({ kind, uid, nav }) {
  useUI.getState().openSheet(close => <People kind={kind} uid={uid} go={id => { close(); nav(id === useSocial.getState().uid ? '/profile' : '/u/' + id) }} />)
}
function People({ kind, uid, go }) {
  const [list, setList] = useState(null)
  useEffect(() => { loadPeople(kind, uid).then(setList).catch(e => { setList([]); fail(e) }) }, [kind, uid])
  return <>
    <h3>{kind === 'following' ? t('Following') : t('Followers')}</h3>
    {list == null ? <div className="empty">{t('Loading…')}</div>
      : !list.length ? <div className="empty">{t('Nobody yet.')}</div>
      : <div className="list">{list.map(p => <PersonRow key={p.id} p={p} onOpen={() => go(p.id)} />)}</div>}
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
