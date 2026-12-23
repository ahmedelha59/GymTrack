// GymTrack: programmes made of routines (docs/dev/PROGRAMMES_GYMTRACK.md). Not openGym's
// lib/programmes.js (blocks of weeks with an intensity each), which stays as it is.
//
//   S.progs = { [id]: Prog }   one entry per programme, synced per key (lib/sync-merge.ts PER_KEY)
//   S.prog  = null | id        the programme followed: it drives Today through the rotation
//   S.rotationBefore = null | rotation   the loop that ran before one was followed, given back
//                                        when none is followed any more
//
//   Prog = { id, name, type, end: iso | null, seq: (routineId | 'rest')[], at }
//   A routine of a programme carries `prog: id`; one without (the routines made before this, the
//   Olympia ones) is in none and is listed as it always was.
//
// FOLLOWING IS THE ROTATION. Following a programme saves its cycle as the rotation
// (lib/rotation.js saveRotation, 'rest' entries included), so Home's Today, the calendar, the
// reminders and the coach follow it with no code of their own; it loops until its end date.
import { saveRotation, stopPass, REST } from './rotation.js'
import { deleteRoutine } from './routines.ts'
import { DEFAULT_GLYPH } from './glyphs.js'
import { uid, todayISO } from './format.ts'

export const TYPES = ['ul', 'ppl', 'split', 'full', 'hyrox', 'custom']

/** The routines a new programme of this type starts with (names in English, `t()` at the call). */
export const TEMPLATE = {
  ul: ['Upper', 'Lower', REST],
  ppl: ['Push', 'Pull', 'Legs', REST],
  split: ['Chest', 'Back', 'Arms', 'Legs', REST],
  full: [], hyrox: [], custom: [],
}

