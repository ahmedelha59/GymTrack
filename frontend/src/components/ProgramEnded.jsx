// GymTrack: the followed programme reached its end date (lib/gt-programs.js endedProgram). It keeps
// looping until you choose: a month more, another programme, or stop following it.
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { Button } from './ui.jsx'
import { endedProgram, setEnd, unfollow, monthsAfter } from '../lib/gt-programs.js'
import { todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

export default function ProgramEnded() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const p = endedProgram(S, todayISO())
  if (!p) return null
  return <div className="card prog-ended">
    <div className="tt">{t('“{0}” has reached its end date', p.name)}</div>
    <p className="muted small">{t('It keeps running until you choose what comes next.')}</p>
    <div className="row prog-ended-btns">
      <Button size="sm" variant="tinted" onClick={() => update(s => { setEnd(s, p.id, monthsAfter(todayISO(), 1)) })}>{t('One more month')}</Button>
      <Button size="sm" variant="tinted" onClick={() => nav('/plan')}>{t('Change programme')}</Button>
      <Button size="sm" variant="ghost" onClick={() => update(s => { unfollow(s) })}>{t('Stop')}</Button>
    </div>
  </div>
}
