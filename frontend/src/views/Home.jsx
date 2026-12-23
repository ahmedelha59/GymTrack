import TrainerNotice from '../components/TrainerNotice.jsx'
import { lookOnStart } from '../components/WhatsNew.jsx'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { tourState } from '../lib/tour.js'
import { effectiveRoutines, effectiveRoutineIds, nextTrainingDay, dayOverridden, lastBW, setsDoneActive } from '../lib/history.ts'
import { streakInfo } from '../lib/streak.ts'
import { streakWelcomeSheet } from '../components/StreakRule.jsx'
import { fmtNum, fmtDate, todayISO, isoOf, weekStartOf, weekDayOffset, exCount, DAYS, DAYN } from '../lib/format.ts'
import { t, tn, dateLocale } from '../lib/i18n.js'
import { duoStartSheet, DuoInviteCard, hasGymbros } from '../components/DuoStart.jsx'
import { useGymbros } from '../lib/gymbros-api.js'
import { bwSheet, goalSheet, dayOverrideSheet, calendarSheet, starterPlanSheet, bwDeltaColor, weighInsSheet, workoutDetailSheet, startFlow } from '../sheets.jsx'
import { duoPlan } from '../lib/gymbros.ts'
import { startOrPreview, startPickerSheet } from '../components/StartSheets.jsx'
import { daySessionsStatus } from '../lib/day-sessions.js'
import { deriveSessionName } from '../lib/session-merge.js'
import Icon from '../components/Icon.jsx'
import CardHead from '../components/CardHead.jsx'
import QueueRow, { loopNote } from '../components/QueueRow.jsx'
import MiniBodyMap from '../components/MiniBodyMap.jsx'
import { queueOf, queueView, weekTally } from '../lib/queue.ts'
import { WeeklySetsHomeLine } from '../components/WeeklySets.jsx'
import { scheduleModeOf } from '../lib/rotation.js'
import { useConnectionTrouble } from '../components/SyncBanner.jsx'
import { Button } from '../components/ui.jsx'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { glyphOf } from '../lib/glyphs.js'
import { dayNoteOf } from '../lib/day-notes.js'
import { activityDays } from '../lib/activities.js'
import { recoveryDays } from '../lib/recovery-sessions.js'
import { programmeChip } from '../lib/programmes.js'
import { SeasonDeco } from '../components/Seasonal.jsx'
import { DeloadCard } from '../components/DeloadCard.jsx'
import RecoveryHint from '../components/RecoveryHint.jsx'
import { FastingLine } from '../components/SisterApps.jsx'
import { SpotifyCard } from '../components/SpotifyCard.jsx'
import { TodayIntake } from '../components/NutritionCard.jsx'
import { weekSheet } from '../components/WeekCard.jsx'
import { weekBars } from '../lib/week-bars.ts'
import GymTrackNews, { ShortcutsRow } from '../components/GymTrackNews.jsx'
import InstallOffer from '../components/InstallOffer.jsx'
import PlannedTogether from '../components/PlannedTogether.jsx'
import ProgramEnded from '../components/ProgramEnded.jsx'
import { isOn } from '../lib/modules.js'
import { Arranged, CustomizeLink } from '../components/PageLayout.jsx'
import { cardState } from '../lib/page-layout.js'
import { setDayPick, dayPick } from '../lib/day-pick.ts'
const update = (...a) => useStore.getState().update(...a)
import { estimateMinutes } from '../lib/session-builder.js'

