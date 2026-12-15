// How a day's check-in reads (lib/daily-form.js stores it in S.dayForm): the four 1-to-5 answers,
// and GymTrack's two flags, `sick` (ill today) and `tough` (rough conditions: cold, heat, a bad
// night away, travel). No imports, so progression.ts can read it without pulling in the check-in's
// session code.

export type FormKey = 'sleep' | 'energy' | 'sore' | 'stress'
export type FormFlag = 'sick' | 'tough'
export const FORM_KEYS: FormKey[] = ['sleep', 'energy', 'sore', 'stress']
export const FORM_FLAGS: FormFlag[] = ['sick', 'tough']
export const LIGHTER_KINDS: string[] = ['load', 'sets']

/** A check-in read back: each answer 1 to 5 or null, a flag only when it is on, the lighter pick or null. */
export type Form = Record<FormKey, number | null> & Partial<Record<FormFlag, true>> & { lighter: string | null }
type WithForm = { dayForm?: unknown } | object | null | undefined
const dayFormOf = (S: WithForm): Record<string, unknown> | null => {
  const m = (S as { dayForm?: unknown } | null | undefined)?.dayForm
  return isMap(m) ? m : null
}

// The two that read the other way round: 5 is bad.
const INVERTED = new Set<string>(['sore', 'stress'])
// At or below this average (on the 1-to-5 "how good" scale) the day is a rough one.
export const ROUGH_AT = 2.5

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const rating = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 ? v as number : null)

/** A stored entry read back, or null when it holds no answer and no flag. */
export function readForm(entry: unknown): Form | null {
  if (!isMap(entry)) return null
  const out = {} as Form
  let any = false
  for (const k of FORM_KEYS) { out[k] = rating(entry[k]); if (out[k] != null) any = true }
  for (const k of FORM_FLAGS) if (entry[k] === true) { out[k] = true; any = true }
  if (!any) return null
  out.lighter = LIGHTER_KINDS.includes(entry.lighter as string) ? entry.lighter as string : null
  return out
}

/** How good a day looks, 1 (rough) to 5 (great): the mean of the answers given, soreness and stress turned round. null for none. */
export function formScore(f: Partial<Form> | null | undefined): number | null {
  if (!f) return null
  const vals = FORM_KEYS.map(k => (f[k] == null ? null : INVERTED.has(k) ? 6 - (f[k] as number) : f[k] as number)).filter((v): v is number => v != null)
  if (!vals.length) return null
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
}

/** A rough day: ill, rough conditions, or two answers at least that average at or under ROUGH_AT. */
export function isRough(f: Partial<Form> | null | undefined): boolean {
  if (!f) return false
  if (f.sick === true || f.tough === true) return true
  const given = FORM_KEYS.filter(k => f[k] != null).length
  const score = formScore(f)
  return given >= 2 && score != null && score <= ROUGH_AT
}

/** Whether the profile's check-in on `iso` makes it a rough day. */
export function roughOn(S: WithForm, iso: string | null | undefined): boolean {
  const m = dayFormOf(S)
  return !!iso && !!m && isRough(readForm(m[iso]))
}

/** Whether the check-in on `iso` says ill: reminders and nudges leave that day alone. */
export function sickOn(S: WithForm, iso: string | null | undefined): boolean {
  const m = dayFormOf(S)
  const e = iso && m ? m[iso] : null
  return isMap(e) && e.sick === true
}
