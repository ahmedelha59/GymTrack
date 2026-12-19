// GymTrack chat (docs/dev/GYMBROS_SOCIAL.md): the calls to netlify/chat-core.mjs, and what this
// device holds of the conversations. New and changed messages come in over Supabase Realtime
// (lib/realtime.js) while the app is open; everything else is asked when a screen needs it.
import { create } from 'zustand'
import { api } from './api.js'
import { listen } from './realtime.js'
import { t } from './i18n.js'

const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) })

// convs: null until loaded. msgs[c]: that conversation's messages, oldest first. more[c]: older
// ones exist. open: the conversation on screen. sessions: accepted proposals I am in.
export const useChat = create(() => ({ me: '', convs: null, msgs: {}, more: {}, open: '', sessions: [], live: false }))

// The reactions a message can get: message content the other side sees, like a keyboard's emoji.
export const REACTIONS = ['💪', '🔥', '👍', '😂', '❤️']

export const unreadTotal = convs => (convs || []).reduce((n, c) => n + (c.unread || 0), 0)

/** Merges one message into a list kept oldest first, replacing the same id. */
export function mergeMsg(list, m) {
  const out = (list || []).filter(x => x.id !== m.id)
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
export const openDm = async to => (await post('/api/chat/dm', { to }))?.id || ''
export const makeGroup = async (name, members) => (await post('/api/chat/group', { name, members }))?.id || ''
export const leaveGroup = c => post('/api/chat/leave', { c })
export const sendText = async (c, body) => keep((await post('/api/chat/send', { c, kind: 'text', body }))?.message)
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
export function stopChat() { stopRt?.(); useChat.setState({ me: '', convs: null, msgs: {}, more: {}, open: '', sessions: [] }) }
