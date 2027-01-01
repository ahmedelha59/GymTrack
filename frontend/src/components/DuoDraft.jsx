// GymTrack: a session built together (docs/dev/GYMBROS_SOCIAL.md, step 2). The suggestion in the
// chat is a shared draft: both change its exercises until it is done (netlify/chat-core.mjs
// POST /api/chat/plan). With battle mode, each one's result lands on it when they finish
// (POST /api/chat/result) and the battle screen says who won (lib/battle.js).
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, Stepper } from './ui.jsx'
import Icon from './Icon.jsx'
import Glyph from './Glyph.jsx'
import { exercisePicker } from '../sheets.jsx'
import { useChat, savePlan, loadMessages, msgById } from '../lib/chat.js'
import { battleOf } from '../lib/battle.js'
import { pickedExerciseConfig } from '../lib/history.ts'
import { exName } from '../lib/wrapped-cards.js'
import { t } from '../lib/i18n.js'

export const ruleLabel = rule => (rule === 'max' ? t('Heaviest load per exercise') : rule === 'volume' ? t('Total volume') : t('Points, then volume'))

/** The ones in this session: who suggested it and who said yes. */
export const peopleOf = m => [m.uid, ...((m.data?.yes) || [])].filter((x, i, a) => x && a.indexOf(x) === i)

/** Can the exercises still change? Until the first result comes in. */
export const editable = m => ['open', 'accepted'].includes(m?.data?.status) && !Object.keys(m?.data?.results || {}).length

/* ---------------------------- the shared draft ---------------------------- */

export function planEditorSheet(m) {
  useUI.getState().openSheet(close => <PlanEditor id={m.id} c={m.c} close={close} />)
}

/** An exercise added to the draft as it is usually done: reps or a hold, per side for one arm or leg. */
function draftItem(id) {
  const c = pickedExerciseConfig(id, undefined, useStore.getState().S)
  return { id, sets: c.sets || 3, ...(c.mode === 'time' ? { sec: c.sec } : { reps: c.reps || 10 }), ...(c.mode ? { mode: c.mode } : {}), side: c.side === true }
}

function PlanEditor({ id, c, close }) {
  const live = useChat(s => (s.msgs[c] || []).find(x => x.id === id))
  const me = useChat(s => s.me)
  const toast = useUI(s => s.toast)
  const [plan, setPlan] = useState(() => live?.data?.plan || [])
  const [rev, setRev] = useState(live?.data?.rev || 0)
  const [busy, setBusy] = useState(false)
  // A change by the other one while I look: shown at once when I changed nothing yet.
  const dirty = JSON.stringify(plan) !== JSON.stringify(live?.data?.plan || [])
  useEffect(() => {
    if (!live) return
    if ((live.data?.rev || 0) !== rev && !dirty) { setPlan(live.data?.plan || []); setRev(live.data?.rev || 0) }
  }, [live?.data?.rev])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!live) return null
  const theirsNewer = (live.data?.rev || 0) !== rev
  const set = (i, patch) => setPlan(p => p.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const move = (i, d) => setPlan(p => { const q = [...p]; const j = i + d; if (j < 0 || j >= q.length) return p; [q[i], q[j]] = [q[j], q[i]]; return q })
  const add = () => { const picker = exercisePicker(ex => { picker.close(); setPlan(p => [...p, draftItem(ex.id)]) }, { title: t('Add an exercise') }) }
  const save = async () => {
    setBusy(true)
    try { const m = await savePlan(id, plan, rev); setRev(m?.data?.rev || rev + 1); setPlan(m?.data?.plan || plan); close() }
    catch (e) {
      if (e?.status === 409 && e.data?.code === 'stale') {
        const cur = e.data.message?.data || {}
        setPlan(cur.plan || []); setRev(cur.rev || 0)
        toast(t('Your gymbro changed it meanwhile: here is their version.'))
      } else toast(e?.data?.code === 'closed' ? t('This workout can no longer change.') : t('Could not save. Try again.'))
    } finally { setBusy(false) }
  }
  return <>
    <h3>{t('Build it together')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('Both of you can change the exercises until the workout is done. Each keeps their own weights.')}</p>
    {theirsNewer && dirty && <div className="duo-note row" style={{ gap: 8, alignItems: 'center' }}>
      <span className="grow">{t('Your gymbro just changed it.')}</span>
      <Button size="sm" variant="tinted" onClick={() => { setPlan(live.data?.plan || []); setRev(live.data?.rev || 0) }}>{t('See their version')}</Button>
    </div>}
    {live.data?.by && live.data.by !== me && !dirty && <div className="muted small" style={{ marginBottom: 8 }}>{t('Last changed by your gymbro.')}</div>}
    {!plan.length ? <div className="empty">{t('No exercises yet: add them together.')}</div>
      : <div className="list draft-list">{plan.map((x, i) => <div key={x.id + i} className="item draft-row">
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="tt">{exName(x.id, x.id)}</div>
          <div className="draft-steps">
            <Stepper value={x.sets || 3} min={1} max={10} decimal={false} onChange={v => set(i, { sets: v })} ariaLabel={t('Sets')} unit={t('sets')} />
            {x.sec ? <Stepper value={x.sec} min={5} max={600} step={5} decimal={false} onChange={v => set(i, { sec: v })} ariaLabel={t('Seconds')} unit="s" />
              : x.side ? <Stepper value={Math.round((x.reps || 20) / 2)} min={1} max={50} decimal={false} onChange={v => set(i, { reps: v * 2, repsMin: undefined })} ariaLabel={t('Reps') + ', ' + t('per side')} unit={t('reps')} />
              : <Stepper value={x.reps || 10} min={1} max={50} decimal={false} onChange={v => set(i, { reps: v, repsMin: undefined })} ariaLabel={t('Reps')} unit={t('reps')} />}
            {x.side && <span className="muted small">{t('per side')}</span>}
          </div>
        </div>
        <div className="draft-moves">
          <button type="button" className="iconbtn" aria-label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevronUp" /></button>
          <button type="button" className="iconbtn" aria-label={t('Move down')} disabled={i === plan.length - 1} onClick={() => move(i, 1)}><Icon name="chevronDown" /></button>
          <button type="button" className="iconbtn" aria-label={t('Remove')} onClick={() => setPlan(p => p.filter((_, j) => j !== i))}><Icon name="trash" /></button>
        </div>
      </div>)}</div>}
    <Button variant="tinted" icon="plus" onClick={add} style={{ marginTop: 10 }}>{t('Add an exercise')}</Button>
    <div className="duo-actions news-actions" style={{ marginTop: 14 }}>
      <Button variant="primary" disabled={busy || !dirty} onClick={save}>{t('Save')}</Button>
    </div>
  </>
}

