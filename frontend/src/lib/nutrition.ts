// Nutrition (GymTrack): daily calorie and protein targets from the phase you are in, the meals you
// log against them, and what the coach is told. The rules are the knowledge base's
// (knowledge/05-nutrition.md): a light surplus of about 250 kcal to gain, a deficit of about
// 300 kcal to cut, protein from 1.8 g/kg at maintenance to 2.2 g/kg on a cut. A maintenance of your
// own (a week of logging at a stable weight, as the fiche says) beats the estimate, and a target of
// your own beats both.
//
// State:
//   S.nutrition = { phase: 'bulk' | 'cut' | 'maintain', maint?: kcal, kcal?: kcal, protein?: g }
//                 a whole-field setting.
//   S.food      = { [iso day]: Meal[] }, merged day by day (lib/sync-merge.ts PER_KEY).
// Pure functions; nothing here reads the clock or the store.

export type Phase = 'bulk' | 'cut' | 'maintain'
export const PHASES: Phase[] = ['bulk', 'cut', 'maintain']
export const isPhase = (p: unknown): p is Phase => PHASES.includes(p as Phase)

/** A starting maintenance for a lifter who trains several times a week: kcal per kg of body weight. */
export const MAINT_PER_KG = 33
export const PHASE_KCAL: Record<Phase, number> = { bulk: 250, cut: -300, maintain: 0 }
export const FAT_PER_KG = 0.9
export const PROTEIN_PER_KG: Record<Phase, number> = { bulk: 2.0, cut: 2.2, maintain: 1.8 }
const LB = 0.45359237

/** A meal: kcal, protein `p`, and (since 2026-12, optional) carbs `c` and fat `f`, all in grams. */
export interface Meal { id: string; t: string; kcal: number; p: number; c?: number; f?: number; at?: number }
export interface NutritionCfg { phase?: unknown; maint?: unknown; kcal?: unknown; protein?: unknown }
interface WeighIn { d?: string; t?: number; w?: number | string }
interface NState {
  unit?: string
  bodyweight?: WeighIn[]
  nutrition?: NutritionCfg | null
  food?: Record<string, unknown> | null
  [key: string]: unknown
}

const pos = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}
const round = (v: number, step: number): number => Math.round(v / step) * step

/** The latest weigh-in in kg, or null. */
export function latestKg(S: NState | null | undefined): number | null {
  const list = Array.isArray(S?.bodyweight) ? S!.bodyweight! : []
  let best: WeighIn | null = null
  for (const b of list) {
    if (!pos(b?.w) || !b?.d) continue
    if (!best || String(b.d) > String(best.d) || (b.d === best.d && (Number(b.t) || 0) >= (Number(best.t) || 0))) best = b
  }
  if (!best) return null
  const w = Number(best.w)
  return S?.unit === 'lb' ? Math.round(w * LB * 10) / 10 : w
}

export interface Targets {
  phase: Phase
  kcal: number | null
  protein: number | null
  /** Fat: about 0.9 g per kg of body weight, else a quarter of the calories. To the nearest 5 g. */
  fat: number | null
  /** Carbs: the calories left once protein (4 kcal/g) and fat (9 kcal/g) are counted. */
  carbs: number | null
  maint: number | null
  /** Where the maintenance came from: your own number, or the estimate from body weight. */
  from: 'own' | 'estimate' | null
  kg: number | null
}

/**
 * Today's targets. Kcal: your own target, else maintenance (yours, or 33 kcal/kg) plus the phase's
 * surplus or deficit, to the nearest 50. Protein: your own, else g/kg for the phase, to the nearest 5.
 * Null where there is nothing to work from (no weigh-in and no number of your own).
 */
export function targetsFor(S: NState | null | undefined): Targets {
  const cfg = (S?.nutrition && typeof S.nutrition === 'object' ? S.nutrition : {}) as NutritionCfg
  const phase: Phase = isPhase(cfg.phase) ? cfg.phase : 'maintain'
  const kg = latestKg(S)
  const ownMaint = pos(cfg.maint)
  const maint = ownMaint ?? (kg ? round(kg * MAINT_PER_KG, 50) : null)
  const kcal = pos(cfg.kcal) ?? (maint ? round(maint + PHASE_KCAL[phase], 50) : null)
  const protein = pos(cfg.protein) ?? (kg ? round(kg * PROTEIN_PER_KG[phase], 5) : null)
  const fat = kg ? round(kg * FAT_PER_KG, 5) : kcal ? round((kcal * 0.25) / 9, 5) : null
  const carbs = kcal && protein && fat ? Math.max(0, round((kcal - protein * 4 - fat * 9) / 4, 5)) : null
  return { phase, kcal, protein, fat, carbs, maint, from: ownMaint ? 'own' : maint ? 'estimate' : null, kg }
}

const cleanMeal = (m: unknown): Meal | null => {
  if (!m || typeof m !== 'object') return null
  const x = m as Record<string, unknown>
  const t = String(x.t ?? '').trim().slice(0, 120)
  const kcal = Math.max(0, Math.round(Number(x.kcal) || 0))
  const p = Math.max(0, Math.round((Number(x.p) || 0) * 10) / 10)
  const g = (v: unknown) => Math.max(0, Math.round((Number(v) || 0) * 10) / 10)
  if (!t || typeof x.id !== 'string') return null
  return { id: x.id, t, kcal, p, ...(g(x.c) ? { c: g(x.c) } : {}), ...(g(x.f) ? { f: g(x.f) } : {}), ...(Number.isFinite(Number(x.at)) ? { at: Number(x.at) } : {}) }
}

