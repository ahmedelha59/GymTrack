// GymTrack: a session together, as each one did it, and the battle between the two
// (docs/dev/GYMBROS_SOCIAL.md, netlify/chat-core.mjs cleanResult keeps the same fields).
// Raw loads, no bodyweight scaling. Loads in pounds are compared in kilograms.
import { bestSet } from './chat-perf.js'

const LB = 0.45359237
const isWarm = s => (s?.phase ? s.phase === 'warmup' : !!s?.warmup)
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const r2 = v => Math.round(v * 100) / 100

/**
 * One person's result of a finished workout: per exercise the best set, the volume, the sets,
 * and `pr` on the exercises where this workout set a record (`prs`, ids from sessionPrs).
 */
export function resultOf(w, unit = 'kg', prs = []) {
  const ex = []
  let vol = 0, sets = 0
  for (const e of w?.entries || []) {
    const best = bestSet(e)
    if (!best) continue
    let v = 0, n = 0
    for (const s of e.sets || []) {
      if (isWarm(s) || s.done === false) continue
      if (s.r == null && s.sec == null) continue
      v += num(s.w) * num(s.r); n++
    }
    ex.push({ id: e.id, w: r2(best.w || 0), r: best.r ?? 0, vol: Math.round(v), sets: n, ...(prs.includes(e.id) ? { pr: true } : {}) })
    vol += v; sets += n
  }
  return { ex, vol: Math.round(vol), sets, unit: unit === 'lb' ? 'lb' : 'kg' }
}

const kg = (v, unit) => (unit === 'lb' ? v * LB : v)

/** Who did better on one exercise: the heavier best set, then more reps at it. 0 is a draw. */
export function compareBest(a, b, ua = 'kg', ub = 'kg') {
  if (!a && !b) return 0
  if (!a) return -1
  if (!b) return 1
  const wa = r2(kg(a.w, ua)), wb = r2(kg(b.w, ub))
  if (Math.abs(wa - wb) >= 0.05) return wa > wb ? 1 : -1
  return Math.sign((a.r || 0) - (b.r || 0))
}

/**
 * The battle between two results (`mine`, `theirs`), by the rule chosen with the session:
 *  - 'max':    a point for each exercise won by the heavier best set; most points wins;
 *  - 'volume': most volume (weight × reps) wins;
 *  - 'both':   most points wins, and the volume breaks a tie.
 * Volumes are in kilograms. `winner` is 'me', 'them' or 'draw'.
 */
export function battleOf(mine, theirs, rule = 'both') {
  const ua = mine?.unit || 'kg', ub = theirs?.unit || 'kg'
  const ids = [...new Set([...(mine?.ex || []).map(e => e.id), ...(theirs?.ex || []).map(e => e.id)])]
  const rows = ids.map(id => {
    const a = (mine?.ex || []).find(e => e.id === id) || null
    const b = (theirs?.ex || []).find(e => e.id === id) || null
    const c = compareBest(a, b, ua, ub)
    return { id, me: a, them: b, win: c > 0 ? 'me' : c < 0 ? 'them' : 'draw' }
  })
  const points = { me: rows.filter(x => x.win === 'me').length, them: rows.filter(x => x.win === 'them').length }
  const vol = { me: Math.round(kg(mine?.vol || 0, ua)), them: Math.round(kg(theirs?.vol || 0, ub)) }
  const sets = { me: mine?.sets || 0, them: theirs?.sets || 0 }
  const by = (x, y) => (x > y ? 'me' : x < y ? 'them' : 'draw')
  let winner
  if (rule === 'volume') winner = by(vol.me, vol.them)
  else if (rule === 'max') winner = by(points.me, points.them)
  else winner = points.me !== points.them ? by(points.me, points.them) : by(vol.me, vol.them)
  return { rule, rows, points, vol, sets, winner }
}