/* ------------------------------- the battle ------------------------------- */

/** The line on the suggestion's card: the rule, then who finished, then the winner. */
export function BattleLine({ m, members, me, nameOf }) {
  const d = m.data || {}
  if (!d.battle) return null
  const results = d.results || {}
  const them = peopleOf(m).find(x => x !== me)
  const name = them ? nameOf(members, them, me) : ''
  let line = ''
  if (results[me] && results[them]) {
    const b = battleOf(results[me], results[them], d.battle.rule)
    line = b.winner === 'me' ? t('You won the battle') : b.winner === 'them' ? t('{0} won the battle', name) : t('A draw')
  } else if (results[me]) line = t('Waiting for {0} to finish', name)
  else if (results[them]) line = t('{0} has finished: your turn', name)
  return <div className="battle-line">
    <div className="battle-tag"><Icon name="flame" /> {t('Battle')} · {ruleLabel(d.battle.rule)}</div>
    {line && <div className="tt">{line}</div>}
    {(results[me] || results[them]) && <Button size="sm" variant="tinted" onClick={() => battleSheet(m.c, m.id)}>{t('See the battle')}</Button>}
  </div>
}

export function battleSheet(c, id) {
  useUI.getState().openSheet(close => <Battle c={c} id={id} close={close} />)
}

const best = (x, unit) => (!x ? '–' : x.w ? `${x.w} ${unit} × ${x.r}` : t('{0} reps', String(x.r)))

function Battle({ c, id }) {
  const m = useChat(s => (s.msgs[c] || []).find(x => x.id === id)) || msgById(id)
  const me = useChat(s => s.me)
  const conv = useChat(s => (s.convs || []).find(x => x.id === c))
  useEffect(() => { if (!m) loadMessages(c).catch(() => {}) }, [m, c])
  if (!m) return <div className="empty">{t('Loading…')}</div>
  const d = m.data || {}
  const them = peopleOf(m).find(x => x !== me)
  const name = (conv?.members || []).find(x => x.id === them)?.name || ''
  const mine = d.results?.[me], theirs = d.results?.[them]
  const rule = d.battle?.rule || 'both'
  const b = battleOf(mine, theirs, rule)
  const both = !!(mine && theirs)
  const head = !both ? (mine ? t('Waiting for {0} to finish', name) : t('{0} has finished: your turn', name))
    : b.winner === 'me' ? t('You won the battle') : b.winner === 'them' ? t('{0} won the battle', name) : t('A draw')
  const kg = 'kg'
  return <>
    <div className="battle-head">
      {both && b.winner !== 'draw' && <Glyph icon="trophy" emoji="🏆" />}
      <h3 style={{ margin: 0 }}>{head}</h3>
      <div className="muted small">{d.title} · {ruleLabel(rule)}</div>
    </div>
    <div className="battle-score">
      <div><div className="muted small">{t('You')}</div><div className="battle-n">{b.points.me}</div></div>
      <div className="muted">{t('points')}</div>
      <div><div className="muted small">{name}</div><div className="battle-n">{b.points.them}</div></div>
    </div>
    <div className="battle-totals">
      <div className={b.vol.me > b.vol.them ? 'on' : ''}><span className="muted small">{t('Volume')}</span> {b.vol.me.toLocaleString()} {kg}</div>
      <div className={b.vol.them > b.vol.me ? 'on' : ''}><span className="muted small">{t('Volume')}</span> {b.vol.them.toLocaleString()} {kg}</div>
      <div><span className="muted small">{t('Sets')}</span> {b.sets.me}</div>
      <div><span className="muted small">{t('Sets')}</span> {b.sets.them}</div>
    </div>
    <div className="sect-h">{t('Exercise by exercise')}</div>
    <div className="list">{b.rows.map(r => <div key={r.id} className="item battle-row">
      <div className="tt grow">{exName(r.id, r.id)}</div>
      <div className={'battle-cell' + (r.win === 'me' ? ' on' : '')}>{best(r.me, mine?.unit || kg)}</div>
      <div className={'battle-cell' + (r.win === 'them' ? ' on' : '')}>{best(r.them, theirs?.unit || kg)}</div>
    </div>)}</div>
    {!b.rows.length && <div className="empty">{t('No sets yet.')}</div>}
  </>
}
