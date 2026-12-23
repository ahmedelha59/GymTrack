// GymTrack: one programme's page (docs/dev/PROGRAMMES_GYMTRACK.md), at /plan/p/:id. Its cycle of
// routines and rest days, which loops until the end date; follow it, add a routine or a rest
// day, move, repeat or take one out, copy a routine to another programme.
import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import Icon from '../components/Icon.jsx'
import { Button, TextField } from '../components/ui.jsx'
import { menuSheet, confirmSheet } from '../sheets.jsx'
import { tappable, useSheetKeyboard } from '../lib/use-sheet-keyboard.js'
import { typeCopy } from '../components/ProgramList.jsx'
import { pickProgram } from '../components/RoutineTransfer.jsx'
import { useListReorder } from '../lib/use-list-reorder.js'
import {
  progOf, progsOf, cycleOf, isFollowed, follow, unfollow, addRoutine, addRest, removeAt, repeatAt, moveAt, moveTo,
  copyRoutineTo, deleteProgram, renameProgram, setEnd,
} from '../lib/gt-programs.js'
import { REST } from '../lib/rotation.js'
import { exCount, fmtDate, todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

// A name asked in a sheet: a new routine's, or the programme's own.
function NameSheet({ title, initial = '', placeholder, onSave, close }) {
  const [name, setName] = useState(initial)
  const ref = useRef(null)
  const onFocus = useSheetKeyboard(ref)
  const ok = name.trim().length > 0
  const save = () => { if (ok) { close(); onSave(name.trim().slice(0, 60)) } }
  return <>
    <h3>{title}</h3>
    <TextField ref={ref} value={name} maxLength={60} placeholder={placeholder} autoFocus
      onFocus={onFocus} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save() }} />
    <div style={{ height: 14 }} />
    <Button variant="primary" disabled={!ok} onClick={save}>{t('Save')}</Button>
  </>
}
const nameSheet = opts => useUI.getState().openSheet(close => <NameSheet {...opts} close={close} />)

/* The cycle, in the order it runs. Hold a day (a routine or a rest) and drag it to its new place,
   the same gesture as everywhere else (lib/use-list-reorder.js); held and let go without moving,
   it opens the day's menu. A tap still opens the routine, ⋯ the menu. */
function CycleList({ cyc, byId, onOpen, onMenu, onMove }) {
  const r = useListReorder(cyc.length, onMove, i => onMenu(cyc[i], i))
  const seen = {}
  return <div className="list routine-list gtprog-cycle" ref={r.listRef}>{cyc.map((x, i) => {
    const rt = x === REST ? null : byId[x]
    seen[x] = (seen[x] || 0) + 1
    const key = x + '#' + seen[x]
    return <div key={key} data-reorder-row data-reorder-key={key} style={r.rowStyle(i)} {...r.press(i)}
      className={'item plan-routine gtprog-day' + (rt ? '' : ' gtprog-rest')}>
      <div className="gtprog-open" {...tappable(() => (rt ? onOpen(rt) : onMenu(x, i)))}>
        <span className="lrow-i"><Icon name={rt ? 'dumbbell' : 'moon'} /></span>
        <div className="grow"><div className="tt">{rt ? rt.name : t('Rest')}</div>
          <div className="ss">{t('Day {0}', String(i + 1))}{rt ? ' · ' + exCount(rt.ex.length) : ''}</div></div>
      </div>
      <button type="button" className="iconbtn" aria-label={t('Options for {0}', rt ? rt.name : t('Rest'))}
        onClick={() => onMenu(x, i)}><Icon name="more" /></button>
    </div>
  })}</div>
}

