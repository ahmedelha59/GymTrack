// GymTrack: machines by brand (lib/machines.ts, docs/dev/MACHINES.md): a machine's own sheet, the
// "Which machine?" list of an exercise, the rows a search adds, and a machine typed by hand.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { nameIn } from '../lib/a11y-name.js'
import { exerciseNameText, fmtDate, fmtWeight, fmtNum } from '../lib/format.ts'
import { EXIDX } from '../lib/exercises.ts'
import { exView } from '../lib/ex-unit.js'
import { buildSessionEntry, plannedConfigOf } from '../lib/session-start.js'
import { hasCompletedWork } from '../lib/workout-model.ts'
import {
  loadMachines, machinesNow, searchMachines, namesBrand, machinesFor, machineOf, withMachine, lastOnMachine, labelParts, machineLabel, myBrands, myMachines,
} from '../lib/machines.ts'
import MachineDiagram from './MachineDiagram.jsx'
import Icon from './Icon.jsx'
import { Button, Row, TextField } from './ui.jsx'
import { openExternal } from './CustomMedia.jsx'
import { useSheetKeyboard } from '../lib/use-sheet-keyboard.js'
import { addToRoutineSheet, exercisePicker } from '../sheets.jsx'
import './machines.css'

// Sold and shown by a shop: the maker has no page of its own we could read.
const SHOP = new Set(['Body-Solid'])
export const exOf = (S, id) => EXIDX[id] || (S.customEx || []).find(e => e?.id === id) || null
export const exName = id => exerciseNameText(EXIDX[id])
const openSheet = f => useUI.getState().openSheet(f)

/** The list, or null while it is on its way. `on` false asks for nothing yet. */
export function useMachines(on = true) {
  const [list, setList] = useState(machinesNow)
  useEffect(() => {
    if (!on || list) return
    let live = true
    loadMachines().then(l => { if (live) setList(l) }, () => {})
    return () => { live = false }
  }, [on, list])
  return list
}

/**
 * Do an exercise on a machine from now on ('' for none in particular). In a running workout the
 * rows not started yet are built again from that machine's own last session.
 */
export function setMachine(exId, label) {
  const { update } = useStore.getState()
  update(s => { s.exGym = withMachine(s, exId, label) })
  const st = useStore.getState().S
  const A = st.active
  if (!A || A.editingWorkoutId) return
  const built = new Map()
  ;(A.entries || []).forEach((en, i) => {
    if (en.id !== exId || (en.sets || []).some(hasCompletedWork)) return
    const routine = en.rid ? st.routines.find(r => r.id === en.rid) : null
    built.set(i, buildSessionEntry(st, exId, plannedConfigOf(en), routine, en))
  })
  if (built.size) update(s => { for (const [i, b] of built) if (s.active?.entries?.[i]?.id === exId) Object.assign(s.active.entries[i], b) }, true)
}

export const lastText = (st, exId, label) => {
  const v = exView(st, exId)
  const l = lastOnMachine(v, exId, label)
  return l ? { d: l.d, text: (l.w > 0 ? fmtWeight(l.w, v.unit) + ' × ' : '') + fmtNum(l.r) + (l.w > 0 ? '' : ' ' + t('reps')) } : null
}

function LastOn({ exId, label }) {
  const st = useStore(s => s.S)
  const last = lastText(st, exId, label)
  return <div className="mch-last">{last
    ? <><span>{t('Last time on this machine')} · {fmtDate(last.d)}</span><b>{last.text}</b></>
    : <><b style={{ fontSize: 'inherit' }}>{t('First time on this machine')}</b><span>{t('Your weights from another machine stay separate.')}</span></>}
  </div>
}

function MachineSheet({ m, onPick, close }) {
  const [exId, setExId] = useState(m.ex[0])
  const add = () => {
    if (onPick) { close(); onPick(m, exId); return }
    addToRoutineSheet(EXIDX[exId], { before: () => setMachine(exId, m.label) })
  }
  return <>
    <h3>{m.n}</h3>
    <p className="small dim" style={{ margin: '2px 0 0' }}>{[m.b, m.s].filter(Boolean).join(' · ')}</p>
    <div className="mch-fig"><MachineDiagram kind={m.d} load={m.load} /></div>
    {m.ex.length > 1 ? <>
      <h4 className="sec">{t('Exercise on this machine')}</h4>
      <div className="chips" style={{ flexWrap: 'wrap', margin: '0 0 4px' }}>{m.ex.map(id =>
        <button key={id} type="button" className={'chip ' + exerciseNameClass(EXIDX[id]) + (id === exId ? ' on' : '')} aria-pressed={id === exId} onClick={() => setExId(id)}>{exerciseNameFor(EXIDX[id])}</button>)}</div>
    </> : <p className={exerciseNameClass(EXIDX[exId])} style={{ margin: 0 }}>{exerciseNameFor(EXIDX[exId])}</p>}
    <LastOn exId={exId} label={m.label} />
    <Button variant="primary" icon="plus" onClick={add}>{onPick ? t('Choose') : t('Add to my plan')}</Button>
    <Button icon="camera" style={{ marginTop: 8 }} onClick={() => openExternal(m.url)}>{SHOP.has(m.b) ? t('See the photo') : t('See the official photo')}</Button>
  </>
}
export const machineSheet = (m, opts = {}) => openSheet(close => <MachineSheet m={m} onPick={opts.onPick} close={close} />)

