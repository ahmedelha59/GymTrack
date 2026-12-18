import CardHead from './CardHead.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import { t, getLang } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.ts'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { weekSummary, summaryText } from '../lib/week-summary.ts'
import { exName } from '../lib/wrapped-cards.js'

// GymTrack: the last seven days in one card (sessions, average fatigue, food), and the whole week
// as a text to copy or share with the coach (lib/week-summary.ts).
const toast = msg => useUI.getState().toast(msg)
const dayName = iso => new Date(iso + 'T12:00:00').toLocaleDateString(getLang(), { weekday: 'short', day: 'numeric', month: 'short' })

const textOf = st => summaryText(weekSummary(st, todayISO()), {
  t, unit: st.unit || 'kg', dayName,
  nameOf: id => exName(id, (st.customEx || []).find(x => x.id === id)?.name || id),
})

export function WeekCard({ S }) {
  const sum = weekSummary(S, todayISO())
  if (!sum.sessions.length && !sum.food) return null
  const bits = [t('{0} sessions', sum.sessions.length)]
  if (sum.fatigueAvg != null) bits.push(t('average fatigue {0}/5', fmtNum(sum.fatigueAvg)))
  if (sum.food) bits.push(fmtNum(sum.food.kcalAvg) + ' kcal')
  return <div className="card tap-host week-card" data-tour="home-week">
    <CardHead icon="calendar" tint="var(--indigo)" title={t('My week')} sub={bits.join(' · ')}
      open={{ onClick: weekSheet, haspopup: 'dialog' }} action={<Icon name="chevronRight" className="chev" />} />
  </div>
}

function WeekSheet() {
  const st = useStore(s => s.S)
  const text = textOf(st)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast(t('Copied. Paste it to the coach.')) }
    catch { toast(t('Could not copy')) }
  }
  const share = async () => {
    try { await navigator.share({ title: t('My week'), text }) } catch { /* closed */ }
  }
  return <>
    <h3>{t('My week')}</h3>
    <div className="small dim" style={{ marginBottom: 8 }}>{t('The coach already sees all of this when you ask it something. Copy it to keep it, or to send it elsewhere.')}</div>
    <pre className="week-text">{text}</pre>
    <div className="row" style={{ gap: 8, marginTop: 10 }}>
      <Button variant="primary" icon="copy" onClick={copy}>{t('Copy')}</Button>
      {typeof navigator !== 'undefined' && navigator.share && <Button variant="tinted" icon="share" onClick={share}>{t('Share')}</Button>}
    </div>
  </>
}

export const weekSheet = () => useUI.getState().openSheet(() => <WeekSheet />)
