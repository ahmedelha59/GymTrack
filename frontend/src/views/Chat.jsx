// GymTrack chat: my conversations with gymbros (docs/dev/GYMBROS_SOCIAL.md). One private chat per
// gymbro and named groups; a conversation opens at /chat/:id (views/ChatThread.jsx).
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { Button, TextField } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import PersonFace from '../components/PersonFace.jsx'
import { useChat, loadConvs, openDm, makeGroup, convTitle, chatError } from '../lib/chat.js'
import { useGymbros, loadGymbros } from '../lib/gymbros-api.js'
import { fmtChatTimestamp } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

const fail = e => useUI.getState().toast(chatError(e))

/** What the list shows under a conversation's name. */
export function preview(m, me) {
  if (!m) return t('No messages yet')
  const who = m.uid === me ? t('You') + ' : ' : ''
  if (m.kind === 'proposal') return who + t('Workout suggested: {0}', m.data?.title || '')
  if (m.kind === 'perf') return who + t('Shared: {0}', m.data?.title || '')
  return who + m.body
}

export default function Chat() {
  const nav = useNavigate()
  const convs = useChat(s => s.convs)
  const me = useChat(s => s.me)
  useEffect(() => { loadConvs().catch(() => {}) }, [])
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div className="grow"><h1>{t('Messages')}</h1></div>
      <button className="iconbtn" onClick={() => newChatSheet(nav)} aria-label={t('New conversation')}><Icon name="plus" /></button>
    </div>
    {convs == null ? <div className="empty">{t('Loading…')}</div>
      : !convs.length ? <div className="card chat-empty-card">
        <div className="tt">{t('No conversation yet')}</div>
        <p className="muted small">{t('Write to a gymbro, or make a group to plan your sessions together.')}</p>
        <Button variant="primary" icon="plus" onClick={() => newChatSheet(nav)}>{t('New conversation')}</Button>
      </div>
      : <div className="list">{convs.map(c => <button key={c.id} type="button" className="item chat-row" onClick={() => nav('/chat/' + c.id)}>
        <PersonFace group={c.kind === 'group'} id={c.members?.[0]?.id} name={c.members?.[0]?.name} av={c.members?.[0]?.av} className="chat-face lg" />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="tt">{convTitle(c)}</div>
          <div className={'muted small chat-prev' + (c.unread ? ' unread' : '')}>{c.shut ? t('Read only: you do not follow each other any more') : preview(c.last, me)}</div>
        </div>
        <div className="chat-row-r">
          {c.shut ? <Icon name="lock" className="chat-lock" /> : c.last && <span className="muted small">{fmtChatTimestamp(c.last.created)}</span>}
          {!!c.unread && <span className="chat-badge">{c.unread > 9 ? '9+' : c.unread}</span>}
        </div>
      </button>)}</div>}
    {!!convs?.length && <Button className="grey pf-gap" icon="plus" onClick={() => newChatSheet(nav)}>{t('Write to a gymbro')}</Button>}
  </div>
}

export function newChatSheet(nav) {
  useUI.getState().openSheet(close => <NewChat close={close} nav={nav} />)
}
function NewChat({ close, nav }) {
  const list = useGymbros(s => s.list)
  const [group, setGroup] = useState(false)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!list) loadGymbros().catch(() => {}) }, [list])
  const friends = list || []
  const go = async fn => {
    setBusy(true)
    try { const id = await fn(); if (id) { close(); nav('/chat/' + id) } } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const toggle = id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))
  if (list == null) return <div className="empty">{t('Loading…')}</div>
  if (!friends.length) return <>
    <h3>{t('New conversation')}</h3>
    <div className="empty">{t('No gymbros yet. Follow someone who follows you, or invite a friend.')}</div>
    <Button variant="primary" onClick={() => { close(); nav('/people') }}>{t('Find people')}</Button>
    <Button variant="ghost" onClick={() => { close(); nav('/settings/invites') }}>{t('Invite a friend')}</Button>
  </>
  if (group) return <>
    <h3>{t('New group')}</h3>
    <TextField aria-label={t('Group name')} placeholder={t('Group name')} maxLength={40} value={name} onChange={e => setName(e.target.value)} />
    <div className="sect-h">{t('Who is in it')}</div>
    <div className="list">{friends.map(f => <button key={f.id} type="button" className="item" onClick={() => toggle(f.id)}>
      <PersonFace id={f.id} name={f.name} av={f.av} className="chat-face md" />
      <div className="grow"><div className="tt">{f.name}</div></div>
      {picked.includes(f.id) && <Icon name="check" className="chev" />}
    </button>)}</div>
    <div className="duo-actions" style={{ marginTop: 14 }}>
      <Button variant="primary" disabled={busy || !name.trim() || picked.length < 2} onClick={() => go(() => makeGroup(name.trim(), picked))}>{t('Create the group')}</Button>
      {picked.length < 2 && <p className="muted small" style={{ textAlign: 'center' }}>{t('Pick at least two gymbros.')}</p>}
    </div>
  </>
  return <>
    <h3>{t('New conversation')}</h3>
    <div className="list">
      {friends.length >= 2 && <button type="button" className="item" onClick={() => setGroup(true)}>
        <span className="lrow-i" style={{ background: 'var(--blue)' }}><Icon name="people" /></span>
        <div className="grow"><div className="tt">{t('New group')}</div></div>
        <Icon name="chevronRight" className="chev" />
      </button>}
      {friends.map(f => <button key={f.id} type="button" className="item" disabled={busy} onClick={() => go(() => openDm(f.id))}>
        <PersonFace id={f.id} name={f.name} av={f.av} className="chat-face md" />
        <div className="grow"><div className="tt">{f.name}</div></div>
        <Icon name="chevronRight" className="chev" />
      </button>)}
    </div>
    <p className="muted small pf-gap">{t('Your gymbros: people you follow who follow you back.')}</p>
  </>
}
