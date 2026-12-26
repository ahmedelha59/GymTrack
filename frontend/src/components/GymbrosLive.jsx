import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { useGymbros, loadGymbros, putLive, endLive, loadLive } from '../lib/gymbros-api.js'
import { liveSummary, liveKey, duoJoined, DUO_INVITE_MS } from '../lib/gymbros.ts'

// Sessions together (GymTrack, netlify/duo-core.mjs). Renders nothing. Signed in, with at least
// one gymbro, while a session runs: sends its done sets as they are ticked (S.gymbroLive off keeps
// them here), and every 20 seconds, while the page is in front, reads what the gymbros are doing
// (useGymbros().live, shown under each exercise). When the session ends, it is taken down.
// Out of a session it still looks now and then, so an invitation to train together shows on
// Home (components/DuoStart.jsx), and every few seconds while I wait for a gymbro's yes.
const PUSH_MS = 1500
const POLL_MS = 20000
const IDLE_POLL_MS = 60000
const WAIT_POLL_MS = 3000
const LIST_FRESH_MS = 5 * 60 * 1000

export default function GymbrosLive() {
  const user = useStore(s => s.user)
  const active = useStore(s => s.S.active)
  const unit = useStore(s => s.S.unit || 'kg')
  const share = useStore(s => s.S.gymbroLive !== false)
  const list = useGymbros(s => s.list)
  const wait = useGymbros(s => s.waiting)
  const waiting = !!wait
  const live = useGymbros(s => s.live)
  const joining = useGymbros(s => s.joining)
  const friends = (list || []).length
  const running = !!(user && active)
  const sent = useRef('')

  // Another account on this device starts with nothing of the one before.
  const uid = user?.id || ''
  const last = useRef(uid)
  useEffect(() => {
    if (last.current === uid) return
    if (last.current) useGymbros.setState({ list: null, invites: null, live: [], at: 0, waiting: null, joining: '', dismissed: [] })
    last.current = uid
  }, [uid])

  // The list, once signed in and again when a session starts (or when it is a few minutes old).
  useEffect(() => {
    if (!user) return
    const { at } = useGymbros.getState()
    if (Date.now() - at > LIST_FRESH_MS) loadGymbros().catch(() => {})
  }, [user, running])

  // A session together I joined ends with the session.
  useEffect(() => { if (!running && joining) useGymbros.setState({ joining: '' }) }, [running, joining])

  // Mine, a moment after each change. A session I joined says whose it joined.
  const summary = running && friends && share ? liveSummary(active, unit) : null
  let data = summary && joining ? { ...summary, join: joining } : summary
  // An invitation I sent while mine runs rides along until it is answered (duo-core.mjs).
  if (data && wait && !wait.go) data = { ...data, invite: { to: wait.to, title: wait.title, plan: wait.plan, at: wait.at } }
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

  // The gymbro said yes: mine starts now (or already runs), wherever I am in the app.
  useEffect(() => {
    if (!wait || !duoJoined(live, wait.to)) return
    useGymbros.setState({ waiting: null })
    useUI.getState().toast(t('{0} is in. Let’s go!', wait.name))
    if (wait.go) { if (!share) endLive().catch(() => {}); wait.go() }
  }, [live, wait])   // eslint-disable-line react-hooks/exhaustive-deps

  // Nobody answered in time.
  useEffect(() => {
    if (!wait) return
    const id = setTimeout(() => {
      useGymbros.setState({ waiting: null })
      if (wait.go) endLive().catch(() => {})
      useUI.getState().toast(t('No answer from {0}.', wait.name))
    }, Math.max(0, wait.at + DUO_INVITE_MS - Date.now()))
    return () => clearTimeout(id)
  }, [wait])   // eslint-disable-line react-hooks/exhaustive-deps

  // Theirs, while the page is in front: often while waiting for a yes, every 20 seconds in a
  // session, once a minute otherwise (an invitation also comes as a notification).
  useEffect(() => {
    if (!user || !friends) { useGymbros.setState({ live: [] }); return }
    const tick = () => { if (document.visibilityState === 'visible') loadLive().catch(() => {}) }
    tick()
    const id = setInterval(tick, waiting ? WAIT_POLL_MS : running ? POLL_MS : IDLE_POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [user, running, friends, waiting])

  return null
}
