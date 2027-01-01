// GymTrack: the bell (/activity): who follows me or asks to, who reacted or wrote, and who went
// past one of my lifts. What came since the last visit carries a dot (netlify/social-core.mjs).
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import Icon from '../components/Icon.jsx'
import PersonFace from '../components/PersonFace.jsx'
import { proposeSheet } from '../components/ChatCards.jsx'
import { liftLine, liftName, fail } from '../components/Social.jsx'
import { FollowButton, acceptPerson } from '../components/Gymbro.jsx'
import { useSocial, loadActivity, markSeen, refuse, tagPost, socialError } from '../lib/social.js'
import { openDm } from '../lib/chat.js'
import { activitySection } from '../lib/feed.ts'
import { fmtAgo } from '../lib/format.ts'
import { t, tn } from '../lib/i18n.js'

const what = e => (e.post?.lift ? liftName(e.post.lift) : e.post?.title || t('Workout'))

export default function Activity() {
  const nav = useNavigate()
  const uid = useStore(s => s.user?.id)
  const [items, setItems] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    loadActivity().then(l => { setItems(l); if (l.some(e => e.nw)) markSeen().catch(() => {}) }).catch(e => setErr(socialError(e)))
  }, [uid])
  const answer = async (e, yes) => {
    const p = e.by[0]
    try {
      const r = yes ? await acceptPerson(p, nav) : await refuse(p.id)
      setItems(l => (yes ? l.map(x => (x === e ? { ...x, k: 'follow', at: Date.now(), by: [{ ...p, back: true }], ...(r?.gymbro ? { gymbro: true } : {}) } : x)) : l.filter(x => x !== e)))
      useSocial.setState(s => ({ requests: Math.max(0, s.requests - 1), ...(yes ? { followers: (s.followers || 0) + 1 } : {}) }))
    } catch (x) { fail(x) }
  }
  // My name in their post: yes shows both scores, no leaves the post without me.
  const answerTag = async (e, yes) => {
    try {
      await tagPost(e.post.id, yes)
      setItems(l => l.filter(x => x !== e))
      if (yes) nav('/p/' + e.post.id)
      else useUI.getState().toast(t('Your name is not in the post.'))
    } catch (x) { if (x?.code === 'unfinished') useUI.getState().toast(t('Finish your session first: your score is part of it.')); else fail(x) }
  }
  const challenge = async id => { try { const c = await openDm(id); nav('/chat/' + c); proposeSheet(c, { battle: true }) } catch (x) { fail(x) } }
  const row = (e, i) => {
    const p = e.by[0], more = e.n - 1
    const name = more > 0 ? tn('{1} and {0} other', '{1} and {0} others', more, p.handle) : p.handle
    const text = e.k === 'request' ? t('Wants to follow you')
      : e.k === 'tag' ? (e.post.title ? t('Tagged you in your workout: {0}. Accept to show your name and weights.', e.post.title) : t('Tagged you in your workout. Accept to show your name and weights.'))
      : e.k === 'follow' ? e.gymbro ? t('You are gymbros') : t('Follows you')
      : e.k === 'comment' ? '« ' + e.text + ' »'
      : e.k === 'passed' ? t('Went past your {0}: {1}', liftName(e.lift), liftLine(e.lift))
      : t('Reacted {0} to {1}', e.emoji, what(e))
    const open = e.post ? () => nav('/p/' + e.post.id) : () => nav('/u/' + p.id)
    return <div key={e.k + e.at + i} className={'item fd-act' + (e.nw ? ' nw' : '') + (e.k === 'tag' ? ' ask' : '')}>
      <button type="button" className="fd-act-m" onClick={open}>
        <PersonFace id={p.id} name={p.handle} av={p.av} className="chat-face lg" />
        <span className="grow"><b>{name}</b><span className="muted small"><bdi>{text}</bdi></span><span className="muted small">{fmtAgo(e.at)}</span></span>
        {e.nw && <span className="fd-dot" aria-label={t('New')} />}
      </button>
      {e.k === 'request' ? <span className="fd-act-b"><button type="button" className="pf-follow on" onClick={() => answer(e, false)}>{t('Decline')}</button><button type="button" className="pf-follow" onClick={() => answer(e, true)}>{t('Accept')}</button></span>
        : e.k === 'tag' ? <span className="fd-act-b"><button type="button" className="pf-follow on" onClick={() => answerTag(e, false)}>{t('Decline')}</button><button type="button" className="pf-follow" onClick={() => answerTag(e, true)}>{t('Accept')}</button></span>
        : e.k === 'follow' ? p.rel !== 'ok' && <FollowButton p={p} nav={nav} />
        : e.k === 'passed' ? e.gymbro && <button type="button" className="pf-follow on" onClick={() => challenge(p.id)}>{t('Challenge')}</button>
        : e.post?.lift && <button type="button" className="fd-chip" onClick={open}>{liftLine(e.post.lift).split(' × ')[0]}</button>}
    </div>
  }
  const SECT = [['asks', t('Requests')], ['today', t('Today')], ['week', t('This week')], ['before', t('Earlier')]]
  return <div className="narrow pf">
    <div className="hdr"><button className="iconbtn" data-back="/home" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/home'))} aria-label={t('Back')}><Icon name="chevronLeft" /></button><div className="grow"><h1>{t('Activity')}</h1></div></div>
    {!items ? <div className="empty">{err || t('Loading…')}</div>
      : !items.length ? <div className="empty">{t('Nothing new yet. Reactions, comments and new followers show up here.')}</div>
      : SECT.map(([k, title]) => {
        const l = items.filter(e => activitySection(e) === k)
        return l.length > 0 && <section key={k}><h2 className="sect-t">{title}</h2><div className="list">{l.map(row)}</div></section>
      })}
  </div>
}