/** The meals logged on `iso`, in the order they were logged. */
export function mealsOn(S: NState | null | undefined, iso: string): Meal[] {
  const day = S?.food && typeof S.food === 'object' ? (S.food as Record<string, unknown>)[iso] : null
  return (Array.isArray(day) ? day : []).map(cleanMeal).filter((m): m is Meal => !!m)
}

export function totalsOf(meals: Meal[]): { kcal: number; p: number; c: number; f: number } {
  const r1 = (v: number) => Math.round(v * 10) / 10
  return meals.reduce((a, m) => ({ kcal: a.kcal + m.kcal, p: r1(a.p + m.p), c: r1(a.c + (m.c || 0)), f: r1(a.f + (m.f || 0)) }), { kcal: 0, p: 0, c: 0, f: 0 })
}

/** The food map with a meal added to `iso` (a fresh object). */
export function withMeal(food: unknown, iso: string, meal: Meal): Record<string, Meal[]> {
  const base = (food && typeof food === 'object' ? food : {}) as Record<string, Meal[]>
  const clean = cleanMeal(meal)
  if (!clean) return { ...base }
  return { ...base, [iso]: [...(Array.isArray(base[iso]) ? base[iso] : []), clean] }
}

/** The food map without meal `id` on `iso`; an emptied day goes. */
export function withoutMeal(food: unknown, iso: string, id: string): Record<string, Meal[]> {
  const base = { ...((food && typeof food === 'object' ? food : {}) as Record<string, Meal[]>) }
  const left = (Array.isArray(base[iso]) ? base[iso] : []).filter(m => m?.id !== id)
  if (left.length) base[iso] = left
  else delete base[iso]
  return base
}

export interface Estimate { t: string; kcal: number; p: number; c?: number; f?: number }

/**
 * The coach's estimate of a meal, read from its answer: the first JSON object in the text with a
 * name and numbers in range. Null when the answer holds none.
 */
export function parseEstimate(text: unknown, fallbackName = ''): Estimate | null {
  const s = String(text ?? '')
  const at = s.indexOf('{'), end = s.lastIndexOf('}')
  if (at < 0 || end <= at) return null
  let o: Record<string, unknown>
  try { o = JSON.parse(s.slice(at, end + 1)) } catch { return null }
  const kcal = Number(o.kcal), p = Number(o.protein ?? o.p)
  if (!Number.isFinite(kcal) || kcal < 0 || kcal > 6000 || !Number.isFinite(p) || p < 0 || p > 400) return null
  const t = String(o.name ?? o.t ?? fallbackName).trim().slice(0, 120) || fallbackName.slice(0, 120)
  // carbs and fat are extras: kept when in range, left out otherwise
  const extra = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 800 ? Math.round(n) : undefined }
  const c = extra(o.carbs ?? o.c), f = extra(o.fat ?? o.f)
  return t ? { t, kcal: Math.round(kcal), p: Math.round(p), ...(c !== undefined ? { c } : {}), ...(f !== undefined ? { f } : {}) } : null
}

/** The prompt for one estimate: short, numbers only, in the language the app shows. */
export function estimatePrompt(meal: string, lang = 'fr'): string {
  return [
    `Estimate the calories, protein, carbs and fat of this meal, as eaten: "${String(meal).slice(0, 400)}".`,
    'Assume usual portions when a quantity is missing. Weights are as eaten (cooked) unless the text says raw: 100 g of raw rice or pasta is about 360 kcal, cooked about 130.',
    'Work it out item by item from usual values per 100 g, cooking fat included, then add them up.',
    `Answer with one JSON object and nothing else: {"name": "<the meal, short, in language ${lang}>", "kcal": <integer>, "protein": <grams, integer>, "carbs": <grams, integer>, "fat": <grams, integer>}.`,
  ].join('\n')
}

const isoDay = (iso: string, back: number): string => {
  const d = new Date(Date.parse(iso + 'T12:00:00Z') - back * 86400000)
  return d.toISOString().slice(0, 10)
}

/** What the coach is told: the phase, the targets, and each of the last `days` days logged. */
export function nutritionSummary(S: NState | null | undefined, today: string, days = 7): {
  phase: Phase; kcal: number | null; protein: number | null; maint: number | null; days: { d: string; kcal: number; p: number; meals: number }[]
} | null {
  const tg = targetsFor(S)
  const out: { d: string; kcal: number; p: number; meals: number }[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = isoDay(today, i)
    const meals = mealsOn(S, d)
    if (meals.length) { const tot = totalsOf(meals); out.push({ d, kcal: tot.kcal, p: tot.p, meals: meals.length }) }
  }
  const set = !!(S?.nutrition && typeof S.nutrition === 'object' && isPhase((S.nutrition as NutritionCfg).phase))
  if (!set && !out.length) return null
  return { phase: tg.phase, kcal: tg.kcal, protein: tg.protein, maint: tg.maint, days: out }
}
