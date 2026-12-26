// GymTrack chat (docs/dev/GYMBROS_SOCIAL.md): the calls to netlify/chat-core.mjs, and what this
// device holds of the conversations. New and changed messages come in over Supabase Realtime
// (lib/realtime.js) while the app is open; everything else is asked when a screen needs it.
import { create } from 'zustand'
import { api } from './api.js'
import { listen, openChannel, broadcastJoinMsg, broadcastOf } from './realtime.js'
import { t } from './i18n.js'

const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) })

// convs: null until loaded. msgs[c]: that conversation's messages, oldest first. more[c]: older
// ones exist. open: the conversation on screen. sessions: accepted proposals I am in.
// typing[c]: { uid, until } while someone else is writing in that conversation.
export const useChat = create(() => ({ me: '', convs: null, msgs: {}, more: {}, open: '', sessions: [], live: false, typing: {} }))

// The reactions a message can get: message content the other side sees, like a keyboard's emoji.
export const REACTIONS = ['💪', '🔥', '👍', '😂', '❤️']

export const unreadTotal = convs => (convs || []).reduce((n, c) => n + (c.unread || 0), 0)

/** Merges one message into a list kept oldest first, replacing the same id. A saved message also
 *  takes the place of the one shown while it was on its way (same author, kind and text). */
export function mergeMsg(list, m) {
  let out = (list || []).filter(x => x.id !== m.id)
  if (!m.pending) {
    const i = out.findIndex(x => x.pending && x.uid === m.uid && x.kind === m.kind && x.body === m.body)
    if (i >= 0) out = out.filter((_, j) => j !== i)
  }
  out.push(m)
  out.sort((a, b) => (a.created < b.created ? -1 : a.created > b.created ? 1 : 0))
  return out
}

// A database row (from Realtime) in the shape the server answers with.
export const rowToMsg = r => ({
  id: r.id, c: r.conv_id, uid: r.uid, kind: r.kind, body: r.body || '', data: r.data || {},
  reactions: r.reactions || {}, at: r.at || null, created: r.created_at
})

export const convTitle = c => (c?.kind === 'support'
  // The person asking sees "GymTrack support"; the account answering sees who it is.
  ? (c.agent ? 'Support · ' + (c.members?.[0]?.name || '') : t('GymTrack support'))
  : (c?.kind === 'group' ? c.name : c?.members?.[0]?.name) || '')

export async function loadConvs() {
  const r = await api('/api/chat')
  const convs = Array.isArray(r?.convs) ? r.convs : []
  useChat.setState({ convs })
  return convs
}
export async function loadMessages(c, { older = false } = {}) {
  const st = useChat.getState()
  const have = st.msgs[c] || []
  const before = older && have.length ? `&before=${encodeURIComponent(have[0].created)}` : ''
  const r = await api(`/api/chat/messages?c=${encodeURIComponent(c)}${before}`)
  const got = Array.isArray(r?.messages) ? r.messages : []
  const list = got.reduce(mergeMsg, older ? have : [])
  useChat.setState(s => ({ msgs: { ...s.msgs, [c]: older ? list : got.reduce(mergeMsg, have) }, more: { ...s.more, [c]: !!r?.more } }))
  return list
}
export async function loadSessions() {
  const r = await api('/api/chat/sessions')
  const sessions = Array.isArray(r?.sessions) ? r.sessions : []
  useChat.setState({ sessions })
  return sessions
}

function keep(m) {
  if (!m) return m
  useChat.setState(s => ({ msgs: { ...s.msgs, [m.c]: mergeMsg(s.msgs[m.c], m) } }))
  return m
}
/** The server's refusal in the UI language. */
export function chatError(e) {
  if (e?.data?.code !== 'not-gymbros' && e?.data?.code !== 'not-found') return e?.message || t('Something went wrong. Try again.')
  loadConvs().catch(() => {})
  return e.data.code === 'not-gymbros' ? t('You are not gymbros any more.') : t('This is not available any more.')
}
export const openDm = async to => (await post('/api/chat/dm', { to }))?.id || ''
export const makeGroup = async (name, members) => (await post('/api/chat/group', { name, members }))?.id || ''
export const leaveGroup = c => post('/api/chat/leave', { c })
/**
 * A text message: on screen at once (pending), to the others in the conversation at once over the
 * live channel, then saved by the server, which puts the saved one in its place. A failed one
 * stays, marked, with a tap to send it again (resend).
 */
