// GymTrack: the sessions planned with gymbros (an accepted proposal in the chat, lib/chat.js), on
// Home. Today's one starts here: my session, with the invitation sent to the gymbro.
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { duoStartSheet } from './DuoStart.jsx'
import { startBuiltSession } from '../sheets.jsx'
import { useChat } from '../lib/chat.js'
import { battleSheet } from './DuoDraft.jsx'
import { ownPlan } from '../lib/duo-plan.ts'
import { exerciseOf } from '../lib/exercises.ts'
import { fmtDate, todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

/** The ones still to come (today included), soonest first. */
export function upcoming(sessions, today) {
  return (sessions || []).filter(s => s.date >= today).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1))
}

export default function PlannedTogether() {
  const nav = useNavigate()
  const sessions = useChat(s => s.sessions)
  const active = useStore(s => s.S.active)
  const me = useChat(s => s.me)
  const today = todayISO()
  const list = upcoming(sessions, today).slice(0, 3)
  if (!list.length) return null
  const start = s => {
    const plan = (s.plan || []).filter(c => exerciseOf(c.id))
    if (!plan.length) { useUI.getState().toast(t('None of these exercises are in your library.')); return }
    const to = s.with?.[0]
    const extra = { duo: { pid: s.id, ...(s.battle ? { battle: s.battle.rule } : {}) } }
    const go = () => {
      const { cfgs, rid } = ownPlan(useStore.getState().S, plan, s.title)
      startBuiltSession(cfgs, s.title, null, { ...extra, rid })
    }
    if (to) duoStartSheet({ title: s.title, plan, go, to, pid: s.id }); else go()
  }
  return <div className="card planned-together">
    <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 6 }}>
      <Icon name="calendar" />
      <div className="tt grow">{t('Planned with your gymbros')}</div>
    </div>
    {list.map(s => {
      const isToday = s.date === today
      const who = (s.with || []).map(w => w.name).join(', ')
      return <div key={s.id} className="planned-row">
        <button type="button" className="grow planned-txt" onClick={() => nav('/chat/' + s.c)}>
          <div className="tt">{s.title || t('Workout')}{who ? ' · ' + t('with {0}', who) : ''}</div>
          <div className="muted small">{isToday ? t('Today') : fmtDate(s.date, true)} · {s.time}</div>
        </button>
        {(s.done || []).includes(me)
          ? (s.battle && <Button size="sm" variant="tinted" onClick={() => battleSheet(s.c, s.id)}>{t('See the battle')}</Button>)
          : isToday && !active && <Button size="sm" variant="primary" onClick={() => start(s)}>{t('Start')}</Button>}
      </div>
    })}
  </div>
}
