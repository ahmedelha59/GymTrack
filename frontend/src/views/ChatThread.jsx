// GymTrack chat: one conversation. Messages come in live (lib/chat.js over Supabase Realtime);
// the composer sends text, and its + suggests a workout or shares one.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import Icon from '../components/Icon.jsx'
import PersonFace from '../components/PersonFace.jsx'
import ChatInput from '../components/ChatInput.jsx'
import { menuSheet, confirmSheet } from '../sheets.jsx'
import { PerfCard, ProposalCard, proposeSheet, sharePerfSheet, shareRecordSheet, reactSheet } from '../components/ChatCards.jsx'
import { FollowButton, stopAsk } from '../components/Gymbro.jsx'
import { LiveInviteMsg } from '../components/DuoStart.jsx'
import { topicLabel } from '../components/SupportPage.jsx'
import { useChat, loadConvs, loadMessages, setOpen, sendText, resend, leaveGroup, convTitle, startLive, typed, chatError } from '../lib/chat.js'
import { fmtChatTimestamp } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

const fail = e => useUI.getState().toast(chatError(e))

/** The reactions under a message, grouped: [['🔥', 2], ['💪', 1]]. */
export function reactionCounts(reactions) {
  const n = new Map()
  for (const e of Object.values(reactions || {})) n.set(e, (n.get(e) || 0) + 1)
  return [...n.entries()]
}

// What the support account sees under a request: the app's version and the phone it came from.
const supportInfoLine = i => [i.version && 'GymTrack ' + i.version, i.platform, i.installed === true ? t('installed app') : i.installed === false ? t('in the browser') : '', i.screen, i.lang].filter(Boolean).join(' · ')