export async function sendText(c, body) {
  const cid = Math.random().toString(36).slice(2, 10)
  const me = useChat.getState().me
  const tmp = { id: 'tmp-' + cid, cid, c, uid: me, kind: 'text', body, data: {}, reactions: {}, created: new Date().toISOString(), pending: true }
  keep(tmp)
  if (live?.c === c) live.stop.send('msg', { cid, uid: me, body, created: tmp.created })
  try {
    const m = (await post('/api/chat/send', { c, kind: 'text', body }))?.message
    dropMsg(c, tmp.id)
    return keep(m)
  } catch (e) {
    useChat.setState(s => ({ msgs: { ...s.msgs, [c]: (s.msgs[c] || []).map(x => (x.id === tmp.id ? { ...x, failed: true } : x)) } }))
    throw e
  }
}
/** Sends a failed message again. */
export function resend(m) {
  dropMsg(m.c, m.id)
  return sendText(m.c, m.body)
}
function dropMsg(c, id) {
  useChat.setState(s => ({ msgs: { ...s.msgs, [c]: (s.msgs[c] || []).filter(x => x.id !== id) } }))
}
export const sendPerf = async (c, data, body = '') => keep((await post('/api/chat/send', { c, kind: 'perf', data, body }))?.message)
/** p: { date: 'YYYY-MM-DD', time: 'HH:MM', title, plan } in this device's clock. */
export const sendProposal = async (c, p) => keep((await post('/api/chat/send', { c, kind: 'proposal', at: proposalInstant(p.date, p.time), data: p }))?.message)
export const react = async (id, emoji) => keep((await post('/api/chat/react', { id, emoji }))?.message)
export async function answer(id, action, p) {
  const r = await post('/api/chat/answer', { id, action, ...(p ? { at: proposalInstant(p.date, p.time), data: { date: p.date, time: p.time } } : {}) })
  keep(r?.message); keep(r?.next)
  if (action === 'accept') loadSessions().catch(() => {})
  return r
}
export const cancelProposal = async id => keep((await post('/api/chat/cancel', { id }))?.message)
/** The shared draft: save the exercises over version `rev`. A change made meanwhile by the other
 *  one comes back as a 409 with the current message, kept here, so the editor shows it. */
export async function savePlan(id, plan, rev) {
  try { return keep((await post('/api/chat/plan', { id, plan, rev }))?.message) }
  catch (e) { if (e?.status === 409 && e.data?.message) keep(e.data.message); throw e }
}
/** My result of a session together (lib/battle.js resultOf). */
/** The history of a duo, from the server: { name, sessions } (netlify/chat-core.mjs GET /api/chat/duo). */
export const loadDuo = uid => api(`/api/chat/duo?with=${encodeURIComponent(uid)}`)

export async function sendResult(id, result) {
  const m = keep((await post('/api/chat/result', { id, result }))?.message)
  loadSessions().catch(() => {})
  return m
}
/** A message this device holds, by id. */
export const msgById = id => { for (const l of Object.values(useChat.getState().msgs)) { const m = (l || []).find(x => x.id === id); if (m) return m } return null }

/** The instant a local day and time stand for, as ISO (the reminder is sent an hour before it). */
export function proposalInstant(date, time) {
  const [y, m, d] = String(date).split('-').map(Number)
  const [hh, mm] = String(time).split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm).toISOString()
}

// The conversation on screen: read, and no push for it while it stays (pinged every 25 s).
let seenTimer = null
export function setOpen(c) {
  clearInterval(seenTimer); seenTimer = null
  const was = useChat.getState().open
  if (was && was !== c) post('/api/chat/seen', { c: was, on: false }).catch(() => {})
  useChat.setState(s => ({ open: c, convs: s.convs && s.convs.map(x => (x.id === c ? { ...x, unread: 0 } : x)) }))
  if (!c) return
  const ping = () => { if (document.visibilityState !== 'hidden') post('/api/chat/seen', { c, on: true }).catch(() => {}) }
  ping()
  seenTimer = setInterval(ping, 25 * 1000)
}

// A message row from Realtime: into its conversation, the list's last message and unread count.
export function onRow(row) {
  if (!row?.conv_id) return
  const m = rowToMsg(row)
  const st = useChat.getState()
  const known = st.convs && st.convs.some(c => c.id === m.c)
  const fresh = !(st.msgs[m.c] || []).some(x => x.id === m.id)
  useChat.setState(s => ({
    typing: s.typing?.[m.c]?.uid === m.uid ? (({ [m.c]: _, ...rest }) => rest)(s.typing) : s.typing,
    msgs: s.msgs[m.c] ? { ...s.msgs, [m.c]: mergeMsg(s.msgs[m.c], m) } : s.msgs,
    convs: s.convs && s.convs.map(c => c.id !== m.c ? c : {
      ...c, at: m.created > (c.at || '') ? m.created : c.at,
      last: !c.last || m.created >= c.last.created ? m : c.last,
      unread: fresh && m.uid !== s.me && s.open !== m.c ? (c.unread || 0) + 1 : c.unread
    }).sort((a, b) => (a.at < b.at ? 1 : -1))
  }))
  if (!known) loadConvs().catch(() => {})
  if (m.c === st.open && m.uid !== st.me) post('/api/chat/seen', { c: m.c, on: true }).catch(() => {})
  if (m.kind === 'proposal') loadSessions().catch(() => {})
}

