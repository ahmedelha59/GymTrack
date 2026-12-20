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
import { LiveInviteMsg } from '../components/DuoStart.jsx'
import { topicLabel } from '../components/SupportPage.jsx'
import { useChat, loadConvs, loadMessages, setOpen, sendText, leaveGroup, convTitle } from '../lib/chat.js'
import { fmtChatTimestamp } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

const fail = e => useUI.getState().toast(e?.message || t('Something went wrong. Try again.'))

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
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const end = useRef(null)
  const count = msgs?.length || 0

  useEffect(() => {
    if (!convs) loadConvs().catch(() => {})
    loadMessages(id).catch(fail)
    setOpen(id)
    return () => setOpen('')
  }, [id])   // eslint-disable-line react-hooks/exhaustive-deps
  // A message in (mine or theirs): down to it.
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [count])

  const members = conv?.members || []
  const send = async () => {
    const v = text.trim()
    if (!v || busy) return
    setBusy(true)
    try { await sendText(id, v); setText('') } catch (e) { fail(e) } finally { setBusy(false) }
  }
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
      ...(conv?.kind === 'dm' && members[0] ? [{ icon: 'chartLine', accent: true, label: t('Our history together'), sub: t('Sessions, battles and records'), onClick: () => nav('/duo/' + members[0].id) }] : []),
      { icon: 'people', label: t('Gymbros'), onClick: () => nav('/settings/gymbros') },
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
      <button className="iconbtn" onClick={more_} aria-label={t('More')}><Icon name="more" /></button>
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
              : <button type="button" className="bub" onClick={() => reactSheet(m)}>{m.body}</button>}
            {m.data?.support?.info && conv?.agent && <div className="msg-t support-info">{supportInfoLine(m.data.support.info)}</div>}
            {!!reacts.length && <div className="chat-reacts">{reacts.map(([e, n]) => <span key={e}>{e}{n > 1 ? ' ' + n : ''}</span>)}</div>}
            <div className="msg-t">{fmtChatTimestamp(m.created)}</div>
          </div>
        })}
      <div ref={end} />
    </div>
    <div className="composer">
      <div className={'composer-in' + (expanded ? ' tall' : '')}>
        <button className="send chat-plus" onClick={plus} aria-label={t('Suggest a workout or share one')}><Icon name="plus" /></button>
        <ChatInput value={text} onChange={setText} onSend={send} placeholder={t('Message')} maxLength={2000} expanded={expanded} setExpanded={setExpanded} />
        <button className="send" onClick={send} disabled={!text.trim() || busy} aria-label={t('Send')}><Icon name="arrowUp" /></button>
      </div>
    </div>
  </div>
}