/** One machine in a list: its name opens it, the plus picks it (or opens it, with a choice to make). */
export function MachineRow({ m, sub, onPick }) {
  const pick = () => (onPick && m.ex.length === 1 ? onPick(m, m.ex[0]) : onPick || m.ex.length > 1 ? machineSheet(m, { onPick })
    : addToRoutineSheet(EXIDX[m.ex[0]], { before: () => setMachine(m.ex[0], m.label) }))
  return <div className="item tap-host">
    <span className="mch-th"><MachineDiagram kind={m.d} load={m.load} /></span>
    <button type="button" className="grow item-open tap-main" aria-haspopup="dialog" onClick={() => machineSheet(m, { onPick })}>
      <span className="tt">{m.n}</span><span className="ss">{sub || [m.b, m.s].filter(Boolean).join(' · ')}</span></button>
    <button type="button" className="iconbtn lib-add" aria-label={nameIn(m.n, onPick ? t('Choose') : t('Add to my plan'))} onClick={pick}><Icon name="plus" /></button>
  </div>
}

/** What a search that names a maker finds, above the exercises: three rows, then the rest on tap. */
export function MachineHits({ q, onPick }) {
  const st = useStore(s => s.S)
  const list = useMachines(q.trim().length > 3)
  const [all, setAll] = useState(false)
  useEffect(() => setAll(false), [q])
  if (!list || !namesBrand(list, q)) return null
  const hits = searchMachines(list, q, { mine: myBrands(st), used: myMachines(st).map(m => m.label), names: exName })
  if (!hits.length) return null
  const shown = hits.slice(0, all ? 60 : 3)
  return <div className="mch-hits">
    <h4 className="sec">{t('Machines')}</h4>
    <div className="list">{shown.map(m => <MachineRow key={m.label} m={m} onPick={onPick} />)}</div>
    {hits.length > shown.length && !all && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>{t('Show all')} ({fmtNum(hits.length)})</Button>}
    <h4 className="sec">{t('Exercises')}</h4>
  </div>
}

/** The way into the machine lists from the Exercises screen. */
export function MachinesEntry() {
  const nav = useNavigate()
  const mine = myBrands(useStore(s => s.S))
  const names = [...mine, 'Technogym', 'Hammer Strength', 'Life Fitness', 'Matrix'].filter((b, i, a) => a.indexOf(b) === i).slice(0, 4)
  return <div className="sect-b" style={{ marginBottom: 10 }}>
    <Row icon="machine" iconTint="var(--acc)" title={t('Machines by brand')} subtitle={names.join(', ') + '…'} accessory="chevron" onClick={() => nav('/machines')} /></div>
}

/* A machine no list has: its brand and name as written on it, and the exercise it is for. */
function OwnMachine({ exId: given, brand = '', onDone, close }) {
  const [b, setB] = useState(brand), [n, setN] = useState(''), [exId, setExId] = useState(given || null)
  const ref = useRef(null)
  const onFocus = useSheetKeyboard(ref)
  const label = machineLabel(b, n)
  const pick = () => { const p = exercisePicker(ex => { p.close(); setExId(ex.id) }, { title: t('Exercise on this machine'), actionIcon: 'check' }) }
  const ex = exId && exOf(useStore.getState().S, exId)
  const save = () => {
    close()
    if (onDone) { onDone(label); return }
    addToRoutineSheet(ex, { before: () => setMachine(exId, label) })
  }
  return <>
    <h3>{t('My machine is not listed')}</h3>
    <label className="small dim" htmlFor="own-m-b">{t('Brand')}</label>
    <TextField id="own-m-b" ref={ref} value={b} maxLength={30} onFocus={onFocus} onChange={e => setB(e.target.value)} />
    <label className="small dim" htmlFor="own-m-n" style={{ display: 'block', marginTop: 10 }}>{t('Name on the machine')}</label>
    <TextField id="own-m-n" value={n} maxLength={50} onChange={e => setN(e.target.value)} />
    {!given && <button type="button" className="mch-line" style={{ marginTop: 12 }} onClick={pick}>
      <span><small>{t('Exercise on this machine')}</small><b className={ex ? exerciseNameClass(ex) : ''}>{ex ? exerciseNameFor(ex) : t('Choose')}</b></span><Icon name="chevronRight" className="chev" /></button>}
    <Button variant="primary" style={{ marginTop: 12 }} disabled={!n.trim() || !ex} onClick={save}>{given ? t('Save') : t('Add to my plan')}</Button>
  </>
}
export const ownMachineSheet = (opts = {}) => openSheet(close => <OwnMachine {...opts} close={close} />)

