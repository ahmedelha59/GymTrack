// GymTrack: a small Supabase Realtime client (the Phoenix websocket protocol, vsn 1.0.0), so the
// chat gets new rows the moment they are written without adding supabase-js. It listens to
// postgres changes on one table; the rows it may see are set by the table's RLS select policy
// and the access token (GET /api/realtime/token), never by this code.

export const HEARTBEAT_MS = 25 * 1000
export const TOKEN_MS = 45 * 60 * 1000

export function socketUrl(base, key) {
  const u = String(base || '').replace(/\/+$/, '').replace(/^http/, 'ws')
  return `${u}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`
}

// Private: only a signed-in account may join (gt_chat_feed_read in 0012_security.sql).
export const joinMsg = (topic, table, token, ref) => ({
  topic, event: 'phx_join', ref, join_ref: ref,
  payload: {
    config: { broadcast: { self: false }, presence: { key: '' }, postgres_changes: [{ event: '*', schema: 'public', table }], private: true },
    access_token: token
  }
})
// GymTrack: a private broadcast channel (one conversation's "typing" and its messages on their way).
// Who may join and send is the realtime.messages RLS policies' call (0009_chat_live.sql).
export const broadcastJoinMsg = (topic, token, ref) => ({
  topic, event: 'phx_join', ref, join_ref: ref,
  payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, postgres_changes: [], private: true }, access_token: token }
})
export const broadcastMsg = (topic, event, payload, ref) => ({ topic, event: 'broadcast', ref, payload: { type: 'broadcast', event, payload } })
/** A broadcast out of one server frame, or null: { event, payload }. */
export function broadcastOf(frame, topic) {
  if (!frame || frame.event !== 'broadcast' || frame.topic !== topic) return null
  const p = frame.payload
  return p && typeof p.event === 'string' ? { event: p.event, payload: p.payload || {} } : null
}
export const heartbeatMsg = ref => ({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref })
export const tokenMsg = (topic, token, ref) => ({ topic, event: 'access_token', payload: { access_token: token }, ref })

/** A row change out of one server frame, or null: { type: 'INSERT'|'UPDATE'|'DELETE', record, old }. */
export function changeOf(frame) {
  if (!frame || frame.event !== 'postgres_changes') return null
  const d = frame.payload?.data
  if (!d || !d.type) return null
  return { type: d.type, table: d.table, record: d.record || null, old: d.old_record || null }
}

/**
 * Whether a server frame says our channel is gone while the socket stays open (an expired token,
 * a join refused): the socket must then be dropped and opened again, or nothing more arrives.
 */
export function channelLost(frame, topic) {
  if (!frame) return false
  if (frame.topic === topic && (frame.event === 'phx_error' || frame.event === 'phx_close')) return true
  if (frame.topic === topic && frame.event === 'phx_reply' && frame.payload?.status === 'error') return true
  return frame.event === 'system' && frame.payload?.status === 'error'
}

/**
 * Listen to one table. `getToken` returns { url, key, token } (or null when signed out).
 * Reconnects by itself (1 s, 2 s, 4 s… up to 30 s) and sends a fresh token before the old one
 * runs out. A socket that stops answering (iOS suspends an app in the background and leaves its
 * socket dead but "open") is dropped after two missed heartbeats. Returns stop(), and stop.kick()
 * reconnects at once (the app coming back to the front).
 */
export function listen({ table, topic = 'realtime:' + table, getToken, onChange, onOpen, WS = globalThis.WebSocket }) {
  return openChannel({ topic, join: (tp, token, ref) => joinMsg(tp, table, token, ref), getToken, onOpen, WS,
    onFrame: f => { const c = changeOf(f); if (c) onChange(c) } })
}

/**
 * One channel on its own socket: `join` builds its join frame, `onFrame` gets every server frame.
 * The same reconnecting, heartbeat and token renewal as listen(). Returns stop(), with
 * stop.kick() and stop.send(event, payload) for a broadcast (dropped while not connected).
 */
export function openChannel({ topic, join, getToken, onFrame, onOpen, WS = globalThis.WebSocket, maxFails = Infinity }) {
  let ws = null, ref = 0, stopped = false, retry = 0, beat = null, renew = null, wait = null, heard = 0
  // `maxFails`: give up after that many tries in a row that never got the join accepted (a channel
  // the server refuses, before its policies exist), instead of knocking forever.
  let fails = 0, joined = false
  const send = m => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)) }
  const clear = () => { clearInterval(beat); clearInterval(renew); beat = renew = null }

  async function open() {
    if (stopped || !WS) return
    let cfg = null
    try { cfg = await getToken() } catch { cfg = null }
    if (stopped) return
    if (!cfg?.token) return later()
    ws = new WS(socketUrl(cfg.url, cfg.key))
    ws.onopen = () => {
      retry = 0
      heard = Date.now()
      send(join(topic, cfg.token, String(++ref)))
      beat = setInterval(() => {
        if (Date.now() - heard > HEARTBEAT_MS * 2 + 5000) { try { ws?.close() } catch {} return }
        send(heartbeatMsg(String(++ref)))
      }, HEARTBEAT_MS)
      renew = setInterval(async () => {
        try { const next = await getToken(); if (next?.token) send(tokenMsg(topic, next.token, String(++ref))) } catch {}
      }, TOKEN_MS)
      onOpen?.()
    }
    ws.onmessage = e => {
      let f = null
      try { f = JSON.parse(e.data) } catch { return }
      heard = Date.now()
      if (f.topic === topic && f.event === 'phx_reply' && f.payload?.status === 'ok') { joined = true; fails = 0 }
      if (channelLost(f, topic)) { try { ws?.close() } catch {} return }
      onFrame(f)
    }
    ws.onclose = () => {
      clear(); ws = null
      if (!joined && ++fails >= maxFails) { stopped = true; return }
      joined = false
      later()
    }
    ws.onerror = () => { try { ws?.close() } catch {} }
  }
  function later() {
    if (stopped) return
    const ms = Math.min(30000, 1000 * 2 ** retry++)
    wait = setTimeout(open, ms)
  }
  open()
  function stop() {
    stopped = true
    clearTimeout(wait); clear()
    try { ws?.close() } catch {}
    ws = null
  }
  stop.send = (event, payload) => send(broadcastMsg(topic, event, payload, String(++ref)))
  stop.kick = () => {
    if (stopped) return
    retry = 0
    if (ws) { const old = ws; ws = null; clear(); old.onclose = null; try { old.close() } catch {} }
    clearTimeout(wait)
    open()
  }
  return stop
}
