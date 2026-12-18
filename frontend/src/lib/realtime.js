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

export const joinMsg = (topic, table, token, ref) => ({
  topic, event: 'phx_join', ref, join_ref: ref,
  payload: {
    config: { broadcast: { self: false }, presence: { key: '' }, postgres_changes: [{ event: '*', schema: 'public', table }], private: false },
    access_token: token
  }
})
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
 * Listen to one table. `getToken` returns { url, key, token } (or null when signed out).
 * Reconnects by itself (1 s, 2 s, 4 s… up to 30 s) and sends a fresh token before the old one
 * runs out. Returns stop().
 */
export function listen({ table, topic = 'realtime:' + table, getToken, onChange, onOpen, WS = globalThis.WebSocket }) {
  let ws = null, ref = 0, stopped = false, retry = 0, beat = null, renew = null, wait = null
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
      send(joinMsg(topic, table, cfg.token, String(++ref)))
      beat = setInterval(() => send(heartbeatMsg(String(++ref))), HEARTBEAT_MS)
      renew = setInterval(async () => {
        try { const next = await getToken(); if (next?.token) send(tokenMsg(topic, next.token, String(++ref))) } catch {}
      }, TOKEN_MS)
      onOpen?.()
    }
    ws.onmessage = e => {
      let f = null
      try { f = JSON.parse(e.data) } catch { return }
      const c = changeOf(f)
      if (c) onChange(c)
    }
    ws.onclose = () => { clear(); ws = null; later() }
    ws.onerror = () => { try { ws?.close() } catch {} }
  }
  function later() {
    if (stopped) return
    const ms = Math.min(30000, 1000 * 2 ** retry++)
    wait = setTimeout(open, ms)
  }
  open()
  return function stop() {
    stopped = true
    clearTimeout(wait); clear()
    try { ws?.close() } catch {}
    ws = null
  }
}
