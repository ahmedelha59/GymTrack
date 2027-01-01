// Machines by brand (docs/dev/MACHINES.md): the strength machines makers list, each tied to the
// catalogue exercises done on it. The machine chosen for an exercise is kept where openGym keeps
// the brand of an exercise split per gym (lib/gym-split.js, S.exGym) as one readable label,
// "Technogym · Selection 900 · Leg Extension", so "last time", the rows and the progression follow
// the machine with no code of their own, and a machine typed by hand works like a listed one.
import { EXIDX } from './exercises.ts'
import { isWarmupRow } from './workout-model.ts'
import { brandAt, cleanBrand, currentGymId, withExGym } from './gym-split.js'

export interface Machine { b: string; s: string; n: string; k: string; ex: string[]; d: string; load: string; url: string; label: string }
interface Kind { ex: string[]; d: string }
type Row = [name: string, kind: string, tail: string, load: string]
type Data = { KINDS: Record<string, Kind>; BRANDS: [string, string, [string, Row[]][]][] }
type SetRow = Parameters<typeof isWarmupRow>[0] & { w?: number; r?: number; done?: boolean }
interface Entry { id: string; brand?: string; sets?: SetRow[] }
interface MachineState {
  exGym?: Record<string, { split?: boolean; brands?: Record<string, string> }>
  workouts?: { d: string; entries?: Entry[] }[]
  equipProfiles?: unknown[]
  machineBrands?: string[]
}

const SEP = ' · '
export const machineLabel = (...parts: (string | undefined)[]): string => cleanBrand(parts.map(p => cleanBrand(p)).filter(Boolean).join(SEP))
/** A label as shown on two lines: the name on the machine, then its brand and range. */
export function labelParts(label: string): { name: string; from: string } {
  const p = cleanBrand(label).split(SEP)
  return p.length > 1 ? { name: p[p.length - 1]!, from: p.slice(0, -1).join(SEP) } : { name: p[0] || '', from: '' }
}
/** Lower case, no accents, words apart: how a label and a search are compared. */
export const fold = (s: string): string => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function flatten({ KINDS, BRANDS }: Data): Machine[] {
  return BRANDS.flatMap(([b, base, ranges]) => ranges.flatMap(([s, rows]) => rows.map(([n, k, tail, load]) => {
    const kind = KINDS[k]!
    return { b, s, n, k, ex: kind.ex, d: kind.d, load, url: base + tail, label: machineLabel(b, s, n) }
  })))
}

let loading: Promise<Machine[]> | null = null
let loaded: Machine[] | null = null
export interface Drawing { m: string; p: string; b: string; h: [number, number]; r: string; a: string }
let drawings: Record<string, Drawing> = {}
/** Our drawing of a kind of machine: it arrives with the list. */
export const drawingOf = (d: string): Drawing | null => drawings[d] || null
/** The list, fetched the first time a screen asks: it is no part of the app's start. */
export const machinesNow = (): Machine[] | null => loaded
export function loadMachines(): Promise<Machine[]> {
  loading ||= Promise.all([import('./machines-data.js'), import('./machine-diagrams.js')]).then(([m, d]) => {
    drawings = d.DIAGRAMS as unknown as Record<string, Drawing>
    return (loaded = flatten(m as unknown as Data))
  }, e => { loading = null; throw e })
  return loading
}

const BIG = ['Technogym', 'Hammer Strength', 'Life Fitness', 'Matrix', 'gym80', 'Precor', 'Cybex', 'Nautilus']
const brandRank = (b: string, mine: string[]) => (mine.includes(b) ? 0 : BIG.includes(b) ? 1 + BIG.indexOf(b) : 99)
/** The brands of `list` with how many machines each has: yours first, then the big ones. */
export function brandsOf(list: Machine[], mine: string[] = []): { b: string; n: number; mine: boolean }[] {
  const count = new Map<string, number>()
  for (const m of list) count.set(m.b, (count.get(m.b) || 0) + 1)
  const rank = (b: string) => brandRank(b, mine)
  return [...count].map(([b, n]) => ({ b, n, mine: mine.includes(b) })).sort((x, y) => rank(x.b) - rank(y.b) || x.b.localeCompare(y.b))
}

/**
 * The machines a search reaches: every word starts a word of the brand, the range, the name on
 * the machine or the exercise (`names(id)`, in the user's language). The machines you have used
 * (`used`, their labels) come first, then your brands.
 */
