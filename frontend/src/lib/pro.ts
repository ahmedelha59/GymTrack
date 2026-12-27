// GymTrack: what is for subscribers and closed to this account, as /api/config says
// (netlify/pro-core.mjs configFor). Nothing while the sale is closed, for the owner, for those who
// have access, and when the server could not tell: everything is then open.

export type Feat = 'coach' | 'stats' | 'nutrition' | 'ads'
type Config = { pro?: { locked?: string[] } } | null | undefined

export const lockedIn = (config: Config, feat: Feat): boolean => !!config?.pro?.locked?.includes(feat)

/** The Coach's answer when the free requests of the month are used (netlify/coach-proxy.mjs). */
export const needsPro = (detail: unknown): boolean => /\bgt-pro\b/.test(String(detail ?? ''))

/** A price as people write it: "4,99 €", "€4.99". */
export function euros(n: number, lang = 'fr'): string {
  try { return new Intl.NumberFormat(lang, { style: 'currency', currency: 'EUR' }).format(n) } catch { return n.toFixed(2) + ' €' }
}