// Home = what to do now + a quick glance. Deep charts & history live in Stats.
export default function Home() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  // The banner switched off and the sync stuck: a dot on the gear (Settings → Show connection status).
  const trouble = useConnectionTrouble()
  // Once per app start: What's new after an update, or that a newer APK is out (components/WhatsNew.jsx).
  // Only once the profile is in: before that an upgrade looks like a fresh install and its notes are lost.
  const ready = useStore(s => s.ready)
  useEffect(() => { if (ready) lookOnStart(useStore.getState().S, () => nav('/settings/about')) }, [ready])

  const today = new Date()
  // A weekday can hold several routines. `todayRoutines` is the whole day; `routine` is the
  // first, kept for the one-routine glyph. The derived session name joins them (§9).
  const todayRoutines = effectiveRoutines(S, todayISO())
  const routine = todayRoutines[0] || null
  const todayName = todayRoutines.map(r => r.name).join(' + ')
  // GymTrack: "With a gymbro" only once there is one (components/DuoStart.jsx).
  const duoOn = hasGymbros(useGymbros(s => s.list))
  // A fulfilled pin (a coach session pinned to today and since done) reads as no override.
  const todayOvr = dayOverridden(S, todayISO(), todayISO())
  // An open editor on a saved workout (lib/session-edit.js) holds S.active too, but it is not a
  // session in progress: the row takes you back to it as an edit, the way the tab bar does.
  const editingSaved = !!S.active?.editingWorkoutId
  const bw = lastBW(S)
  const prevBW = S.bodyweight.length > 1 ? S.bodyweight[S.bodyweight.length - 2] : null
  const delta = bw && prevBW ? bw.w - prevBW.w : null

  // The last session logged for today, if any — what the today tile reports instead of asking
  // you to start the one you already did. A queue session is never "covered" by an earlier workout.
  const loggedToday = S.workouts.filter(w => w.d === todayISO())
  const queueIds = queueOf(S)?.ids || []
  const coveredToday = id => !queueIds.includes(id) && loggedToday.some(w => (Array.isArray(w.routineIds) ? w.routineIds : [w.routineId]).includes(id))
  const doneToday = (todayRoutines.every(r => coveredToday(r.id)) && loggedToday.at(-1)) || null


  // A coach week (S.queue) read through the same tolerant reader QueueRow uses, so a malformed
  // queue from another client shows the weekday dots, never an empty card.
  const queue = queueView(S, todayISO())
  // This card shows one thing or the other — QueueRow for a live queue, or Rotation chosen with
  // nothing built yet (S.scheduleMode), in which case there is no queue for QueueRow to render and
  // an empty-state card takes its place. Plan does the same in rotation mode: no weekday grid, only
  // the days that add a routine the loop does not have (Plan.jsx, "Also on fixed days").
  const rotating = scheduleModeOf(S) === 'rotation'
  // A planner-written queue (no rotationId) still names its weekday when it hasn't started yet —
  // that copy predates rotation and stays as it is. Our own rotation has no weekday of its own
  // (lib/rotation.js): naming one here — including on the pass's own one-day empty gap (THE
  // ONE-DAY BOUNDARY, rotation.js) or before a first routine is even added — would be the
  // fixed-week model leaking into a schedule that was never weekday-based.
  const liveQ = queueOf(S)
  const plannerQueue = !!queue && !liveQ?.rotationId
  // Ownership, not mere presence of a rotationId: a stale id left over from a rebuilt rotation
  // would otherwise still read as "this app manages it" (lib/rotation.js).
  const managedQueue = !!liveQ && !!S.rotation && liveQ.rotationId === S.rotation.id
  // On a rest day, saying when you train next beats leaving the row as a full stop.
  const next = !S.active && !todayRoutines.length && !(rotating && !plannerQueue) ? nextTrainingDay(S, todayISO()) : null
  // The streak card's fraction: this calendar week's workouts over the weekdays with a plan, or,
  // in a coach week, the queue's sessions and your own days together (lib/queue.js weekTally).
  const tally = weekTally(S, todayISO())
  const { done: doneThisWeek, planned: plannedPerWeek } = tally
  // The streak with its best run and freezes (lib/streak.js), read back from the workouts.
  const todayKey = todayISO()
  const streak = useMemo(() => streakInfo(S, todayKey), [S.workouts, S.weekStart, S.streakRule, S.recoverySessions, S.recoveryStreak, S.activities, S.activityStreak, todayKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // Settings → Modules (lib/modules.js): what a module switched off hides here.
  const on = id => isOn(S, id)

  // today's session shown right under the week strip
  // Once today is done, a tap opens what you did (Discord), and a second session is one more
  // tap from there (Start another session) instead of starting the routine over by accident.
  const againOpts = () => todayRoutines.length ? { again: () => startOrPreview(effectiveRoutineIds(useStore.getState().S, todayISO())) } : {}
  const onToday = () => {
    if (S.active) nav('/workout')
    else if (doneToday) workoutDetailSheet(doneToday, againOpts())
    else if (todayRoutines.length) startOrPreview(effectiveRoutineIds(S, todayISO()))
    else dayOverrideSheet(todayISO())
  }
  // A chip on the coach week's progress row starts that one routine, in any order. A session
  // already in progress wins, as on the today row — starting another would overwrite it.
  const progChip = programmeChip(S)
  const onQueueStart = id => { if (S.active) nav('/workout'); else startOrPreview([id]) }
  // A weekday trained separately (#908): each of its sessions gets a row of its own below, with
  // its own Start and its own Done. Only while nothing runs; a running one is the row above.
  const apartSessions = S.active ? [] : daySessionsStatus(S, todayISO()).filter(x => x.routines.length)
  const splitDay = apartSessions.length > 1
  // GymTrack: your own loop's place on the today tile ("Rotation · 1/2"), its chips row gone.
  const rotLabel = rotating && managedQueue && queue && !queue.complete ? t('Rotation') + ' ' + (queue.items.length - queue.remaining.length) + '/' + queue.items.length : ''
  const rotNote = rotating && managedQueue ? loopNote(S, queue) : ''
  // Two or more sessions done today (#1538): each gets its row, in the order you did them, and
  // opens its own workout. The row used to name only the last one, so the first looked lost.
  const doneRows = !S.active && !splitDay && doneToday && loggedToday.length > 1
    ? [...loggedToday].sort((a, b) => (a.start || 0) - (b.start || 0)) : null

  return <div className="narrow">
    <div className="hdr">
      <SeasonDeco spot="header-bats" />
      <div><h1>{t('Today')}</h1><div className="sub">{today.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}</div></div>
      <button className="iconbtn" data-tour="settings-gear" onClick={() => nav('/settings')} aria-label={trouble ? t('Settings') + ', ' + t('Connection problem') : t('Settings')}><Icon name="gear" />{trouble && <span className="tab-dot" aria-hidden="true" />}</button>
    </div>
    <ShortcutsRow />
    <TrainerNotice />
    <DuoInviteCard />
    <ProgramEnded />
    <PlannedTogether />
    <GymTrackNews />
    <InstallOffer />

    {/* GymTrack: Home as the reference app lays it out (2026-12-22): the seven days, the week in
        one figure with its last 8 weeks, today's session as a card with Start and Rest, then the
        day's intake. Stacked, full width, nothing doubled. */}
    {progChip && <button type="button" className="chip ichip prog-chip" onClick={() => nav('/plan/programmes')}><Icon name="calendar" /><span>{progChip}</span></button>}
    {/* A coach's week keeps its row of sessions; your own loop says where it stands on the today card. */}
    {rotating && !managedQueue && (queue ? <div className="card"><QueueRow S={S} today={todayISO()} onStart={onQueueStart} managed={false} /></div> : <div className="card empty">
      {t('No rotation yet. Add routines to it in Plan.')}
      <div style={{ marginTop: 10 }}><Button size="sm" variant="tinted" onClick={() => nav('/plan')}>{t('Set up in Plan')}</Button></div>
    </div>)}
    <WeekStrip S={S} />
    <WeekStat done={doneThisWeek} planned={plannedPerWeek} bars={weekBars(S.workouts, todayISO(), weekStartOf(S), 8)}
      streak={on('motivation') ? streak.current : 0} onOpen={() => weekSheet()} onStreak={() => calendarSheet()} />
    {splitDay ? <div className="card today-list">{apartSessions.map((x, i) => {
        const name = deriveSessionName(x.routines.map(r => r.name))
        return <div key={x.ids.join('+')} className="today-row today-split" data-tour={i ? undefined : 'today'} {...tappable(() => startOrPreview(x.ids))}>
          <div className="row" style={{ gap: 9, minWidth: 0 }}>
            <span className="lrow-i" style={{ background: x.done ? 'var(--surface-3)' : 'var(--acc)' }}>
              <Icon name={x.done ? 'checkCircle' : glyphOf(x.routines[0].emoji)} style={x.done ? { color: 'var(--green)' } : undefined} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="lbl2">{t('Today')} · {t('{0} of {1}', String(i + 1), String(apartSessions.length))}</div>
              <div className="ttl">{x.done ? t('{0} (done)', name) : name}</div>
            </div>
          </div>
          {x.done ? <span className="tag today-done-tag">{t('Done')}</span>
            : <span className="row" style={{ gap: 8 }}><MiniBodyMap routines={x.routines} body={S.body} /><span className="tag start-tag">{t('Start')}</span></span>}
        </div>
      })}</div> : doneRows ? <div className="card today-list">{doneRows.map((w, i) => <div key={w.id} className="today-row today-split" data-tour={i ? undefined : 'today'} {...tappable(() => workoutDetailSheet(w, againOpts()))}>
          <div className="row" style={{ gap: 9, minWidth: 0 }}>
            <span className="lrow-i" style={{ background: 'var(--surface-3)' }}><Icon name="checkCircle" style={{ color: 'var(--green)' }} /></span>
            <div style={{ minWidth: 0 }}>
              <div className="lbl2">{t('Today')} · {t('{0} of {1}', String(i + 1), String(doneRows.length))}</div>
              <div className="ttl">{w.name ? t('{0} (done)', w.name) : t('Workout done')}</div>
            </div>
          </div>
          <span className="tag today-done-tag">{t('Done')}</span>
        </div>)}</div> : <TodayCard S={S} routine={routine} todayRoutines={todayRoutines} todayName={todayName}
        doneToday={doneToday} editingSaved={editingSaved} next={next} rotLabel={rotLabel} rotNote={rotNote}
        rescheduled={todayOvr && !!routine && !doneToday} onToday={onToday}
        onDuo={user && duoOn && todayRoutines.length > 0 && !doneToday
          ? () => { const ids = effectiveRoutineIds(S, todayISO()); duoStartSheet({ title: todayName, plan: duoPlan(todayRoutines), go: () => startFlow(ids) }) }
          : null} />}
    {/* The door to the Start screen (a freestyle session, your other routines) sits on the today
        card as "Other session"; with a gymbro and a changed plan stay one tap below it. */}
    {!S.active && ((rotating && todayOvr) || splitDay || doneRows) && <div className="today-more">
      {(splitDay || doneRows) && <Button size="sm" variant="ghost" className="dim" icon="swap" onClick={startPickerSheet}>{t('Choose a different workout')}</Button>}
      {/* Rotation mode, a day changed for today: the way back to its day sheet (#1974). */}
      {rotating && todayOvr && <Button size="sm" variant="ghost" className="dim" icon="calendar" onClick={() => dayOverrideSheet(todayISO())}>
        {t('Change today’s plan')}
      </Button>}
    </div>}
    {/* Customize still hides them (lib/page-layout.js). */}
    {cardState(S, 'home', 'nutrition') !== 'hidden' && <TodayIntake S={S} />}
    {on('body') && cardState(S, 'home', 'bodyweight') !== 'hidden' && <WeightRow S={S} bw={bw} delta={delta} />}
    {/* openNutrition's fasting window (lib/sister-nutrition.js), when this device is linked. */}
    <FastingLine />
      <SeasonDeco spot="home-hero" />

    {/* Christmas (lib/seasonal.js): the advent calendar's card, 1 to 24 December, from the theme's chunk. */}
    <SeasonDeco spot="home-advent" />

    {/* GymTrack: no "your year" card on Home (openGym's year recap); it stays in Stats. */}

    {!S.routines.length && !S.active && (
      <div className="card">
        <CardHead icon="calendar" title={t('Welcome!')} sub={t('Set up your weekly routine to get going, or grab a ready-made starter plan.')} />
        <Button variant="primary" icon="clipboard" onClick={starterPlanSheet}>{t('Load starter plan')}</Button>
        <div style={{ height: 8 }} /><Button onClick={() => nav('/plan')}>{t('Build my own plan')}</Button>
      </div>
    )}

    {/* A new profile picks how forgiving its streak is, once, right under the plan it starts with
        (components/StreakRule.jsx). */}
    {/* GymTrack: asked once in a sheet, not as a full screen of card in the middle of Home. */}
    {/* Asked once the first session is logged: before it, a new profile has the first launch to see. */}
    <StreakAsk ask={on('motivation') && S.streakRuleAsk === true && !S.streakRule && (S.workouts || []).length > 0} />

    {/* The streak opens its calendar from its text (CardHead open); the weekly-sets line and the
        party banner are buttons of their own beside it, not inside a card that is a button. */}
    {/* The cards below the plan are yours to arrange: Customize at the end of the page
        (components/PageLayout.jsx). Each keeps its own rule for when it has something to say. */}
    <Arranged page="home" S={S} items={[
      // What has rested and what is still recovering, kindly (lib/recovery-hint.js).
      { id: 'recovery', node: on('health') && <RecoveryHint S={S} /> },
      // A deload week now or next, or a lighter week suggested (lib/deload-cycle.js).
      { id: 'deload', node: <DeloadCard S={S} /> },
      // GymTrack: Spotify, under Body weight (components/SpotifyCard.jsx, Settings → Music).
      // GymTrack: calories and protein for today (components/NutritionCard.jsx, lib/nutrition.ts).
      { id: 'spotify', node: <SpotifyCard S={S} /> },
      // GymTrack: the streak now sits in the week block; the weekly-sets line keeps a card of its own.
      { id: 'streak', node: S.homeMuscleSets === true && <div className="card wsets-solo"><WeeklySetsHomeLine S={S} onOpen={() => nav('/stats?section=lifts')} /></div> },
    ]} />
    <CustomizeLink page="home" />
  </div>
}

/** GymTrack: the seven days of this week. A day trained is a filled disc, today a red ring, a
    planned day a small dot under its number (activities blue, recovery teal, a note indigo, as on
    the month calendar). A tap opens that day's plan. */
function WeekStrip({ S }) {
  const today = new Date()
  const iso0 = todayISO()
  const wkStart = new Date(today)
  wkStart.setDate(today.getDate() - weekDayOffset(today.getDay(), weekStartOf(S)))
  const doneDays = useMemo(() => new Set(S.workouts.map(w => w.d)), [S.workouts])
  const actDays = useMemo(() => activityDays(S), [S.activities]) // eslint-disable-line react-hooks/exhaustive-deps
  const recDays = useMemo(() => recoveryDays(S), [S.recoverySessions]) // eslint-disable-line react-hooks/exhaustive-deps
  const days = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(wkStart); d.setDate(wkStart.getDate() + i)
    const iso = isoOf(d)
    const eff = effectiveRoutineIds(S, iso).length > 0, ovr = S.dayPlan[iso] !== undefined, done = doneDays.has(iso)
    const dot = done ? ' done' : dayNoteOf(S, iso) ? ' noted' : actDays.has(iso) ? ' sport' : recDays.has(iso) ? ' recov' : ovr && eff ? ' ovr' : eff ? ' plan' : ''
    days.push(<button type="button" key={i} className={'wday' + (iso === iso0 ? ' today' : '') + (done ? ' is-done' : '')}
      onClick={() => dayOverrideSheet(iso)} aria-label={d.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric' }) + (done ? ', ' + t('Done') : '')}>
      <span className="lbl">{t(DAYS[d.getDay()])}</span><span className="num">{d.getDate()}</span><span className={'dot' + dot} />
    </button>)
  }
  return <div className="week week-flat">{days}</div>
}

/** GymTrack: this week in one figure (sessions done / planned), the streak beside the title, and
    the last 8 weeks as columns of dashes, this week's lit red. The figure opens My week. */
function WeekStat({ done, planned, bars, streak, onOpen, onStreak }) {
  const rows = Math.max(5, planned || 0, ...bars)
  return <div className="wkstat">
    <div className="wkstat-l">
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="wkstat-t" onClick={onOpen} aria-haspopup="dialog">{t('This week')}<Icon name="chevronRight" /></button>
        {streak > 0 && <button type="button" className="wk-streak" onClick={onStreak} aria-label={t('{0} week streak', streak)}><Icon name="flame" /><b>{streak}</b></button>}
      </div>
      <button type="button" className="wkstat-n" onClick={onOpen} aria-haspopup="dialog" aria-label={t('This week') + ': ' + done + (planned ? ' / ' + planned : '')}>
        {done}{planned ? <span>/{planned}</span> : null}
      </button>
      <div className="wkstat-s">{t('sessions done')}</div>
    </div>
    <div className="wkstat-r">
      <div className="wk-dash" role="img" aria-label={t('Last 8 weeks') + ': ' + bars.join(', ')}>
        {bars.map((n, i) => <span key={i} className={'col' + (i === bars.length - 1 ? ' now' : '')}>
          {Array.from({ length: rows }, (_, j) => <i key={j} className={rows - j <= n ? 'on' : ''} />)}
        </span>)}
      </div>
      <div className="wkstat-cap">{t('Last 8 weeks')}</div>
    </div>
  </div>
}

/** GymTrack: today's session as a card: what it is, how long, Start, and Rest to take the day
    off (undoable). "Other session" opens the Start screen for anything else. */
function TodayCard({ S, routine, todayRoutines, todayName, doneToday, editingSaved, next, rotLabel, rotNote, rescheduled, onToday, onDuo }) {
  const iso = todayISO()
  const label = t('Today') + (rescheduled ? ' · ' + t('rescheduled') : rotLabel && !S.active && !doneToday ? ' · ' + rotLabel : '')
  const title = S.active ? (editingSaved ? S.active.name : t('{0} (in progress)', S.active.name))
    : doneToday ? (doneToday.name ? t('{0} (done)', doneToday.name) : t('Workout done'))
    : routine ? todayName : t('Rest day')
  const cfgs = todayRoutines.flatMap(r => r.ex || [])
  const sets = cfgs.reduce((n, c) => n + Math.max(1, Number(c.sets) || 1), 0)
  const meta = !S.active && !doneToday && routine && cfgs.length
    ? [exCount(cfgs.length), tn('{0} set', '{0} sets', sets), '~' + t('{0} min', estimateMinutes(cfgs))].join(' · ')
    : !S.active && !doneToday && !routine ? (next ? t('Next session: {0}, {1}', t(DAYN[next.weekday]), next.routine.name) : rotNote) : ''
  // Rest takes today off; Undo puts back exactly what the day held (a pick of its own, or the weekly plan).
  const rest = () => {
    const before = S.dayPlan?.[iso] === undefined ? null : dayPick(S, iso)
    update(s => setDayPick(s, iso, 'rest'))
    useUI.getState().toast(t('{0} set to rest', t('Today')), { action: t('Undo'), onAction: () => update(s => setDayPick(s, iso, before && before.length ? before : null)) })
  }
  const primary = S.active ? { icon: editingSaved ? 'pencil' : 'play', label: editingSaved ? t('Edit') : t('Resume'), cls: ' is-live' }
    : doneToday ? { icon: 'checkCircle', label: t('Done'), cls: ' is-done' }
    : routine ? { icon: 'play', label: t('Start'), cls: '' }
    : { icon: 'plus', label: t('Change'), cls: ' is-quiet' }
  return <div className="card today-card" data-tour="today">
    <div className="tc-head">
      <span className="lbl2">{label}</span>
      {!S.active && <button type="button" className="pill tc-other" onClick={startPickerSheet}>{t('Other session')}</button>}
    </div>
    <div className="tc-main">
      <div className="tc-txt">
        <div className="ttl tc-title">{title}</div>
        {meta && <div className={'tc-meta' + (!routine && rotNote && !next ? ' queue-status' : '')}>{meta}</div>}
      </div>
      {routine && !S.active && !doneToday && <MiniBodyMap routines={todayRoutines} body={S.body} />}
    </div>
    <div className="tc-actions">
      <button type="button" className={'tc-go tag' + primary.cls} onClick={onToday}><Icon name={primary.icon} />{primary.label}</button>
      {routine && !S.active && !doneToday && <button type="button" className="tc-rest" onClick={rest}><Icon name="moon" />{t('Rest')}</button>}
    </div>
    {/* GymTrack: today's plan with a gymbro, both phones starting together (components/DuoStart.jsx). */}
    {onDuo && !S.active && <button type="button" className="tc-duo" onClick={onDuo}><Icon name="person" />{t('Invite a gymbro to the session')}</button>}
  </div>
}

/** GymTrack: the weight on one line: the last weigh-in, how it moved, the goal. + logs one. */
function WeightRow({ S, bw, delta }) {
  const unit = S.unit || 'kg'
  const sub = bw ? (S.targetW ? t('Goal') + ' ' + fmtNum(S.targetW) + ' ' + unit : fmtDate(bw.d, true)) : t('Log')
  return <div className="card tap-host bw-mini bw-row">
    <span className="lrow-i" style={{ background: 'var(--teal)' }}><Icon name="scale" /></span>
    <button type="button" className="tap-main bw-row-main" onClick={() => weighInsSheet()} aria-haspopup="dialog">
      <span className="lbl2">{t('Body weight')}</span>
      <span className="bw-row-v">{bw ? <>{fmtNum(bw.w)}<small> {unit}</small></> : '–'}
        {!!delta && <span className="bw-mini-d" style={{ color: bwDeltaColor(delta, bw.w) }}><Icon name={delta > 0 ? 'arrowUp' : 'arrowDown'} />{fmtNum(Math.abs(delta))}</span>}
        <span className="small muted bw-row-sub">{sub}</span></span>
    </button>
    <button type="button" className="iconbtn bw-mini-add" onClick={() => bwSheet()} aria-label={t('Log')}><Icon name="plus" /></button>
  </div>
}

/** GymTrack: the streak rule, asked once in a sheet (components/StreakRule.jsx). */
function StreakAsk({ ask }) {
  useEffect(() => {
    if (!ask) return
    const id = setTimeout(() => { if (!useUI.getState().sheets.length && !tourState()) streakWelcomeSheet() }, 1200)
    return () => clearTimeout(id)
  }, [ask])
  return null
}
