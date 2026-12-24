// GymTrack chat: the cards and sheets inside a conversation (views/ChatThread.jsx): a shared
// performance, a session proposal and its answers, and the sheets that make them.
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, TextField, Switch, Segmented } from './ui.jsx'
import Icon from './Icon.jsx'
import Glyph from './Glyph.jsx'
import { useChat, answer, cancelProposal, sendProposal, sendPerf, react, REACTIONS } from '../lib/chat.js'
import { perfFromWorkout, recordsFromWorkouts, perfFromRecord } from '../lib/chat-perf.js'
import { duoPlan } from '../lib/gymbros.ts'
import { BattleLine, planEditorSheet, editable, peopleOf, ruleLabel } from './DuoDraft.jsx'
import { exName } from '../lib/wrapped-cards.js'
import { fmtDate, todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

export { REACTIONS }
const fail = e => useUI.getState().toast(e?.message || t('Something went wrong. Try again.'))

const nameOf = (members, id, me) => (id === me ? t('You') : members.find(m => m.id === id)?.name || '')

export function PerfCard({ m }) {
  const d = m.data || {}
  return <div className="chat-card">
    <div className="chat-card-eyebrow">{d.pr ? <><Glyph icon="trophy" emoji="🏆" /> {t('New record')}</> : t('Workout')}</div>
    <div className="chat-card-h">{d.title}</div>
    {d.sub && <div className="muted small">{d.sub}</div>}
    {!!d.lines?.length && <ul className="chat-card-lines">{d.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
  </div>
}

export function ProposalCard({ m, members, me }) {
  const d = m.data || {}
  const mine = m.uid === me
  const answered = (d.yes || []).includes(me) || (d.no || []).includes(me)
  const [busy, setBusy] = useState(false)
  const run = async fn => { setBusy(true); try { await fn() } catch (e) { fail(e) } finally { setBusy(false) } }
  const others = (d.yes || []).filter(id => id !== me).map(id => nameOf(members, id, me)).filter(Boolean)
  const status = d.status === 'accepted' ? (others.length ? t('Accepted by {0}', others.join(', ')) : t('You accepted'))
    : d.status === 'declined' ? t('Declined')
    : d.status === 'countered' ? t('Another time was suggested')
    : d.status === 'cancelled' ? t('Cancelled')
    : mine ? t('Waiting for an answer') : ''
  const plan = d.plan || []
  return <div className={'chat-card proposal ' + (d.status || 'open')}>
    <div className="chat-card-eyebrow"><Icon name="calendar" /> {t('Workout together')}</div>
    <div className="chat-card-h">{d.title || t('Workout')}</div>
    <div className="chat-card-when">{fmtDate(d.date, true)} · {d.time}</div>
    {!plan.length && <div className="muted small">{t('No exercises yet: add them together.')}</div>}
    {!!plan.length && <ul className="chat-card-lines">{plan.slice(0, 10).map((c, i) => <li key={i}>{exName(c.id, c.id)}{c.sets ? ` · ${c.sets} × ${c.sec ? c.sec + ' s' : (c.repsMin && c.repsMin !== c.reps ? `${c.repsMin}-${c.reps}` : c.reps || '')}` : ''}</li>)}</ul>}
    {status && <div className="chat-card-st">{status}</div>}
    <BattleLine m={m} members={members} me={me} nameOf={nameOf} />
    {d.status !== 'countered' && d.status !== 'cancelled' && d.status !== 'declined' && <div className="chat-card-act">
      {!mine && !answered && <>
        <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => answer(m.id, 'accept'))}>{t('Accept')}</Button>
        <Button size="sm" variant="tinted" disabled={busy} onClick={() => counterSheet(m)}>{t('Another time')}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => answer(m.id, 'decline'))}>{t('Decline')}</Button>
      </>}
      {editable(m) && <Button size="sm" variant="tinted" icon="pencil" onClick={() => planEditorSheet(m)}>{t('Edit the workout')}</Button>}
      {mine && d.status === 'open' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => cancelProposal(m.id))}>{t('Cancel')}</Button>}
    </div>}
  </div>
}

function WhenFields({ date, time, setDate, setTime }) {
  return <div className="chat-when">
    <label><span className="muted small">{t('Day')}</span>
      <TextField type="date" value={date} min={todayISO()} onChange={e => setDate(e.target.value)} /></label>
    <label><span className="muted small">{t('Time')}</span>
      <TextField type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
  </div>
}

const BLANK = '__blank'

