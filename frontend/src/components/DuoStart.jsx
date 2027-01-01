import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import PersonFace from './PersonFace.jsx'
import { startFlow, startBuiltSession } from '../sheets.jsx'
import { useGymbros, loadGymbros, loadLive, inviteLive, putLive, endLive, gymbroError } from '../lib/gymbros-api.js'
import { ownPlan } from '../lib/duo-plan.ts'
import { duoPlan, activePlan, liveSummary, openDuoInvite, DUO_INVITE_MS } from '../lib/gymbros.ts'
import { effectiveRoutineIds } from '../lib/history.ts'
import { todayISO } from '../lib/format.ts'
import { exerciseOf } from '../lib/exercises.ts'
import { t } from '../lib/i18n.js'

// A session together (GymTrack, netlify/duo-core.mjs). I pick a gymbro (on Home, in a running
// session's menu, or on their profile); they get a notification and a card on
// their Home; once they say yes, their phone starts the same exercises from their own numbers, and
// mine starts too, or simply goes on when it already runs. The yes and the time-out are watched by
// GymbrosLive.jsx, so they land wherever I am in the app.

/** Ask a gymbro to train together. `plan` is what they get (duoPlan, activePlan); `go` starts mine
 *  on their yes, none when mine already runs. `to`: the gymbro already picked, { id, name }. */
export function duoStartSheet({ title, plan, go = null, to = null, pid = '' }) {
  useUI.getState().openSheet(close => <DuoStart close={close} title={title} plan={plan} go={go} to={to} pid={pid} />)
}

/** Today's workout for a session together, from Home or anywhere else: the running session, or
 *  today's plan. Null when there is neither. */
export function duoToday() {
  const S = useStore.getState().S
  if (S.active) return { title: S.active.name || t('Workout'), plan: activePlan(S.active), go: null }
  const ids = effectiveRoutineIds(S, todayISO())
  const routines = ids.map(id => S.routines.find(r => r.id === id)).filter(Boolean)
  const plan = duoPlan(routines)
  if (!plan.length) return null
  return { title: routines.map(r => r.name).join(' + '), plan, go: () => startFlow(ids) }
}

/** From a gymbro's profile: my running session or today's plan, sent to them at once. */
export function trainWith(p) {
  const d = duoToday()
  if (!d) { useUI.getState().toast(t('No workout planned today. Start one, then invite {0} from its ⋯ menu.', p.handle)); return }
  duoStartSheet({ ...d, to: { id: p.id, name: p.handle } })
}

function DuoStart({ close, title, plan, go, to, pid }) {
  const list = useGymbros(s => s.list)
  const waiting = useGymbros(s => s.waiting)
  const unit = useStore(s => s.S.unit || 'kg')
  const toast = useUI(s => s.toast)
  const [busy, setBusy] = useState(false)
  const asked = useRef(false)
  useEffect(() => { if (!list) loadGymbros().catch(() => {}) }, [list])
  // The yes (or no answer, or Cancel) ends the wait: the sheet goes with it.
  useEffect(() => { if (waiting) asked.current = true; else if (asked.current) close() }, [waiting])   // eslint-disable-line react-hooks/exhaustive-deps

  const ask = async f => {
    setBusy(true)
    try {
      const S = useStore.getState().S
      const session = !go && S.active ? liveSummary(S.active, unit) : null
      const r = await inviteLive(f.id, title, plan, unit, session, pid)
      useGymbros.setState({ waiting: { to: f.id, name: f.name, at: r?.at || Date.now(), title, plan, go } })
      // Mine already runs: nothing to wait for here, the yes shows as a toast.
      if (!go) { toast(t('Invitation sent to {0}. You will see their sets as soon as they join.', f.name)); close() }
    } catch (e) { toast(gymbroError(e)) } finally { setBusy(false) }
  }
  // Already picked: ask at once.
  const sent = useRef(false)
  useEffect(() => { if (to && !sent.current) { sent.current = true; ask(to) } }, [to])   // eslint-disable-line react-hooks/exhaustive-deps

  const cancel = () => { useGymbros.setState({ waiting: null }); endLive().catch(() => {}); close() }
  const alone = () => { useGymbros.setState({ waiting: null }); endLive().catch(() => {}); close(); go?.() }

  if (waiting && go) return <>
    <h3>{t('Waiting for {0}', waiting.name)}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('{0} got a notification for {1}. As soon as they join, your session starts too.', waiting.name, title)}</p>
    <div className="duo-wait" aria-live="polite"><span className="duo-dot" /><span className="duo-dot" /><span className="duo-dot" /></div>
    <div className="duo-actions">
      <Button variant="tinted" onClick={alone}>{t('Start without waiting')}</Button>
      <Button variant="ghost" onClick={cancel}>{t('Cancel')}</Button>
    </div>
  </>

  const friends = list || []
  return <>
    <h3>{t('Train with a gymbro')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('Pick who trains with you. They get {0} and start it from their own numbers.', title)}</p>
    {list == null || (to && busy) ? <div className="empty">{t('Loading…')}</div>
      : !friends.length ? <div className="empty">{t('No gymbros yet. Follow someone who follows you, or invite a friend.')}</div>
      : <div className="list">
        {friends.map(f => <button key={f.id} type="button" className="item" disabled={busy} onClick={() => ask(f)}>
          <PersonFace id={f.id} name={f.name} av={f.av} className="chat-face md" />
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
  const join = () => joinDuoInvite(inv, unit, toast)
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

/** Starts the session a gymbro invited me to, as the Join button of the card or the chat. */
export function joinDuoInvite(inv, unit, toast) {
  const plan = inv.invite.plan.filter(c => exerciseOf(c.id))
  if (!plan.length) { toast(t('None of these exercises are in your library.')); return false }
  const { dismissed } = useGymbros.getState()
  useGymbros.setState({ joining: inv.id, dismissed: [...dismissed, inv.invite.at] })
  putLive({ name: inv.invite.title, start: Date.now(), unit, cur: '', ex: [], join: inv.id }).catch(() => {})
  const { cfgs, rid } = ownPlan(useStore.getState().S, plan, inv.invite.title)
  startBuiltSession(cfgs, inv.invite.title, null, { rid, ...(inv.invite.pid ? { duo: { pid: inv.invite.pid } } : {}) })
  return true
}

/** The invitation's message in the chat: Join while it is open, else that it has passed. */
export function LiveInviteMsg({ m, mine }) {
  const live = useGymbros(s => s.live)
  const active = useStore(s => s.S.active)
  const unit = useStore(s => s.S.unit || 'kg')
  const toast = useUI(s => s.toast)
  const at = m.data?.live?.at || 0
  const fresh = Date.now() - at < DUO_INVITE_MS
  const find = list => (list || []).find(x => x?.id === m.uid && x.invite?.at === at && x.invite.plan?.length)
  const join = async () => {
    let inv = find(live)
    if (!inv) { try { inv = find(await loadLive()) } catch { inv = null } }
    if (!inv) { toast(t('This invitation has passed.')); return }
    joinDuoInvite(inv, unit, toast)
  }
  return <div className="chat-card duo-invite-msg">
    <div className="tt">{m.body}</div>
    {!mine && fresh && !active && <Button size="sm" variant="primary" onClick={join}>{t('Join')}</Button>}
    {!fresh && <div className="ss muted">{t('This invitation has passed.')}</div>}
  </div>
}

/** Whether Home offers "With a gymbro": signed in, with at least one gymbro. */
export const hasGymbros = list => !!list?.length
