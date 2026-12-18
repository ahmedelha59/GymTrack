// GymTrack: the history of a duo (docs/dev/GYMBROS_SOCIAL.md, step 3). Sessions come from the
// server newest first, each with both results (lib/battle.js resultOf). Loads and volumes are
// compared in kilograms and shown in the reader's unit.
import { battleOf } from './battle.js'
import { weekKey } from './format.ts'

const LB = 0.45359237
const toKg = (v, unit) => (unit === 'lb' ? (v || 0) * LB : (v || 0))
const inUnit = (v, from, to) => {
  const k = toKg(v, from)
  return Math.round((to === 'lb' ? k / LB : k) * 10) / 10
}
const prevWeek = w => {
  const d = new Date(w + 'T12:00:00')
  d.setDate(d.getDate() - 7)
  const p2 = n => String(n).padStart(2, '0')
  return weekKey(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`)
}
const byDateDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.time < b.time ? 1 : a.time > b.time ? -1 : 0))

/**
 * What the duo did together:
 *  count    sessions both finished;
 *  weeks    weeks in a row with one, counting back from this week (or last week, while this
 *           one has none yet);
 *  vol      total volume of each, kilograms; sets, total working sets of each;
 *  battles  won by me, by them, drawn;
 *  records  every record set during them, newest first: { who, date, id, w, r, unit };
 *  exercises the exercises done together, most often first.
 */
export function duoStats(sessions, today) {
  const list = [...(sessions || [])].filter(s => s?.me && s?.them).sort(byDateDesc)
  const vol = { me: 0, them: 0 }, sets = { me: 0, them: 0 }, battles = { me: 0, them: 0, draw: 0 }
  const records = [], count = new Map()
  for (const s of list) {
    vol.me += toKg(s.me.vol, s.me.unit); vol.them += toKg(s.them.vol, s.them.unit)
    sets.me += s.me.sets || 0; sets.them += s.them.sets || 0
    if (s.battle) battles[battleOf(s.me, s.them, s.battle.rule).winner]++
    for (const who of ['me', 'them']) {
      for (const e of s[who].ex || []) {
        if (e.pr) records.push({ who, date: s.date, id: e.id, w: e.w, r: e.r, unit: s[who].unit || 'kg' })
        if (who === 'me' || !(s.me.ex || []).some(x => x.id === e.id)) count.set(e.id, (count.get(e.id) || 0) + 1)
      }
    }
  }
  const weeks = new Set(list.map(s => weekKey(s.date)))
  let w = weekKey(today)
  if (!weeks.has(w)) w = prevWeek(w)
  let run = 0
  while (weeks.has(w)) { run++; w = prevWeek(w) }
  const exercises = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  return { count: list.length, weeks: run, vol: { me: Math.round(vol.me), them: Math.round(vol.them) }, sets, battles, records, exercises }
}

/** Both curves for one exercise, oldest first: the best set's load at each session, in `unit`. */
export function duoSeries(sessions, id, unit = 'kg') {
  const out = { me: [], them: [] }
  const list = [...(sessions || [])].filter(s => s?.me && s?.them).sort(byDateDesc).reverse()
  for (const s of list) {
    const t = Date.parse(s.date + 'T12:00:00')
    for (const who of ['me', 'them']) {
      const e = (s[who].ex || []).find(x => x.id === id)
      if (e && e.w > 0) out[who].push({ t, d: s.date, y: inUnit(e.w, s[who].unit, unit) })
    }
  }
  return out
}

/** A load as the reader reads it. */
export const shownLoad = (w, from, to) => inUnit(w, from, to)
