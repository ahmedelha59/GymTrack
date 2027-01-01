// GymTrack: the days of My space (the mock-up of 2027-01-01). WeekDays is the strip, a week at a
// time, back to the first workout; DayPanel is what the tapped day holds, right under it: the
// workout done, a day off that says so, or the session to come (lib/day-view.ts).
import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { ActivityRow } from './ActivitySheet.jsx'
import { RecoveryRow } from './RecoverySheet.jsx'
import { chooseSessionSheet, putDay } from './ChooseSession.jsx'
import { workoutDetailSheet, logPastWorkoutSheet, dayOverrideSheet } from '../sheets.jsx'
import { addDays, dayBefore, nextPlanned, projectDay, routineOfWorkout, workoutsOfDay } from '../lib/day-view.ts'
import { workoutDay, dayOverridden, sessionVolume, setsDone, setLabel } from '../lib/history.ts'
import { isWarmupRow, hasCompletedWork } from '../lib/workout-model.ts'
import { viewEntry } from '../lib/ex-unit.js'
import { speedUnitOf } from '../lib/speed.js'
import { dayNoteOf } from '../lib/day-notes.js'
import { activityDays, activitiesOn } from '../lib/activities.js'
import { recoveryDays, recoveryOn } from '../lib/recovery-sessions.js'
import { deriveSessionName } from '../lib/session-merge.js'
import { EXIDX } from '../lib/exercises.ts'
import { fmtDate, fmtDur, fmtVol, todayISO, weekStartOf, weekDayOffset, exCount, DAYS } from '../lib/format.ts'
import { t, tn, dateLocale, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'

const AHEAD_WEEKS = 4
const weekOf = (S, iso) => addDays(iso, -weekDayOffset(new Date(iso + 'T12:00:00').getDay(), weekStartOf(S)))

/** Seven days. Trained is a filled disc, today a red ring, the day looked at a red line under it, a
    dot for the rest (planned, activity blue, recovery teal, a note indigo, as on the calendar). */
export function WeekDays({ sel, onSel }) {
  const S = useStore(s => s.S)
  const today = todayISO()
  const first = useMemo(() => S.workouts.reduce((m, w) => (w?.d && w.d < m ? w.d : m), today), [S.workouts, today])
  const doneDays = useMemo(() => new Set(S.workouts.map(workoutDay)), [S.workouts])
  const actDays = useMemo(() => activityDays(S), [S.activities]) // eslint-disable-line react-hooks/exhaustive-deps
  const recDays = useMemo(() => recoveryDays(S), [S.recoverySessions]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = weekOf(S, sel), now = weekOf(S, today)
  const canBack = start > weekOf(S, first), canNext = start < addDays(now, 7 * AHEAD_WEEKS)
  // Another week opens on its last workout, this one on today: something to look at, not an empty day.
  const go = n => {
    if (n < 0 ? !canBack : !canNext) return
    const to = addDays(start, 7 * n), days = Array.from({ length: 7 }, (_, i) => addDays(to, i))
    onSel(to === now ? today : days.filter(d => doneDays.has(d)).at(-1) || to)
  }
  const from = useRef(null), swiped = useRef(false)
  const end = e => {
    const dx = from.current == null ? 0 : e.clientX - from.current
    from.current = null
    swiped.current = Math.abs(dx) > 50
    if (swiped.current) go((dx > 0 ? -1 : 1) * (document.documentElement.dir === 'rtl' ? -1 : 1))
  }
  return <div className="wkdays">
    <div className="wk-nav">
      <button type="button" className="iconbtn" aria-label={t('Previous week')} disabled={!canBack} onClick={() => go(-1)}><Icon name="chevronLeft" /></button>
      <span aria-live="polite">{start === now ? t('This week') : `${fmtDate(start)} – ${fmtDate(addDays(start, 6))}`}</span>
      <button type="button" className="iconbtn" aria-label={t('Next week')} disabled={!canNext} onClick={() => go(1)}><Icon name="chevronRight" /></button>
    </div>
    <div className="week week-flat" onPointerDown={e => { from.current = e.clientX; swiped.current = false }} onPointerUp={end} onPointerCancel={() => { from.current = null }}>
      {Array.from({ length: 7 }, (_, i) => {
        const iso = addDays(start, i), d = new Date(iso + 'T12:00:00')
        const plan = projectDay(S, iso, today).length > 0, ovr = S.dayPlan?.[iso] !== undefined, done = doneDays.has(iso)
        const dot = done ? ' done' : dayNoteOf(S, iso) ? ' noted' : actDays.has(iso) ? ' sport' : recDays.has(iso) ? ' recov' : ovr && plan ? ' ovr' : plan ? ' plan' : ''
        return <button type="button" key={iso} className={'wday' + (iso === today ? ' today' : '') + (done ? ' is-done' : '') + (iso === sel ? ' sel' : '')} aria-pressed={iso === sel}
          onClick={() => { if (!swiped.current) onSel(iso) }} aria-label={d.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric' }) + (done ? ', ' + t('Done') : '')}>
          <span className="lbl">{t(DAYS[d.getDay()])}</span><span className="num">{d.getDate()}</span><span className={'dot' + dot} />
        </button>
      })}
    </div>
  </div>
}

const capFirst = s => s.charAt(0).toUpperCase() + s.slice(1)
const dayName = iso => (iso === todayISO() ? t('Today') : capFirst(fmtDate(iso, true)))

/** The heaviest work set as logged, then the most reps or the longest. */
function bestOf(sets) {
  const score = s => [Number(s.w) || 0, Number(s.r) || Number(s.sec) || Number(s.m) || Number(s.min) || 0]
  return sets.filter(s => !isWarmupRow(s) && hasCompletedWork(s)).reduce((b, s) => {
    if (!b) return s
    const [w, r] = score(s), [bw, br] = score(b)
    return w > bw || (w === bw && r > br) ? s : b
  }, null)
}

/** A workout done, read on the page: how long, how much, and each exercise with its sets on a tap. */
export function DoneCard({ w, again }) {
  const S = useStore(s => s.S)
  const [open, setOpen] = useState(-1)
  const prs = new Set(w.prs || []), ms = (w.end || 0) - (w.start || 0), routine = routineOfWorkout(S, w)
  const today = todayISO()
  const label = (e, s) => setLabel(e.id, s, e.target, speedUnitOf(S))
  return <div className="card day-done" data-tour={w.d === today ? 'today' : undefined}>
    <div className="tc-head"><span className="lbl2">{dayName(w.d)}</span>
      {prs.size > 0 && <span className="dd-pr"><Icon name="trophy" />{tn('{0} record', '{0} records', prs.size)}</span>}</div>
    <div className="ttl tc-title">{w.name || t('Workout')} <Icon name="checkCircle" className="dd-ok" aria-label={t('Done')} /></div>
    <div className="dd-nums">
      {ms >= 60000 && <div><b>{fmtDur(ms)}</b><span>{t('Duration')}</span></div>}
      <div><b>{setsDone(w)}</b><span>{t('Sets')}</span></div>
      <div><b>{fmtVol(Math.round(sessionVolume(w, S)), S.unit)}</b><span>{t('Volume')}</span></div>
    </div>
    {(w.entries || []).map((raw, i) => {
      const e = viewEntry(S, raw), ex = EXIDX[e.id], sets = (e.sets || []).filter(hasCompletedWork), best = bestOf(sets)
      if (!sets.length) return null
      let n = 0
      return <div key={i} className="dd-ex">
        <button type="button" className="dd-row" aria-expanded={open === i} onClick={() => setOpen(o => (o === i ? -1 : i))}>
          <span className="dd-t"><span className={'dd-n ' + exerciseNameClass(ex)}>{ex ? exerciseNameFor(ex) : e.n || e.id}{prs.has(e.id) && <Icon name="trophy" className="dd-cup" />}</span>
            <span className="dd-s">{[tn('{0} set', '{0} sets', sets.length), best && t('best {0}', label(e, best))].filter(Boolean).join(' · ')}</span></span>
          <Icon name={open === i ? 'chevronDown' : 'chevronRight'} className="chev" />
        </button>
        {open === i && <div className="dd-sets">{sets.map((s, k) => <div key={k}><span>{isWarmupRow(s) ? t('Warm-up') : t('Set {0}', ++n)}</span>{label(e, s)}</div>)}</div>}
      </div>
    })}
    <div className="tc-actions">
      <button type="button" className="tc-go tag is-quiet" onClick={() => workoutDetailSheet(w, again ? { again } : {})}>{t('Full details')}</button>
      {routine && !S.active && <button type="button" className="tc-go tag is-quiet" onClick={() => chooseSessionSheet(w.d === today ? addDays(today, 1) : today, [routine.id])}>{t('Do it again')}</button>}
    </div>
  </div>
}

/** Under today's workout: the next one, and the way to change it. */
export function NextCard() {
  const S = useStore(s => s.S)
  const next = nextPlanned(S)
  const names = next ? next.ids.map(id => S.routines.find(r => r.id === id)?.name).filter(Boolean) : []
  if (!names.length) return null
  return <div className="card day-next">
    <div className="tc-txt"><span className="lbl2">{t('Next workout')} · {fmtDate(next.iso, true)}</span><div className="ttl tc-title">{deriveSessionName(names)}</div></div>
    <button type="button" className="pill tc-other" onClick={() => chooseSessionSheet(next.iso)}>{t('Choose')}</button>
  </div>
}

/** Any day but today. */
export function DayPanel({ iso, onSel }) {
  const S = useStore(s => s.S)
  const today = todayISO(), past = iso < today
  const ws = workoutsOfDay(S, iso), acts = activitiesOn(S, iso), recs = recoveryOn(S, iso), note = dayNoteOf(S, iso)
  const before = past && !ws.length ? dayBefore(S, iso) : null
  const routines = past ? [] : projectDay(S, iso, today).map(id => S.routines.find(r => r.id === id)).filter(Boolean)
  return <div className="day-panel">
    {ws.map(w => <DoneCard key={w.id || w.start} w={w} />)}
    {past && !ws.length && <div className="card day-off"><span className="lbl2">{dayName(iso)}</span><div className="ttl tc-title">{t('Rest day')}</div><div className="tc-meta">{t('No workout logged that day.')}</div></div>}
    {!past && !ws.length && <div className="card today-card">
      <div className="tc-head"><span className="lbl2">{dayName(iso)}{dayOverridden(S, iso, today) ? ' · ' + t('chosen by you') : ''}</span>
        {!S.active && <button type="button" className="pill tc-other" onClick={() => chooseSessionSheet(iso)}>{t('Choose')}</button>}</div>
      <div className="ttl tc-title">{routines.length ? deriveSessionName(routines.map(r => r.name)) : t('Rest day')}</div>
      {routines.length > 0 && <div className="tc-meta">{exCount(routines.reduce((n, r) => n + (r.ex || []).length, 0))}</div>}
      {routines.length > 0 && !S.active && <div className="tc-actions"><button type="button" className="tc-rest" onClick={() => putDay(iso, [])}><Icon name="moon" />{t('Rest')}</button></div>}
    </div>}
    {(note?.text || acts.length > 0 || recs.length > 0) && <div className="card day-log">
      {note?.text && <p>{note.text}</p>}
      {acts.map(a => <ActivityRow key={a.id} a={a} showDate={false} />)}
      {recs.map(r => <RecoveryRow key={r.id} r={r} showDate={false} />)}
    </div>}
    {before && <button type="button" className="card day-next" onClick={() => onSel(before)}>
      <span className="tc-txt"><span className="lbl2">{t('The workout before, {0}', fmtDate(before, true))}</span><span className="ttl tc-title">{workoutsOfDay(S, before).map(w => w.name || t('Workout')).join(' + ')}</span></span>
      <Icon name="chevronRight" className="chev" />
    </button>}
    <div className="day-acts">
      {past && !ws.length && !S.active && <Button size="sm" variant="tinted" icon="plus" onClick={() => logPastWorkoutSheet({ iso })}>{t('I forgot to log a workout')}</Button>}
      {past && <Button size="sm" variant="ghost" className="dim" onClick={() => dayOverrideSheet(iso)}>{t('Note, activity, recovery')}</Button>}
      <Button size="sm" variant="ghost" onClick={() => onSel(null)}>{t('Back to today')}</Button>
    </div>
  </div>
}