/* "Which machine?" for one exercise: the ones you have used, your brands, then the others. */
function ChooseMachine({ ex, close }) {
  const st = useStore(s => s.S)
  const list = useMachines()
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(20)
  const ref = useRef(null)
  const onFocus = useSheetKeyboard(ref)
  const now = machineOf(st, ex.id)
  const choose = label => { setMachine(ex.id, label); close() }
  const used = myMachines(st).filter(m => m.exId === ex.id)
  const isUsed = l => used.some(u => u.label === l)
  const base = list ? machinesFor(list, ex.id, myBrands(st)).filter(m => !isUsed(m.label)) : []
  const rows = q.trim() ? searchMachines(base, q, { mine: myBrands(st), used: myMachines(st).map(m => m.label), names: exName }) : base
  const row = (label, m) => {
    const p = labelParts(label), last = lastText(st, ex.id, label), on = label === now
    return <button key={label} type="button" className="item" aria-pressed={on} onClick={() => choose(label)}>
      <span className="mch-th">{m ? <MachineDiagram kind={m.d} load={m.load} /> : <Icon name="machine" />}</span>
      <span className="grow" style={{ textAlign: 'start' }}><span className="tt">{p.name}</span><span className="ss" style={{ display: 'block' }}>{p.from}</span></span>
      {last && <span className="tag nocap">{last.text}</span>}
      {on && <Icon name="check" style={{ color: 'var(--acc-ink)' }} />}
    </button>
  }
  return <>
    <h3>{t('Which machine?')}</h3>
    <p className="small dim" style={{ margin: '2px 0 10px' }}><b className={exerciseNameClass(ex)}>{exerciseNameFor(ex)}</b><br />{t('Your weights from another machine stay separate.')}</p>
    <div className="picker-search"><div className={'search' + (q ? ' has-clear' : '')}><Icon name="magnifier" />
      <input ref={ref} className="input" value={q} onFocus={onFocus} placeholder={t('Brand or name on the machine')} aria-label={t('Brand or name on the machine')} onChange={e => { setQ(e.target.value); setShown(20) }} />
      {q && <button type="button" className="clear" onClick={() => setQ('')} aria-label={t('Clear')}><Icon name="xmark" /></button>}</div></div>
    <div className="list" style={{ marginTop: 10 }}>
      {!q.trim() && used.map(u => row(u.label, list?.find(m => m.label === u.label)))}
      {rows.slice(0, shown).map(m => row(m.label, m))}
      <button type="button" className="item" onClick={() => ownMachineSheet({ exId: ex.id, onDone: choose })}>
        <span className="mch-th"><Icon name="plus" /></span><span className="grow tt" style={{ textAlign: 'start' }}>{t('My machine is not listed')}</span></button>
      {now && <button type="button" className="item" onClick={() => choose('')}>
        <span className="mch-th"><Icon name="xmark" /></span><span className="grow tt" style={{ textAlign: 'start' }}>{t('No particular machine')}</span></button>}
    </div>
    {rows.length > shown && <Button style={{ marginTop: 8 }} onClick={() => setShown(s => s + 40)}>{t('Show more')}</Button>}
  </>
}
export const chooseMachineSheet = ex => openSheet(close => <ChooseMachine ex={ex} close={close} />)

/** The machine an exercise is done on, one tap from another one (the workout card, its sheet). */
export function MachineLine({ ex }) {
  const st = useStore(s => s.S)
  const label = machineOf(st, ex.id)
  if (!label) return null
  const p = labelParts(label)
  return <button type="button" className="mch-line" aria-haspopup="dialog" onClick={() => chooseMachineSheet(ex)}>
    <span><small>{p.from || t('Machine')}</small><b>{p.name}</b></span><em>{t('Change')}</em></button>
}
