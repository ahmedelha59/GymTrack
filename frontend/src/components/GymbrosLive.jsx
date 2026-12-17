import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore.js'
import { useGymbros, loadGymbros, putLive, endLive, loadLive } from '../lib/gymbros-api.js'
import { liveSummary, liveKey } from '../lib/gymbros.ts'

// Sessions together (GymTrack, netlify/duo-core.mjs). Renders nothing. Signed in, with at least
// one gymbro, while a session runs: sends its done sets as they are ticked (S.gymbroLive off keeps
// them here), and every 20 seconds, while the page is in front, reads what the gymbros are doing
// (useGymbros().live, shown under each exercise). When the session ends, it is taken down.
const PUSH_MS = 1500
const POLL_MS = 20000
const LIST_FRESH_MS = 5 * 60 * 1000

export default function GymbrosLive() {
  const user = useStore(s => s.user)
  const active = useStore(s => s.S.active)
  const unit = useStore(s => s.S.unit || 'kg')
  const share = useStore(s => s.S.gymbroLive !== false)
  const list = useGymbros(s => s.list)
  const friends = (list || []).filter(f => f.status === 'ok').length
  const running = !!(user && active)
  const sent = useRef('')

  // The list, once a session starts (or when it is older than a few minutes).
  useEffect(() => {
    if (!running) return
    const { at } = useGymbros.getState()
    if (Date.now() - at > LIST_FRESH_MS) loadGymbros().catch(() => {})
  }, [running])

  // Mine, a moment after each change.
  const data = running && friends && share ? liveSummary(active, unit) : null
  const key = liveKey(data)
  useEffect(() => {
    if (!data || key === sent.current) return
    const id = setTimeout(() => { putLive(data).then(() => { sent.current = key }).catch(() => {}) }, PUSH_MS)
    return () => clearTimeout(id)
  }, [key])   // eslint-disable-line react-hooks/exhaustive-deps

  // Taken down when the session ends, or when sharing is switched off during it.
  useEffect(() => {
    if (data || !sent.current) return
    sent.current = ''
    endLive().catch(() => {})
  }, [!!data])   // eslint-disable-line react-hooks/exhaustive-deps

  // Theirs, while the page is in front.
  useEffect(() => {
    if (!running || !friends) { useGymbros.setState({ live: [] }); return }
    const tick = () => { if (document.visibilityState === 'visible') loadLive().catch(() => {}) }
    tick()
    const id = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [running, friends])

  return null
}
