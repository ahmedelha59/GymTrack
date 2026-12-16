import { useEffect, useRef, useState } from 'react'
import { TextArea } from './ui.jsx'
import { t } from '../lib/i18n.js'
import { useStore } from '../store/useStore.js'
import { stampWorkout } from '../lib/sync-merge.ts'
import { NOTE_MAX } from '../lib/history.ts'
import { FATIGUE_LEVELS } from '../lib/week-summary.ts'

// GymTrack: at the end of a workout, how it left you (1 fresh to 5 drained) and a note about it,
// written onto the saved workout. A 5 tells progression a miss that day says more about you than
// the weight (lib/progression.ts), and both go to the coach and the week's summary.
const LABEL = { 1: () => t('Fresh'), 2: () => t('Fine'), 3: () => t('OK'), 4: () => t('Tired'), 5: () => t('Drained') }

const saveTo = (w, patch) => useStore.getState().update(s => {
  const rec = (s.workouts || []).find(x => x.id === w.id)
  if (!rec) return
  let changed = false
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === '') { if (k in rec) { delete rec[k]; changed = true } }
    else if (rec[k] !== v) { rec[k] = v; changed = true }
  }
  if (changed) stampWorkout(rec)
})

export function SessionFeel({ w }) {
  const saved = useStore(s => (s.S.workouts || []).find(x => x.id === w.id))
  const [note, setNote] = useState(saved?.note || '')
  const latest = useRef(note)
  latest.current = note
  const commit = () => saveTo(w, { note: latest.current.trim().slice(0, NOTE_MAX) })
  // Closing the sheet with the note still focused never blurs it: write it on the way out too.
  useEffect(() => () => commit(), []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!saved) return null
  const level = saved.fatigue
  return <div className="session-feel" style={{ textAlign: 'start', margin: '4px 0 14px' }}>
    <h4 className="sec">{t('How did this session leave you?')}</h4>
    <div className="feel-row" role="group" aria-label={t('Fatigue')}>
      {FATIGUE_LEVELS.map(n => <button key={n} type="button" className={'chip feel-chip' + (level === n ? ' on' : '')} aria-pressed={level === n}
        onClick={() => saveTo(w, { fatigue: level === n ? null : n })}>
        <span className="feel-n">{n}</span><span className="feel-l">{LABEL[n]()}</span>
      </button>)}
    </div>
    {level === 5 && <div className="small dim" style={{ marginTop: 6 }}>{t('Noted. A missed rep today will not count against your progression.')}</div>}
    <TextArea rows={2} value={note} maxLength={NOTE_MAX} placeholder={t('Session note: slept badly, shoulder pulling, felt strong…')}
      aria-label={t('Session note')} onChange={e => setNote(e.target.value)} onBlur={commit} style={{ marginTop: 10, width: '100%' }} />
  </div>
}
