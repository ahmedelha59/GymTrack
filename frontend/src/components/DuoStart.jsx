import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { startFlow, startBuiltSession } from '../sheets.jsx'
import { useGymbros, loadGymbros, inviteLive, putLive, endLive, gymbroError } from '../lib/gymbros-api.js'
import { duoPlan, duoJoined, openDuoInvite, DUO_INVITE_MS } from '../lib/gymbros.ts'
import { exerciseOf } from '../lib/exercises.ts'
import { t } from '../lib/i18n.js'

// A session together (GymTrack, netlify/duo-core.mjs). The one who asks picks a gymbro on Home;
// the gymbro gets a notification and a card on their Home; once they say yes, both phones start:
// theirs on the same exercises from their own numbers, mine on today's plan as usual.

const okFriends = list => (list || []).filter(f => f.status === 'ok')

/** Home → "With a gymbro": pick one, send today's workout, wait for the yes. */
export function duoStartSheet({ ids, routines, title }) {
  useUI.getState().openSheet(close => <DuoStart close={close} ids={ids} routines={routines} title={title} />)
}

function DuoStart({ close, ids, routines, title }) {
  const list = useGymbros(s => s.list)
  const live = useGymbros(s => s.live)
  const waiting = useGymbros(s => s.waiting)
  const unit = useStore(s => s.S.unit || 'kg')
  const share = useStore(s => s.S.gymbroLive !== false)
  const toast = useUI(s => s.toast)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!list) loadGymbros().catch(() => {}) }, [list])

  // The yes: both start now. Mine is today's plan, the way the Start button starts it.
  useEffect(() => {
    if (!waiting || !duoJoined(live, waiting.to)) return
    useGymbros.setState({ waiting: null })
    if (!share) endLive().catch(() => {})
    close()
    toast(t('{0} is in. Let’s go!', waiting.name))
    startFlow(ids)
  }, [live, waiting])   // eslint-disable-line react-hooks/exhaustive-deps

  // Nobody answered in time: back to the list.
  useEffect(() => {
    if (!waiting) return
    const id = setTimeout(() => { useGymbros.setState({ waiting: null }); endLive().catch(() => {}); toast(t('No answer from {0}.', waiting.name)) }, Math.max(0, waiting.at + DUO_INVITE_MS - Date.now()))
    return () => clearTimeout(id)
  }, [waiting])   // eslint-disable-line react-hooks/exhaustive-deps

  const ask = async f => {
    setBusy(true)
    try {
      await inviteLive(f.id, title, duoPlan(routines), unit)
      useGymbros.setState({ waiting: { to: f.id, name: f.name, at: Date.now() } })
    } catch (e) { toast(gymbroError(e)) } finally { setBusy(false) }
  }
  const cancel = () => { useGymbros.setState({ waiting: null }); endLive().catch(() => {}); close() }
  const alone = () => { useGymbros.setState({ waiting: null }); endLive().catch(() => {}); close(); startFlow(ids) }

  if (waiting) return <>
    <h3>{t('Waiting for {0}', waiting.name)}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('{0} got a notification for {1}. As soon as they join, your session starts too.', waiting.name, title)}</p>
    <div className="duo-wait" aria-live="polite"><span className="duo-dot" /><span className="duo-dot" /><span className="duo-dot" /></div>
    <div className="duo-actions">
      <Button variant="tinted" onClick={alone}>{t('Start without waiting')}</Button>
      <Button variant="ghost" onClick={cancel}>{t('Cancel')}</Button>
    </div>
  </>

  const friends = okFriends(list)
  return <>
    <h3>{t('Train with a gymbro')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('Pick who trains with you. They get {0} and start it from their own numbers.', title)}</p>
    {list == null ? <div className="empty">{t('Loading…')}</div>
      : !friends.length ? <div className="empty">{t('No gymbros yet. Add one in Settings → Gymbros.')}</div>
      : <div className="list">
        {friends.map(f => <button key={f.id} type="button" className="item" disabled={busy} onClick={() => ask(f)}>
          <span className="lrow-i"><Icon name="person" /></span>
          <div className="grow"><div className="tt">{f.name}</div></div>
          <Icon name="chevronRight" className="chev" />
        </button>)}
      </div>}
  </>
}

/** Home: an invitation from a gymbro, with Join and Later. Nothing when there is none. */
export function DuoInviteCard() {
  const live = useGymbros(s => s.live)
  const dismissed = useGymbros(s => s.dismissed)
  const active = useStore(s => s.S.active)
  const unit = useStore(s => s.S.unit || 'kg')
  const toast = useUI(s => s.toast)
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick(n => n + 1), 30000); return () => clearInterval(id) }, [])
  const inv = active ? null : openDuoInvite(live, Date.now(), dismissed)
  if (!inv) return null
  const plan = inv.invite.plan.filter(c => exerciseOf(c.id))
  const join = () => {
    if (!plan.length) { toast(t('None of these exercises are in your library.')); return }
    useGymbros.setState({ joining: inv.id, dismissed: [...dismissed, inv.invite.at] })
    putLive({ name: inv.invite.title, start: Date.now(), unit, cur: '', ex: [], join: inv.id }).catch(() => {})
    startBuiltSession(plan, inv.invite.title)
  }
  const later = () => useGymbros.setState({ dismissed: [...dismissed, inv.invite.at] })
  return <div className="card duo-invite" role="status">
    <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
      <span className="lrow-i" style={{ background: 'var(--acc)' }}><Icon name="person" /></span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="tt">{t('{0} wants to train with you', inv.name)}</div>
        <div className="ss muted">{inv.invite.title} · {t('{0} exercises', String(plan.length))}</div>
      </div>
    </div>
    <div className="row" style={{ gap: 8, marginTop: 12 }}>
      <Button size="sm" variant="primary" onClick={join}>{t('Join')}</Button>
      <Button size="sm" variant="ghost" onClick={later}>{t('Later')}</Button>
    </div>
  </div>
}

/** Whether Home offers "With a gymbro": signed in, with at least one gymbro. */
export const hasGymbros = list => okFriends(list).length > 0
