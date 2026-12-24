// GymTrack: the curve the tempo guide draws (components/TempoCurve.jsx). The height of the line is
// where the weight is: high when it is lifted, low when it is down. Each phase of the guide's
// script (lib/tempo.js tempoSteps, lib/rep-hold.ts repHoldSteps) is one stretch of it, as wide as
// its seconds, so 3-1-1-0 falls slowly, sits at the bottom and climbs fast, rep after rep.
//
// Pure: seconds and a level from 0 (down) to 1 (up) in, numbers and an SVG path out.

export interface Step { rep: number; phase: string; at: number; sec: number }
/** One stretch of the curve: it goes from `from` to `to` in `ramp` seconds, then stays there. */
export interface Seg { rep: number; at: number; sec: number; from: number; to: number; ramp: number }

const END: Record<string, number> = { down: 0, bottom: 0, up: 1, top: 1, hold: 1, back: 0 }
const MOVES = new Set(['down', 'up'])
/** A pause that has to get somewhere first (a hold from the bottom) does it this fast. */
const QUICK = 0.35

export function curveSegs(steps: Step[]): Seg[] {
  const out: Seg[] = []
  let level: number | null = null
  for (const s of steps) {
    const to = END[s.phase] ?? 0
    const moves = MOVES.has(s.phase)
    if (level == null) level = moves || s.phase === 'hold' ? 1 - to : to
    // A tempo with no way back (0-0-2-0 is lift, lift, lift): the weight returns at once.
    if (moves && level === to) level = 1 - to
    out.push({ rep: s.rep, at: s.at, sec: s.sec, from: level, to, ramp: moves ? s.sec : Math.min(QUICK, s.sec / 2) })
    level = to
  }
  return out
}

/** How long the script runs, in seconds. */
export function curveEnd(segs: Seg[]): number {
  const last = segs[segs.length - 1]
  return last ? last.at + last.sec : 0
}

const ease = (k: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, k)))) / 2

/** The level at `t` seconds: flat before the first rep and after the last. */
export function levelAt(segs: Seg[], t: number): number {
  const first = segs[0]
  if (!first) return 0
  if (t <= 0) return first.from
  let s = first
  for (const x of segs) { if (x.at <= t) s = x; else break }
  return s.from + (s.to - s.from) * (s.ramp > 0 ? ease((t - s.at) / s.ramp) : 1)
}

export interface CurveBox { pxPerSec: number; top: number; bottom: number; lead: number; tail: number }

/** The y of a level in the box. */
export const yOf = (level: number, box: CurveBox) => box.bottom - (box.bottom - box.top) * level

/** The whole set as one SVG path, second 0 at x = 0, with a flat lead before it and a tail after. */
export function curvePath(segs: Seg[], box: CurveBox): string {
  if (!segs.length) return ''
  const n = (v: number) => String(Math.round(v * 10) / 10)
  const end = curveEnd(segs)
  const first = segs[0] as Seg, last = segs[segs.length - 1] as Seg
  let d = `M${n(-box.lead * box.pxPerSec)} ${n(yOf(first.from, box))}H0`
  let level = first.from
  for (const s of segs) {
    const x0 = s.at * box.pxPerSec, x1 = (s.at + s.ramp) * box.pxPerSec
    const y0 = yOf(s.from, box), y1 = yOf(s.to, box)
    if (s.from !== level) d += `V${n(y0)}`
    // A cosine ease, near enough in one cubic: flat at both ends.
    if (s.from !== s.to) { const c = (x1 - x0) * 0.3642; d += `C${n(x0 + c)} ${n(y0)} ${n(x1 - c)} ${n(y1)} ${n(x1)} ${n(y1)}` }
    d += `H${n((s.at + s.sec) * box.pxPerSec)}`
    level = s.to
  }
  return d + `H${n((end + box.tail) * box.pxPerSec)}`
}

/** The seconds across the screen: a bit over two reps, so the next one is always in sight. */
export function windowSec(segs: Seg[]): number {
  const reps = segs[segs.length - 1]?.rep || 1
  return Math.min(14, Math.max(5, (curveEnd(segs) / reps) * 2.2))
}

/** Where each rep starts, in seconds. */
export function repStarts(segs: Seg[]): { rep: number; at: number }[] {
  const out: { rep: number; at: number }[] = []
  for (const s of segs) if (out[out.length - 1]?.rep !== s.rep) out.push({ rep: s.rep, at: s.at })
  return out
}

// A tempo is written lowering first, and a bench press or a squat is done that way. A pull-up, a
// curl or a pushdown starts at the bottom: its first move is the lift. Told apart by the muscle and,
// where one muscle has both kinds, by the exercise's English name.
const LOWERS: Record<string, RegExp> = {
  triceps: /\b(dips?|push[- ]?ups?|press|extensions?|skull|crusher)\b/i,
  quads: /\b(squats?|squatting|lunges?|press|split|sissy|pistol|step[- ]?down)\b/i,
  glutes: /\b(squats?|lunges?|press|split|romanian|rdl|stiff|good morning)\b/i,
  hamstrings: /\b(romanian|rdl|stiff|straight legs?|good morning|nordic|glute[- ]ham|inverse leg curl)\b/i,
  lats: /\bpull-?overs?\b/i,
}
const MACHINE = /\b(lever|leverage|cable)\b/i

/** True for an exercise whose rep begins with the lift. One of your own keeps the written order. */
export function liftsFirst(ex: { n?: string; tg?: string; eq?: string; custom?: boolean } | null | undefined): boolean {
  if (!ex?.n || !ex.tg || ex.custom) return false
  const machine = MACHINE.test(ex.n) || MACHINE.test(ex.eq || '')
  // A chest machine and the cables start open, at the chest; a bar or dumbbells start up.
  if (ex.tg === 'pectorals') return machine
  if (ex.tg === 'triceps' && /\b(push|press)[- ]?downs?\b|kick-?backs?/i.test(ex.n)) return true
  if (ex.tg === 'triceps' && MACHINE.test(ex.n) && /\blever\b/i.test(ex.n)) return true
  return !LOWERS[ex.tg]?.test(ex.n)
}
