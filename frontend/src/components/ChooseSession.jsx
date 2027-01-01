// GymTrack: choose the session of a day (the mock-up of 2027-01-01). Choosing is not starting: the
// day holds it, Start begins it. My programme's sessions come first, older routines are folded away
// (lib/day-view.ts choices), and two sessions in a day is a switch, never an accident.
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, Switch } from './ui.jsx'
import Icon from './Icon.jsx'
import { startFlow } from '../sheets.jsx'
import { choices, chooseDay, lastDone, projectDay, suggestedFor } from '../lib/day-view.ts'
import { setDayPick } from '../lib/day-pick.ts'
import { deriveSessionName } from '../lib/session-merge.js'
import { glyphOf } from '../lib/glyphs.js'
import { fmtDate, exCount, todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

/** Opens the choice for a day; `ids` are ticked first, else what the day holds. */
export const chooseSessionSheet = (iso = todayISO(), ids = null) =>
  useUI.getState().openSheet(close => <Choose iso={iso} start={ids} close={close} />)

/** Writes a choice and says it, with Undo. */
export function putDay(iso, ids) {
  const { update } = useStore.getState()
  let was
  update(s => { was = chooseDay(s, iso, ids) })
  const S = useStore.getState().S
  const names = ids.map(id => S.routines.find(r => r.id === id)?.name).filter(Boolean)
  const day = iso === todayISO() ? t('Today') : fmtDate(iso, true)
  useUI.getState().toast(names.length ? t('{0} planned for {1}', deriveSessionName(names), day) : t('{0} set to rest', day),
    { action: t('Undo'), onAction: () => update(s => setDayPick(s, iso, was)) })
}

function Choose({ iso, start, close }) {
  const S = useStore(s => s.S)
  const today = todayISO()
  const { programme, main, others } = choices(S)
  const [ids, setIds] = useState(() => start || projectDay(S, iso, today))
  const [two, setTwo] = useState(ids.length > 1)
  const [open, setOpen] = useState(() => others.some(r => ids.includes(r.id)))
  const best = suggestedFor(S, iso, today)
  // With two sessions the third tick takes the place of the first one.
  const tap = id => setIds(l => (!two ? [id] : l.includes(id) ? l.filter(x => x !== id) : [...l, id].slice(-2)))
  const flip = on => { setTwo(on); if (!on) setIds(l => l.slice(0, 1)) }
  const row = r => {
    const at = ids.indexOf(r.id), d = lastDone(S, r)
    return <button key={r.id} type="button" className={'cs-row' + (at >= 0 ? ' on' : '')} aria-pressed={at >= 0} onClick={() => tap(r.id)}>
      <Icon name={glyphOf(r.emoji)} />
      <span className="cs-t"><span className="cs-n">{r.name}</span>
        <span className="cs-s">{[exCount((r.ex || []).length), d && t('last done {0}', d === today ? t('Today').toLowerCase() : fmtDate(d))].filter(Boolean).join(' · ')}</span></span>
      {best.includes(r.id) && <span className="cs-best">{t('Recommended')}</span>}
      <span className="cs-tick" aria-hidden="true">{at < 0 ? '' : two ? at + 1 : <Icon name="check" />}</span>
    </button>
  }
  const names = ids.map(id => S.routines.find(r => r.id === id)?.name).filter(Boolean)
  return <>
    <h3 style={{ marginBottom: 2 }}>{t('Choose your workout')}</h3>
    <div className="muted small">{iso === today ? t('For today') : t('For {0}', fmtDate(iso, true))}</div>
    {main.length > 0 && <>
      <h4 className="sec">{programme ? t('Your programme') : t('Your routines')}</h4>
      <div className="list cs-list">{main.map(row)}</div>
    </>}
    {others.length > 0 && <>
      <button type="button" className="cs-fold" aria-expanded={open} onClick={() => setOpen(o => !o)}>{t('Other routines')} ({others.length})<Icon name={open ? 'chevronDown' : 'chevronRight'} /></button>
      {open && <div className="list cs-list">{others.map(row)}</div>}
    </>}
    <div className="list cs-list cs-more">
      {main.length + others.length > 1 && <div className="cs-row">
        <span className="cs-t"><span className="cs-n">{t('Do two workouts')}</span><span className="cs-s">{t('One after the other, the same day')}</span></span>
        <Switch checked={two} onChange={flip} aria-label={t('Do two workouts')} />
      </div>}
      {iso === today && <button type="button" className="cs-row" onClick={() => { close(); startFlow([]) }}>
        <Icon name="shuffle" /><span className="cs-t"><span className="cs-n">{t('Freestyle workout (pick as you go)')}</span></span><Icon name="chevronRight" className="chev" />
      </button>}
    </div>
    <div className="cs-foot"><Button variant="primary" onClick={() => { close(); putDay(iso, ids) }}>
      {names.length ? t('Choose {0}', deriveSessionName(names)) : t('Set as a rest day')}</Button></div>
  </>
}