export default function GtProgram() {
  const nav = useNavigate()
  const { id } = useParams()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const toast = (m) => useUI.getState().toast(m)
  const p = progOf(S, id)
  if (!p) return <div className="narrow">
    <div className="hdr"><button className="iconbtn" data-back="/plan" onClick={() => nav('/plan')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div className="grow"><h1>{t('Programme')}</h1></div></div>
    <div className="empty">{t('This programme is gone.')}</div>
  </div>

  const cyc = cycleOf(S, p)
  const byId = Object.fromEntries((S.routines || []).map(r => [r.id, r]))
  const on = isFollowed(S, p.id)
  const others = progsOf(S).filter(x => x.id !== p.id)

  const rename = () => nameSheet({ title: t('Rename the programme'), initial: p.name, onSave: v => update(s => { renameProgram(s, p.id, v) }) })
  const newRoutine = () => nameSheet({ title: t('New routine'), placeholder: t('Like “Legs” or “Upper A”'), onSave: v => {
    let r = null
    update(s => { r = addRoutine(s, p.id, v) })
    if (r) nav('/plan/r/' + r.id)
  } })
  const copyTo = rid => menuSheet({
    title: t('Copy to…'),
    items: others.length
      ? others.map(o => ({ icon: 'calendar', label: o.name, sub: typeCopy(o.type).name, onClick: () => {
        update(s => { copyRoutineTo(s, rid, o.id) })
        toast(t('Copied to “{0}”.', o.name))
      } }))
      : [{ icon: 'plus', label: t('No other programme yet'), sub: t('Make one first from the Programme tab.'), disabled: true }],
  })
  const dayMenu = (x, i) => {
    const r = x === REST ? null : byId[x]
    menuSheet({
      title: r ? r.name : t('Rest'),
      items: [
        r && { icon: 'pencil', accent: true, label: t('Edit the exercises'), onClick: () => nav('/plan/r/' + r.id) },
        i > 0 && { icon: 'chevronUp', label: t('Move up'), onClick: () => update(s => { moveAt(s, p.id, i, -1) }) },
        i < cyc.length - 1 && { icon: 'chevronDown', label: t('Move down'), onClick: () => update(s => { moveAt(s, p.id, i, 1) }) },
        { icon: 'plus', label: t('Repeat at the end of the cycle'), onClick: () => update(s => { repeatAt(s, p.id, i) }) },
        r && others.length > 0 && { icon: 'swap', label: t('Move to a programme'), sub: t('It leaves “{0}”.', p.name), onClick: () => pickProgram(r.id, 'move') },
        r && { icon: 'copy', label: t('Copy to…'), sub: t('Another programme, with its exercises'), onClick: () => copyTo(r.id) },
        { icon: 'trash', danger: true, label: r && cyc.filter(y => y === x).length === 1 ? t('Delete this routine') : t('Take out of the cycle'),
          onClick: () => update(s => { removeAt(s, p.id, i) }) },
      ].filter(Boolean),
    })
  }
  const remove = () => confirmSheet({
    title: t('Delete “{0}”?', p.name),
    message: t('Its routines go with it. Your workouts stay in your history.'),
    confirmText: t('Delete'),
    danger: true,
    onConfirm: () => { update(s => { deleteProgram(s, p.id) }); nav('/plan') },
  })

  const n = cyc.filter(x => x !== REST).length
  return <div className="narrow gtprog">
    <div className="hdr">
      <button className="iconbtn" data-back="/plan" onClick={() => nav('/plan')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div className="grow gtprog-title"><h1 {...tappable(rename)}>{p.name}</h1>
        {p.name !== typeCopy(p.type).name && <div className="sub">{typeCopy(p.type).name}</div>}</div>
      <button className="iconbtn" onClick={rename} aria-label={t('Rename the programme')}><Icon name="pencil" /></button>
    </div>

    <div className="card gtprog-head">
      {on
        ? <div className="row between"><span className="tag acc">{t('Followed')}</span>
          <Button size="sm" variant="ghost" onClick={() => update(s => { unfollow(s) })}>{t('Stop following')}</Button></div>
        : <Button variant="primary" icon="play" disabled={!cyc.some(x => x !== REST)} onClick={() => { update(s => { follow(s, p.id) }); toast(t('“{0}” now drives your Today.', p.name)) }}>{t('Follow this programme')}</Button>}
      <label className="newprog-field"><span className="muted small">{t('End date')}</span>
        <input className="input" type="date" value={p.end || ''} min={todayISO()} onChange={e => update(s => { setEnd(s, p.id, e.target.value || null) })} /></label>
      <p className="muted small">{p.end ? t('The cycle loops until {0}.', fmtDate(p.end, true, true)) : t('The cycle loops with no end date.')}</p>
    </div>

    <h4 className="sec">{t('The cycle')}</h4>
    {cyc.length ? <CycleList cyc={cyc} byId={byId} onOpen={rt => nav('/plan/r/' + rt.id)} onMenu={dayMenu}
        onMove={(from, to) => update(s => { moveTo(s, p.id, from, to) })} />
      : <div className="card newprog-empty"><p className="muted small">{t('Empty for now. Add your routines and your rest days in the order you train them.')}</p></div>}
    <div className="row gtprog-add">
      <Button size="sm" variant="tinted" icon="plus" onClick={newRoutine}>{t('New routine')}</Button>
      <Button size="sm" variant="tinted" icon="plus" onClick={() => update(s => { addRest(s, p.id) })}>{t('Rest day')}</Button>
    </div>
    <p className="sect-f">{n ? t('Tap a routine to put its exercises in. ⋯ moves it, repeats it, copies it to another programme or takes it out.') : ''}</p>

    <button type="button" className="gtprog-del" onClick={remove}>{t('Delete the programme')}</button>
  </div>
}