export function searchMachines(list: Machine[], q: string, { mine = [], used = [], names = () => '' }: { mine?: string[]; used?: string[]; names?: (id: string) => string } = {}): Machine[] {
  const words = fold(q).split(' ').filter(Boolean)
  if (!words.length) return []
  const exWords = new Map<string, string>()
  const said = (id: string) => { let v = exWords.get(id); if (v == null) exWords.set(id, v = fold(names(id))); return v }
  const hits: { m: Machine; r: number }[] = []
  for (const m of list) {
    const own = ' ' + fold(m.label)
    const joined = own.replace(/ /g, '')
    let r = used.includes(m.label) ? -10 : mine.includes(m.b) ? 0 : 10
    let ok = true
    for (const w of words) {
      if (own.includes(' ' + w)) continue
      if (w.length > 4 && joined.includes(w)) { r += 1; continue }   // "lifefitness", "legpress"
      if (m.ex.some(id => (' ' + said(id)).includes(' ' + w))) { r += 2; continue }
      ok = false
      break
    }
    if (ok) hits.push({ m, r })
  }
  return hits.sort((a, b) => a.r - b.r).map(h => h.m)   // stable: the makers' own order within a rank
}

/** Whether a search names a maker ("techno", "life fitness"): then its machines answer too. */
export function namesBrand(list: Machine[], q: string): boolean {
  const words = fold(q).split(' ').filter(w => w.length > 3)
  const whole = fold(q).replace(/ /g, '')
  if (!words.length) return false
  return [...new Set(list.map(m => fold(m.b)))].some(b => {
    const joined = b.replace(/ /g, '')
    return whole.startsWith(joined) || (whole.length > 3 && joined.startsWith(whole)) || words.some(w => b.split(' ')[0]!.startsWith(w))
  })
}

/** The machines an exercise is done on: tied to it, else of the same kind (a variant of it). */
export function machinesFor(list: Machine[], exId: string, mine: string[] = []): Machine[] {
  let out = list.filter(m => m.ex.includes(exId))
  if (!out.length) {
    const mk = (EXIDX[exId] as { mk?: string } | undefined)?.mk
    if (mk && !['none', 'other', 'cardio'].includes(mk)) out = list.filter(m => m.ex.some(id => (EXIDX[id] as { mk?: string } | undefined)?.mk === mk))
  }
  // Your brands, then the big ones; a machine for this exercise alone before one that does two.
  const rank = (m: Machine) => brandRank(m.b, mine) * 10 + (m.ex.length > 1 ? 1 : 0)
  return [...out].sort((a, b) => rank(a) - rank(b))
}

const MACHINE_EQ = ['leverage machine', 'sled machine', 'smith machine', 'cable', 'assisted']
/** Whether an exercise is done on a machine at all, so asking which one makes sense. */
export const onMachine = (ex: { eq?: string; mk?: string } | null | undefined): boolean => !!ex && MACHINE_EQ.includes(ex.eq || '') && ex.mk !== 'none' && ex.mk !== 'cardio'

export const machineOf = (S: MachineState, exId: string): string => (S?.exGym?.[exId]?.split ? brandAt(S, exId, currentGymId(S)) : '')

/** S.exGym with `label` as the machine of an exercise where you train now; '' takes it off. */
export function withMachine(S: MachineState, exId: string, label: string, now?: number) {
  const gymId = currentGymId(S)
  const next = withExGym(S.exGym, exId, { brand: label, gymId, ...(label ? { split: true } : {}) }, now)
  // Nothing left to keep apart: the exercise reads its whole history again.
  if (!label && !next[exId].brands && !S.equipProfiles?.length) next[exId].split = false
  return next
}

const same = (a: string, b: string) => cleanBrand(a).toLowerCase() === cleanBrand(b).toLowerCase()
/** The last session of an exercise on one machine: its heaviest work set, or null. */
export function lastOnMachine(S: MachineState, exId: string, label: string): { d: string; w: number; r: number } | null {
  const ws = S?.workouts || []
  for (let i = ws.length - 1; i >= 0; i--) for (const en of ws[i]!.entries || []) {
    if (en?.id !== exId || !en.brand || !same(en.brand, label)) continue
    let top: { w: number; r: number } | null = null
    for (const s of en.sets || []) {
      if (s.done === false || isWarmupRow(s) || !(Number(s.r) > 0)) continue
      const w = Number(s.w) || 0, r = Number(s.r)
      if (!top || w > top.w || (w === top.w && r > top.r)) top = { w, r }
    }
    if (top) return { d: ws[i]!.d, ...top }
  }
  return null
}

/** The machines you use, the ones set now first, then the ones you logged: `[{ exId, label }]`. */
export function myMachines(S: MachineState): { exId: string; label: string }[] {
  const out = new Map<string, { exId: string; label: string }>()
  const add = (exId: string, raw: string | undefined) => {
    const label = cleanBrand(raw)
    const key = exId + '|' + label.toLowerCase()
    if (label && !out.has(key)) out.set(key, { exId, label })
  }
  for (const [id, v] of Object.entries(S?.exGym || {})) if (v?.split) for (const b of Object.values(v.brands || {})) add(id, b)
  const ws = S?.workouts || []
  for (let i = ws.length - 1; i >= 0; i--) for (const en of ws[i]!.entries || []) if (en?.brand) add(en.id, en.brand)
  return [...out.values()]
}

export const myBrands = (S: MachineState): string[] => (Array.isArray(S?.machineBrands) ? S.machineBrands.filter(b => typeof b === 'string') : [])