// GymTrack: the open conversation's live channel ("chat:<id>", private: 0009_chat_live.sql), for
// "… is typing" and the messages on their way. One at a time, the conversation on screen.
let live = null
export const TYPING_MS = 4000
export const TYPING_EVERY_MS = 2500
// How long a message on its way is shown without the saved one following it.
export const UNSAVED_MS = 20 * 1000
/**
 * What a broadcast does to the conversation's state; pure, for the tests. It comes straight from
 * another member's browser, so who it says it is from is not believed: in a private chat it can only
 * be the other one; in a group "is writing" must name a member, and messages wait for the saved row.
 */
export function onBroadcast(st, c, b, now = Date.now()) {
  if (!b?.payload) return null
  const p = b.payload
  const conv = st.convs?.find(x => x.id === c)
  const others = conv?.members || []
  const uid = conv && conv.kind !== 'group' && others.length === 1 ? others[0].id : others.find(x => x.id === p.uid)?.id
  if (!uid) return null
  if (b.event === 'typing') return { typing: { ...st.typing, [c]: { uid, until: now + TYPING_MS } } }
  if (b.event === 'msg' && conv.kind !== 'group' && typeof p.body === 'string' && p.body) {
    const list = st.msgs[c] || []
    // Already saved and here (the saved row came first): nothing to add.
    if (list.some(x => !x.pending && x.uid === uid && x.body === p.body && Math.abs(Date.parse(x.created) - Date.parse(p.created)) < 60 * 1000)) return null
    const m = { id: 'b-' + String(p.cid || now).slice(0, 60), c, uid, kind: 'text', body: p.body.slice(0, 2000), data: {}, reactions: {}, created: Math.abs(Date.parse(p.created) - now) < 60 * 1000 ? p.created : new Date(now).toISOString(), pending: true }
    const typing = { ...st.typing }; delete typing[c]
    return { msgs: { ...st.msgs, [c]: mergeMsg(list, m) }, typing }
  }
  return null
}
/** The messages on their way that were never saved, taken out again. */
export function dropUnsaved(st, c, now = Date.now()) {
  const list = st.msgs[c] || []
  const kept = list.filter(m => !(m.pending && String(m.id).startsWith('b-') && now - Date.parse(m.created) >= UNSAVED_MS))
  return kept.length === list.length ? null : { msgs: { ...st.msgs, [c]: kept } }
}
export function startLive(c) {
  stopLive()
  const topic = 'realtime:chat:' + c
  const stop = openChannel({
    topic, join: broadcastJoinMsg,
    getToken: async () => api('/api/realtime/token'),
    maxFails: 3,
    onFrame: f => { const next = onBroadcast(useChat.getState(), c, broadcastOf(f, topic)); if (next) useChat.setState(next)
      if (next?.msgs) setTimeout(() => { const d = dropUnsaved(useChat.getState(), c); if (d) useChat.setState(d) }, UNSAVED_MS + 1000) },
  })
  live = { c, stop, typedAt: 0 }
  return stopLive
}
export function stopLive() { live?.stop(); live = null }
/** Called as the text box changes: "typing" to the others, at most every 2.5 s. */
export function typed(c) {
  if (!live || live.c !== c || Date.now() - live.typedAt < TYPING_EVERY_MS) return
  live.typedAt = Date.now()
  live.stop.send('typing', { uid: useChat.getState().me })
}

let stopRt = null
/** While signed in: the realtime link, the list and the planned sessions. Returns stop(). */
export function startChat() {
  if (stopRt) return stopRt
  const getToken = async () => {
    const r = await api('/api/realtime/token')
    if (r?.uid) useChat.setState({ me: r.uid })
    return r
  }
  const stop = listen({
    table: 'chat_messages', getToken,
    onChange: c => { if (c.record) onRow(c.record) },
    onOpen: () => { useChat.setState({ live: true }); catchUp() }
  })
  // Back to the front (or back online): what came in meanwhile, and a fresh link. iOS suspends a
  // home-screen app in the background and its socket with it, so nothing arrives until this runs.
  let hiddenAt = 0
  const onVis = () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
    const long = hiddenAt && Date.now() - hiddenAt > 15 * 1000
    hiddenAt = 0
    if (long) stop.kick(); else catchUp()
  }
  const onBack = () => stop.kick()
  document.addEventListener('visibilitychange', onVis)
  window.addEventListener('online', onBack)
  window.addEventListener('pageshow', onBack)
  stopRt = () => {
    stop(); stopRt = null; useChat.setState({ live: false })
    document.removeEventListener('visibilitychange', onVis)
    window.removeEventListener('online', onBack)
    window.removeEventListener('pageshow', onBack)
  }
  return stopRt
}
/** Everything the link may have missed: the list, the planned sessions, the open conversation. */
export function catchUp() {
  loadConvs().catch(() => {})
  loadSessions().catch(() => {})
  const open = useChat.getState().open
  if (open) loadMessages(open).catch(() => {})
}
export function stopChat() { stopRt?.(); stopLive(); useChat.setState({ me: '', convs: null, msgs: {}, more: {}, open: '', sessions: [], typing: {} }) }
