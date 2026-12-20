// GymTrack chat: a finished workout as a small card to share with gymbros (netlify/chat-core.mjs
// cleanPerf keeps the same fields). For each exercise, its heaviest working set.

const isWarm = s => (s?.phase ? s.phase === 'warmup' : !!s?.warmup)
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round = v => Math.round(v * 10) / 10

/** Best working set of one entry: the heaviest, then the most reps; null when nothing was done. */
export function bestSet(entry) {
  let best = null
  for (const s of entry?.sets || []) {
    if (isWarm(s) || s.done === false) continue
    const w = num(s.w) ?? 0, r = num(s.r), sec = num(s.sec)
    if (r == null && sec == null) continue
    if (!best || w > best.w || (w === best.w && (r ?? 0) > (best.r ?? 0))) best = { w, r, sec }
  }
  return best
}

export function setText(b, unit) {
  if (!b) return ''
  if (b.r == null && b.sec != null) return b.w ? `${round(b.w)} ${unit} · ${b.sec} s` : `${b.sec} s`
  return b.w ? `${round(b.w)} ${unit} × ${b.r}` : `${b.r} reps`
}

/** volume: weight × reps over the working sets. */
export function volumeOf(w) {
  let v = 0
  for (const e of w?.entries || []) for (const s of e.sets || []) {
    if (isWarm(s) || s.done === false) continue
    v += (num(s.w) ?? 0) * (num(s.r) ?? 0)
  }
  return Math.round(v)
}

/** { title, sub, lines, pr } for one workout; `name(id)` names an exercise. */
export function perfFromWorkout(w, { unit = 'kg', name = id => id, dateText = d => d, t = (k, ...a) => a.reduce((s, x, i) => s.replace(`{${i}}`, x), k) } = {}) {
  if (!w) return null
  const prs = new Set(w.prs || [])
  const lines = []
  for (const e of w.entries || []) {
    const b = bestSet(e)
    if (!b) continue
    lines.push(`${name(e.id)} : ${setText(b, unit)}${prs.has(e.id) ? ' 🏆' : ''}`)
  }
  if (!lines.length) return null
  const vol = volumeOf(w)
  const sub = [dateText(w.d), vol ? t('{0} {1} lifted', vol.toLocaleString(), unit) : ''].filter(Boolean).join(' · ')
  return { title: w.name || t('Workout'), sub, lines: lines.slice(0, 12), ...(prs.size ? { pr: true } : {}) }
}

/**
 * Your records, one per exercise: the last workout where the exercise was a record (w.prs), with
 * its best working set. Newest first.
 */
export function recordsFromWorkouts(workouts) {
  const seen = new Map()
  const list = [...(workouts || [])].filter(w => w && Array.isArray(w.prs) && w.prs.length)
    .sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : (b.end || 0) - (a.end || 0)))
  for (const w of list) {
    for (const id of w.prs) {
      if (seen.has(id)) continue
      const e = (w.entries || []).find(x => x.id === id)
      const best = bestSet(e)
      if (best) seen.set(id, { id, d: w.d, best, workout: w.name || '' })
    }
  }
  return [...seen.values()]
}

/** One record as a chat card: the exercise, its set, the day. */
export function perfFromRecord(rec, { unit = 'kg', name = id => id, dateText = d => d } = {}) {
  if (!rec?.best) return null
  return { title: name(rec.id), sub: dateText(rec.d), lines: [setText(rec.best, unit)], pr: true }
}
