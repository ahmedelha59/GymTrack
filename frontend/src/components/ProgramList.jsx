// GymTrack: the Programme tab's list of programmes (docs/dev/PROGRAMMES_GYMTRACK.md), and the sheet
// that makes a new one (a type, a name, an end date). The routines in no programme (the ones made
// before, the Olympia ones) are listed under it as they always were.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { progsOf, cycleOf, makeProgram, createProgram, monthsAfter, isFollowed } from '../lib/gt-programs.js'
import { REST } from '../lib/rotation.js'
import { fmtDate, todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

/** A type's name and what it starts with, translated here so the strings checker sees them. */
export function typeCopy(type) {
  switch (type) {
    // Gym names, said the same in every language, like HYROX.
    case 'ul': return { name: 'Upper / Lower', about: t('Upper, Lower, Rest, in a loop.') }
    case 'ppl': return { name: 'Push / Pull / Legs', about: t('Push, Pull, Legs, Rest, in a loop.') }
    case 'split': return { name: t('Split'), about: t('One muscle group a day: Chest, Back, Arms, Legs.') }
    case 'full': return { name: t('Full Body'), about: t('The whole body each session. You make the routines.') }
    case 'hyrox': return { name: t('HYROX'), about: t('Running and stations. You make the routines.') }
    default: return { name: t('Custom'), about: t('A blank page, for anything else.') }
  }
}
// A split's routines are named in the reader's language (Pectoraux, Dos…). Upper, Lower, Push,
// Pull and Legs stay as they are said in the gym, in every language.
const ROUTINE_NAME = { Legs: () => t('Legs'), Chest: () => t('Chest'), Back: () => { const v = t('Back muscles'); return v === 'Back muscles' ? 'Back' : v }, Arms: () => t('Arms') }
export const trName = x => (ROUTINE_NAME[x] ? ROUTINE_NAME[x]() : x)

function NewProgram({ close }) {
  const nav = useNavigate()
  const update = useStore(s => s.update)
  const [type, setType] = useState('ul')
  const [name, setName] = useState('')
  const [end, setEnd] = useState(monthsAfter(todayISO(), 6))
  const make = () => {
    const made = makeProgram(type, { name: name.trim() || typeCopy(type).name, end, tr: type === 'split' ? trName : x => x })
    update(s => { createProgram(s, made) })
    close()
    nav('/plan/p/' + made.prog.id)
  }
  return <div className="newprog">
    <h3>{t('New programme')}</h3>
    <div className="list menu-list newprog-types" role="radiogroup" aria-label={t('Type')}>
      {['ul', 'ppl', 'split', 'full', 'hyrox', 'custom'].map(k => {
        const c = typeCopy(k)
        return <div key={k} role="radio" aria-checked={type === k} className={'item menu-item' + (type === k ? ' accent' : '')} {...tappable(() => setType(k))}>
          <div className="grow"><div className="tt">{c.name}</div><div className="ss">{c.about}</div></div>
          <span className={'menu-on' + (type === k ? ' is-on' : '')}><Icon name="check" /></span>
        </div>
      })}
    </div>
    <label className="newprog-field"><span className="muted small">{t('Name')}</span>
      <input className="input" value={name} maxLength={60} placeholder={typeCopy(type).name} onChange={e => setName(e.target.value)} /></label>
    <label className="newprog-field"><span className="muted small">{t('End date')}</span>
      <input className="input" type="date" value={end} min={todayISO()} onChange={e => setEnd(e.target.value)} /></label>
    <div className="news-actions">
      <Button variant="primary" onClick={make}>{t('Create the programme')}</Button>
      <Button variant="ghost" onClick={close}>{t('Cancel')}</Button>
    </div>
  </div>
}
export const newProgramSheet = () => useUI.getState().openSheet(close => <NewProgram close={close} />)

export default function ProgramList({ S }) {
  const nav = useNavigate()
  const list = progsOf(S)
  return <>
    <div className="row between plan-sec-h plan-routines-bar">
      <span />
      <Button size="sm" variant="tinted" icon="plus" data-tour="plan-new" onClick={newProgramSheet}>{t('New programme')}</Button>
    </div>
    {list.length ? <div className="list routine-list plan-programs">{list.map(p => {
      const cyc = cycleOf(S, p)
      const days = cyc.filter(x => x !== REST).length
      const sub = [p.name !== typeCopy(p.type).name && typeCopy(p.type).name, days === 1 ? t('1 session') : t('{0} sessions', String(days)), p.end ? t('until {0}', fmtDate(p.end, false, true)) : null].filter(Boolean).join(' · ')
      return <div key={p.id} className="item plan-routine" {...tappable(() => nav('/plan/p/' + p.id))}>
        <span className="lrow-i"><Icon name="calendar" /></span>
        <div className="grow"><div className="tt">{p.name}{isFollowed(S, p.id) && <span className="tag acc prog-on">{t('Followed')}</span>}</div><div className="ss">{sub}</div></div>
        <Icon name="chevronRight" className="chev" />
      </div>
    })}</div>
      : <div className="card newprog-empty">
        <div className="tt">{t('No programme yet')}</div>
        <p className="muted small">{t('Pick a type (Upper / Lower, Push / Pull / Legs, Split…), an end date, then fill each routine with your exercises.')}</p>
      </div>}
  </>
}