/** Suggest a session: a day, a time, one of my routines or an empty one built together. */
export function proposeSheet(c, { battle = false } = {}) {
  useUI.getState().openSheet(close => <Propose c={c} close={close} withBattle={battle} />)
}
function Propose({ c, close, withBattle = false }) {
  const routines = useStore(s => s.S.routines || [])
  const [date, setDate] = useState(todayISO())
  const [time, setTime] = useState('18:00')
  const dm = useChat(s => (s.convs || []).find(x => x.id === c)?.kind !== 'group')
  const [rid, setRid] = useState(routines[0]?.id || BLANK)
  const [battle, setBattle] = useState(withBattle)
  const [rule, setRule] = useState('both')
  const [busy, setBusy] = useState(false)
  const r = routines.find(x => x.id === rid)
  const go = async () => {
    if ((!r && rid !== BLANK) || !date || !time) return
    setBusy(true)
    const p = r ? { title: r.name || t('Workout'), plan: duoPlan([r]) } : { title: t('Workout together'), plan: [] }
    try { await sendProposal(c, { date, time, ...p, ...(dm && battle ? { battle: { rule } } : {}) }); close() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <>
    <h3>{t('Suggest a workout')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('Once accepted, it is in the plan of both of you, with a reminder an hour before.')}</p>
    <WhenFields date={date} time={time} setDate={setDate} setTime={setTime} />
    <div className="sect-h">{t('Which workout')}</div>
    <div className="list">
      <button type="button" className={'item' + (rid === BLANK ? ' on' : '')} onClick={() => setRid(BLANK)}>
        <div className="grow"><div className="tt">{t('Build it together')}</div><div className="muted small">{t('Start empty and choose the exercises together.')}</div></div>
        {rid === BLANK && <Icon name="check" className="chev" />}
      </button>
      {routines.map(x => <button key={x.id} type="button" className={'item' + (x.id === rid ? ' on' : '')} onClick={() => setRid(x.id)}>
        <div className="grow"><div className="tt">{x.name || t('Workout')}</div><div className="muted small">{t('{0} exercises', String((x.ex || []).length))}</div></div>
        {x.id === rid && <Icon name="check" className="chev" />}
      </button>)}
    </div>
    <div className="muted small" style={{ marginTop: 6 }}>{t('Both of you can change the exercises afterwards.')}</div>
    {dm && <>
      <div className="row battle-switch">
        <div className="grow"><div className="tt">{t('Battle mode')}</div><div className="muted small">{t('Same exercises, each their own weights: the app says who won.')}</div></div>
        <Switch checked={battle} onChange={setBattle} aria-label={t('Battle mode')} />
      </div>
      {battle && <>
        <Segmented value={rule} onChange={setRule} options={[{ value: 'max', label: t('Max load') }, { value: 'volume', label: t('Volume') }, { value: 'both', label: t('Both') }]} />
        <div className="muted small" style={{ marginTop: 6 }}>{ruleLabel(rule)}</div>
      </>}
    </>}
    <div className="duo-actions" style={{ marginTop: 14 }}>
      <Button variant="primary" disabled={busy || (!r && rid !== BLANK)} onClick={go}>{t('Send the suggestion')}</Button>
    </div>
  </>
}

export function counterSheet(m) {
  useUI.getState().openSheet(close => <Counter m={m} close={close} />)
}
function Counter({ m, close }) {
  const [date, setDate] = useState(m.data?.date || todayISO())
  const [time, setTime] = useState(m.data?.time || '18:00')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try { await answer(m.id, 'counter', { date, time }); close() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <>
    <h3>{t('Suggest another time')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{m.data?.title}</p>
    <WhenFields date={date} time={time} setDate={setDate} setTime={setTime} />
    <div className="duo-actions" style={{ marginTop: 14 }}>
      <Button variant="primary" disabled={busy || !date || !time} onClick={go}>{t('Send')}</Button>
    </div>
  </>
}

/** Share one of my last workouts as a card. */
export function sharePerfSheet(c) {
  useUI.getState().openSheet(close => <SharePerf c={c} close={close} />)
}
function SharePerf({ c, close }) {
  const workouts = useStore(s => s.S.workouts || [])
  const unit = useStore(s => s.S.unit || 'kg')
  const [busy, setBusy] = useState(false)
  const opts = { unit, name: id => exName(id, id), dateText: d => fmtDate(d, true), t }
  const recent = [...workouts].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : (b.end || 0) - (a.end || 0))).slice(0, 12)
    .map(w => ({ w, perf: perfFromWorkout(w, opts) })).filter(x => x.perf)
  const go = async perf => {
    setBusy(true)
    try { await sendPerf(c, perf); close() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <>
    <h3>{t('Share a workout')}</h3>
    {!recent.length ? <div className="empty">{t('No finished workout yet.')}</div>
      : <div className="list">{recent.map(({ w, perf }) => <button key={w.id} type="button" className="item" disabled={busy} onClick={() => go(perf)}>
        <div className="grow"><div className="tt">{perf.pr ? <><Glyph icon="trophy" emoji="🏆" /> </> : null}{perf.title}</div><div className="muted small">{perf.sub}</div></div>
        <Icon name="chevronRight" className="chev" />
      </button>)}</div>}
  </>
}

/** Share one record, without the rest of the workout. */
export function shareRecordSheet(c) {
  useUI.getState().openSheet(close => <ShareRecord c={c} close={close} />)
}
function ShareRecord({ c, close }) {
  const workouts = useStore(s => s.S.workouts || [])
  const unit = useStore(s => s.S.unit || 'kg')
  const [busy, setBusy] = useState(false)
  const opts = { unit, name: id => exName(id, id), dateText: d => fmtDate(d, true) }
  const recs = recordsFromWorkouts(workouts).slice(0, 40).map(r => ({ r, perf: perfFromRecord(r, opts) })).filter(x => x.perf)
  const go = async perf => {
    setBusy(true)
    try { await sendPerf(c, perf); close() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <>
    <h3>{t('Share a record')}</h3>
    {!recs.length ? <div className="empty">{t('No record yet.')}</div>
      : <div className="list">{recs.map(({ r, perf }) => <button key={r.id} type="button" className="item" disabled={busy} onClick={() => go(perf)}>
        <Glyph icon="trophy" emoji="🏆" />
        <div className="grow"><div className="tt">{perf.title}</div><div className="muted small">{perf.lines[0]} · {perf.sub}</div></div>
        <Icon name="chevronRight" className="chev" />
      </button>)}</div>}
  </>
}

/** Tap on a message: the reactions. */
export function reactSheet(m) {
  useUI.getState().openSheet(close => {
    const me = useChat.getState().me
    const cur = m.reactions?.[me]
    return <div className="chat-react">
      {REACTIONS.map(e => <button key={e} type="button" className={'chat-react-b' + (cur === e ? ' on' : '')} aria-label={e}
        onClick={() => { close(); react(m.id, e).catch(fail) }}>{e}</button>)}
    </div>
  })
}