const iso = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/** A date `months` months after `from` (iso), the default end of a new programme. */
export function monthsAfter(from, months) {
  const d = new Date(from + 'T12:00:00')
  d.setMonth(d.getMonth() + months)
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * A new programme of `type` and its empty routines, named through `name` (the translator) from
 * the template. Returns { prog, routines }; nothing is written.
 */
export function makeProgram(type, { name, end = null, tr = x => x, now = Date.now(), id = uid } = {}) {
  const kind = TYPES.includes(type) ? type : 'custom'
  const pid = id()
  const routines = []
  const seq = (TEMPLATE[kind] || []).map(x => {
    if (x === REST) return REST
    const r = { id: id(), name: tr(x), emoji: DEFAULT_GLYPH, ex: [], prog: pid }
    routines.push(r)
    return r.id
  })
  return { prog: { id: pid, name: String(name || '').trim().slice(0, 60) || tr(kind), type: kind, end: iso(end), seq, at: now }, routines }
}

export const progsOf = S => Object.values(S?.progs || {}).filter(p => p && p.id).sort((a, b) => (b.at || 0) - (a.at || 0))
export const progOf = (S, id) => (S?.progs || {})[id] || null

/** Its cycle without routines deleted elsewhere (RoutineEdit's Delete, a sync). */
export function cycleOf(S, p) {
  const have = new Set((S?.routines || []).map(r => r.id))
  return (p?.seq || []).filter(x => x === REST || have.has(x))
}
export const routinesOf = (S, pid) => (S?.routines || []).filter(r => r.prog === pid)
export const isFollowed = (S, pid) => !!pid && S?.prog === pid

/** Writes the programme in place, and its rotation when it is the one followed. */
function save(s, p, today) {
  s.progs = { ...(s.progs || {}), [p.id]: p }
  if (s.prog === p.id) apply(s, p, today)
}
function apply(s, p, today) {
  const seq = cycleOf(s, p)
  if (!seq.some(x => x !== REST)) { stopPass(s, today); return }
  saveRotation(s, seq, p.name, today)
  s.scheduleMode = 'rotation'
}

export function createProgram(s, made) {
  s.routines = [...(s.routines || []), ...made.routines]
  s.progs = { ...(s.progs || {}), [made.prog.id]: made.prog }
}

export function renameProgram(s, pid, name, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return
  save(s, { ...p, name: String(name || '').trim().slice(0, 60) || p.name }, today)
}
export function setEnd(s, pid, end, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return
  save(s, { ...p, end: iso(end) }, today)
}

/** A new empty routine at the end of the cycle; returns it. */
export function addRoutine(s, pid, name, today = todayISO(), id = uid) {
  const p = progOf(s, pid); if (!p) return null
  const r = { id: id(), name, emoji: DEFAULT_GLYPH, ex: [], prog: pid }
  s.routines = [...(s.routines || []), r]
  save(s, { ...p, seq: [...cycleOf(s, p), r.id] }, today)
  return r
}
export function addRest(s, pid, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return
  save(s, { ...p, seq: [...cycleOf(s, p), REST] }, today)
}
/** Takes one day out of the cycle. A routine that is no longer in it anywhere is deleted. */
export function removeAt(s, pid, i, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return
  const seq = cycleOf(s, p)
  const [gone] = seq.splice(i, 1)
  save(s, { ...p, seq }, today)
  if (gone && gone !== REST && !seq.includes(gone)) deleteRoutine(s, gone)
}
/** Puts the routine of that day once more at the end of the cycle (two Upper/Lower in a row). */
export function repeatAt(s, pid, i, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return
  const seq = cycleOf(s, p)
  if (seq[i] == null) return
  save(s, { ...p, seq: [...seq, seq[i]] }, today)
}
export function moveAt(s, pid, i, by, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return
  const seq = cycleOf(s, p)
  const j = i + by
  if (j < 0 || j >= seq.length) return
  ;[seq[i], seq[j]] = [seq[j], seq[i]]
  save(s, { ...p, seq }, today)
}

/** A day dragged from one place of the cycle to another (`to` is its index after the move). */
export function moveTo(s, pid, from, to, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return
  const seq = cycleOf(s, p)
  if (seq[from] == null || to < 0 || to >= seq.length || to === from) return
  const [d] = seq.splice(from, 1)
  seq.splice(to, 0, d)
  save(s, { ...p, seq }, today)
}

/** A copy of a routine, exercises and all, added at the end of another programme's cycle. */
export function copyRoutineTo(s, rid, pid, today = todayISO(), id = uid) {
  const src = (s.routines || []).find(r => r.id === rid)
  const p = progOf(s, pid)
  if (!src || !p) return null
  const copy = { ...structuredClone({ ...src, _ts: undefined, _by: undefined }), id: id(), prog: pid }
  delete copy._ts; delete copy._by; delete copy.fav
  s.routines = [...(s.routines || []), copy]
  save(s, { ...p, seq: [...cycleOf(s, p), copy.id] }, today)
  return copy
}

/**
 * The routine itself moves to another programme, at the end of its cycle: out of the programme it
 * was in (every day it had there), or out of "Other routines". Its history and id stay, so a loop
 * that names it still finds it. Returns false when there is nothing to move.
 */
export function moveRoutineTo(s, rid, pid, today = todayISO()) {
  const src = (s.routines || []).find(r => r.id === rid)
  const p = progOf(s, pid)
  if (!src || !p || src.prog === pid) return false
  const was = src.prog ? progOf(s, src.prog) : null
  s.routines = (s.routines || []).map(r => (r.id === rid ? { ...r, prog: pid } : r))
  if (was) save(s, { ...was, seq: cycleOf(s, was).filter(x => x !== rid) }, today)
  save(s, { ...p, seq: [...cycleOf(s, p).filter(x => x !== rid), rid] }, today)
  return true
}

/** Follow this programme: its cycle becomes the rotation. The loop that ran before is kept aside. */
export function follow(s, pid, today = todayISO()) {
  const p = progOf(s, pid); if (!p) return false
  if (!s.prog && s.rotation) s.rotationBefore = s.rotation
  stopPass(s, today)
  s.rotation = null
  s.prog = pid
  apply(s, p, today)
  return true
}
/** Stop following: the loop from before comes back (saved, not started), the week plan otherwise. */
export function unfollow(s, today = todayISO()) {
  if (!s.prog) return
  stopPass(s, today)
  s.prog = null
  s.rotation = s.rotationBefore || null
  s.rotationBefore = null
  s.scheduleMode = s.rotation ? 'rotation' : 'week'
}

/** Deletes a programme and its routines. */
export function deleteProgram(s, pid, today = todayISO()) {
  if (!progOf(s, pid)) return
  if (s.prog === pid) unfollow(s, today)
  for (const r of routinesOf(s, pid)) deleteRoutine(s, r.id)
  const { [pid]: _, ...rest } = s.progs || {}
  s.progs = rest
}

/** The followed programme once its end date has passed, for Home to ask what next. */
export function endedProgram(S, today = todayISO()) {
  const p = progOf(S, S?.prog)
  return p && p.end && p.end < today ? p : null
}