export default function ChatThread() {
  const { id } = useParams()
  const nav = useNavigate()
  const conv = useChat(s => (s.convs || []).find(c => c.id === id))
  const convs = useChat(s => s.convs)
  const msgs = useChat(s => s.msgs[id])
  const more = useChat(s => s.more[id])
  const me = useChat(s => s.me)
  const typing = useChat(s => s.typing?.[id])
  const [, tick] = useState(0)
  const [text, setText] = useState('')
  const [expanded, setExpanded] = useState(false)
  const end = useRef(null)
  const count = msgs?.length || 0

  useEffect(() => {
    if (!convs) loadConvs().catch(() => {})
    loadMessages(id).catch(fail)
    setOpen(id)
    const stopLive = startLive(id)
    return () => { setOpen(''); stopLive() }
  }, [id])   // eslint-disable-line react-hooks/exhaustive-deps
  // "… is typing" goes away by itself a few seconds after the last keystroke over there.
  const typingOn = !!typing && typing.until > Date.now()
  useEffect(() => {
    if (!typing) return
    const id2 = setTimeout(() => tick(n => n + 1), Math.max(0, typing.until - Date.now()) + 50)
    return () => clearTimeout(id2)
  }, [typing])
  // A message in (mine or theirs), or "… is typing": down to it.
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [count, typingOn])

  const members = conv?.members || []
  const peer = conv?.kind === 'dm' ? members[0] : null
  // On screen at once and the box emptied; a failure leaves the message marked, to send again.
  const send = () => {
    const v = text.trim()
    if (!v) return
    setText('')
    sendText(id, v).catch(fail)
  }
  const onType = v => { setText(v); if (v.trim()) typed(id) }
  const plus = () => menuSheet({
    title: t('Send'),
    items: [
      { icon: 'calendar', accent: true, label: t('Suggest a workout'), onClick: () => proposeSheet(id) },
      { icon: 'trophy', label: t('Share a record'), onClick: () => shareRecordSheet(id) },
      { icon: 'chartLine', label: t('Share a workout'), onClick: () => sharePerfSheet(id) }
    ]
  })
  const more_ = () => menuSheet({
    title: convTitle(conv),
    subtitle: members.map(m => m.name).join(', '),
    items: [
      ...(peer ? [{ icon: 'chartLine', accent: true, label: t('Our history together'), sub: t('Sessions, battles and records'), onClick: () => nav('/duo/' + peer.id) }] : []),
      ...(peer?.profile ? [{ icon: 'person', label: t('See their profile'), onClick: () => nav('/u/' + peer.id) }] : []),
      ...(peer && !conv.shut ? [{ icon: 'xmark', danger: true, label: t('Unfollow'), onClick: () => stopAsk({ id: peer.id, handle: peer.name, rel: 'ok', back: true }, loadConvs) }] : []),
      ...(conv?.kind === 'group' ? [{ icon: 'trash', danger: true, label: t('Leave the group'), onClick: () => confirmSheet({
        title: t('Leave {0}?', convTitle(conv)), confirmText: t('Leave'), danger: true,
        onConfirm: async () => { try { await leaveGroup(id); await loadConvs(); nav('/chat') } catch (e) { fail(e) } }
      }) }] : [])
    ]
  })

  return <div className="narrow chat">
    <div className="chat-hdr">
      <button className="iconbtn" data-back="/chat" onClick={() => nav('/chat')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <PersonFace group={conv?.kind === 'group'} id={members[0]?.id} name={members[0]?.name} av={members[0]?.av} className="chat-face md" />
      <div className="grow">
        <h1>{convTitle(conv) || t('Messages')}</h1>
        {conv?.kind === 'group' && <div className="chat-st">{members.map(m => m.name).join(', ')}</div>}
      </div>
      {conv?.kind !== 'support' && <button className="iconbtn" onClick={more_} aria-label={t('More')}><Icon name="more" /></button>}
    </div>
    <div className="msgs">
      {more && <button type="button" className="qchip" style={{ alignSelf: 'center' }} onClick={() => loadMessages(id, { older: true }).catch(fail)}>{t('Older messages')}</button>}
      {msgs == null ? <div className="chat-empty">{t('Loading…')}</div>
        : !msgs.length ? <div className="chat-empty">{t('Say hi, or suggest a workout with the + button.')}</div>
        : msgs.map((m, i) => {
          const mine = m.uid === me
          const prev = msgs[i - 1]
          const who = !mine && conv?.kind === 'group' && prev?.uid !== m.uid ? members.find(x => x.id === m.uid)?.name : ''
          const reacts = reactionCounts(m.reactions)
          return <div key={m.id} className={'msg ' + (mine ? 'user' : 'coach') + (m.kind !== 'text' || m.data?.live ? ' wide' : '')}>
            {who && <div className="msg-who"><PersonFace id={m.uid} name={who} av={members.find(x => x.id === m.uid)?.av} className="chat-face xs" />{who}</div>}
            {m.data?.support && <div className="msg-who support-topic">{topicLabel(m.data.support.topic)}</div>}
            {m.kind === 'proposal' ? <ProposalCard m={m} members={members} me={me} />
              : m.data?.live ? <LiveInviteMsg m={m} mine={mine} />
              : m.kind === 'perf' ? <button type="button" className="chat-card-b" onClick={() => reactSheet(m)}><PerfCard m={m} /></button>
              : m.pending ? <button type="button" className={'bub' + (m.failed ? ' failed' : ' sending')} onClick={() => { if (m.failed && mine) resend(m).catch(fail) }}>{m.body}</button>
              : <button type="button" className="bub" onClick={() => reactSheet(m)}>{m.body}</button>}
            {m.data?.support?.info && conv?.agent && <div className="msg-t support-info">{supportInfoLine(m.data.support.info)}</div>}
            {!!reacts.length && <div className="chat-reacts">{reacts.map(([e, n]) => <span key={e}>{e}{n > 1 ? ' ' + n : ''}</span>)}</div>}
            <div className={'msg-t' + (m.failed ? ' failed' : '')}>{m.failed ? t('Not sent. Tap to try again.') : m.pending && mine ? t('Sending…') : fmtChatTimestamp(m.created)}</div>
          </div>
        })}
      {typingOn && <div className="msg coach typing" aria-live="polite">
        <div className="bub typing-bub" aria-label={t('{0} is typing', members.find(x => x.id === typing.uid)?.name || '')}><span /><span /><span /></div>
        <div className="msg-t">{t('{0} is typing', members.find(x => x.id === typing.uid)?.name || '')}</div>
      </div>}
      <div ref={end} />
    </div>
    {/* Not gymbros any more: what was said stays, nothing new is written. */}
    {conv?.shut ? <div className="composer chat-shut">
      <Icon name="lock" />
      <p>{conv.rel === 'ok' ? t('As soon as they follow you back, you are gymbros.') : t('Read only: you do not follow each other any more')}</p>
      {peer && conv.rel !== 'ok' && <FollowButton key={conv.rel} p={{ id: peer.id, handle: peer.name, av: peer.av, rel: conv.rel, bare: !peer.profile }} nav={nav} onDone={() => loadConvs().catch(() => {})} />}
    </div> : <div className="composer">
      <div className={'composer-in' + (expanded ? ' tall' : '')}>
        <button className="send chat-plus" onClick={plus} aria-label={t('Suggest a workout or share one')}><Icon name="plus" /></button>
        <ChatInput value={text} onChange={onType} onSend={send} placeholder={t('Message')} maxLength={2000} expanded={expanded} setExpanded={setExpanded} />
        <button className="send" onClick={send} disabled={!text.trim()} aria-label={t('Send')}><Icon name="arrowUp" /></button>
      </div>
    </div>}
  </div>
}
