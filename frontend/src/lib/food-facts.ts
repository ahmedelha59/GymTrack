// GymTrack: a packaged food by its barcode, from Open Food Facts (openfoodfacts.org, free, no key,
// data under the Open Database License: the sheet credits it). The browser asks the public API
// directly, so a scan costs no Netlify call; products already seen stay in this device's list of
// recent products (localStorage), so logging the same yoghurt again needs no network at all.
//
// Everything here but fetchProduct and the recent list is pure, with tests beside it.

export interface Per100 {
  kcal: number; p: number; c: number; f: number
  sugar?: number; sat?: number; fiber?: number; salt?: number
}
export interface Product {
  code: string
  name: string
  brand?: string
  img?: string
  /** 'ml' for drinks, read from the pack size; the numbers are per 100 of it either way. */
  unit: 'g' | 'ml'
  per100: Per100
  /** One serving as printed on the pack, in the product's unit. */
  serving?: number
  /** The whole pack, in the product's unit. */
  pack?: number
  nutri?: 'a' | 'b' | 'c' | 'd' | 'e'
  nova?: 1 | 2 | 3 | 4
  additives?: number
  ingredients?: string
}

/** A GTIN (EAN-8, UPC-A, EAN-13, GTIN-14) with a valid check digit: what a food pack carries. */
export function isFoodBarcode(v: unknown): v is string {
  const s = String(v ?? '').trim()
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false
  const d = s.split('').map(Number)
  const check = d.pop() as number
  let sum = 0
  d.reverse().forEach((n, i) => { sum += n * (i % 2 === 0 ? 3 : 1) })
  return (10 - (sum % 10)) % 10 === check
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n >= 0 ? n : undefined
}
const r1 = (n: number) => Math.round(n * 10) / 10

/** The size printed on a pack ("500 g", "1,5 L", "33 cl", "6 x 125 g") in g or ml. */
export function packSize(text: unknown): { n: number; unit: 'g' | 'ml' } | null {
  const s = String(text ?? '').toLowerCase().replace(',', '.')
  const m = s.match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|mg|l|cl|ml)\b/)
  if (!m) return null
  const k = m[1] ? Number(m[1]) : 1
  const v = Number(m[2]) * k
  const u = m[3]
  if (u === 'kg') return { n: v * 1000, unit: 'g' }
  if (u === 'g') return { n: v, unit: 'g' }
  if (u === 'mg') return { n: v / 1000, unit: 'g' }
  if (u === 'l') return { n: v * 1000, unit: 'ml' }
  if (u === 'cl') return { n: v * 10, unit: 'ml' }
  return { n: v, unit: 'ml' }
}

type Raw = Record<string, unknown>

/** An Open Food Facts product (the API's `product` object) → ours, or null with no calories. */
export function parseOff(product: unknown, code: string, lang = 'fr'): Product | null {
  if (!product || typeof product !== 'object') return null
  const pr = product as Raw
  const nm = (pr.nutriments || {}) as Raw
  const kj = num(nm['energy-kj_100g']) ?? num(nm.energy_100g)
  const kcal = num(nm['energy-kcal_100g']) ?? (kj != null ? kj / 4.184 : undefined)
  if (kcal == null) return null
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const name = str(pr['product_name_' + lang]) || str(pr.product_name) || str(pr.generic_name) || code
  const brand = str(pr.brands)?.split(',')[0]?.trim()
  const size = packSize(pr.quantity)
  const unit: 'g' | 'ml' = size?.unit || (/\bml\b/i.test(String(pr.serving_size || '')) ? 'ml' : 'g')
  const serving = num(pr.serving_quantity) || packSize(pr.serving_size)?.n
  const pack = num(pr.product_quantity) || size?.n
  const grade = String(pr.nutriscore_grade || '').toLowerCase()
  const nova = Number(pr.nova_group)
  const per100: Per100 = {
    kcal: Math.round(kcal),
    p: r1(num(nm.proteins_100g) ?? 0),
    c: r1(num(nm.carbohydrates_100g) ?? 0),
    f: r1(num(nm.fat_100g) ?? 0),
  }
  const extra: [keyof Per100, string][] = [['sugar', 'sugars_100g'], ['sat', 'saturated-fat_100g'], ['fiber', 'fiber_100g'], ['salt', 'salt_100g']]
  for (const [k, f] of extra) { const v = num(nm[f]); if (v != null) per100[k] = r1(v) }
  const out: Product = { code, name, unit, per100 }
  if (brand) out.brand = brand
  const img = str(pr.image_front_small_url) || str(pr.image_small_url)
  if (img && /^https:\/\//.test(img)) out.img = img
  if (serving && serving > 0 && serving < 5000) out.serving = r1(serving)
  if (pack && pack > 0 && pack < 20000) out.pack = r1(pack)
  if (/^[a-e]$/.test(grade)) out.nutri = grade as Product['nutri']
  if (nova >= 1 && nova <= 4) out.nova = nova as Product['nova']
  const add = num(pr.additives_n)
  if (add != null) out.additives = Math.round(add)
  const ing = str(pr['ingredients_text_' + lang]) || str(pr.ingredients_text)
  if (ing) out.ingredients = ing.slice(0, 1200)
  return out
}

/** What `amount` g (or ml) of a product holds, rounded the way the journal keeps it. */
export function portionOf(per100: Per100, amount: number): { kcal: number; p: number; c: number; f: number } {
  const k = Math.max(0, Number(amount) || 0) / 100
  return { kcal: Math.round(per100.kcal * k), p: r1(per100.p * k), c: r1(per100.c * k), f: r1(per100.f * k) }
}

/** The journal line for a scanned product: "Skyr nature · Siggi's · 150 g". */
export function mealName(pr: Product, amount: number): string {
  return [pr.name, pr.brand, Math.round(amount) + ' ' + pr.unit].filter(Boolean).join(' · ')
}

const FIELDS = ['product_name', 'product_name_fr', 'product_name_en', 'generic_name', 'brands', 'quantity', 'product_quantity',
  'serving_size', 'serving_quantity', 'nutriments', 'nutriscore_grade', 'nova_group', 'additives_n',
  'ingredients_text', 'ingredients_text_fr', 'ingredients_text_en', 'image_front_small_url'].join(',')

export type Lookup = { product: Product } | { error: 'not-found' | 'offline' | 'invalid' }

/** Asks Open Food Facts for one barcode. */
export async function fetchProduct(code: string, lang = 'fr', f: typeof fetch = fetch): Promise<Lookup> {
  if (!isFoodBarcode(code)) return { error: 'invalid' }
  let res: Response
  try {
    res = await f(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}&lc=${encodeURIComponent(lang)}`)
  } catch { return { error: 'offline' } }
  if (res.status === 404) return { error: 'not-found' }
  if (!res.ok) return { error: 'offline' }
  let body: Raw
  try { body = await res.json() } catch { return { error: 'offline' } }
  const pr = body && Number(body.status) === 1 ? parseOff(body.product, code, lang) : null
  return pr ? { product: pr } : { error: 'not-found' }
}

/* ------------------------------------------------------- recent products -- */

const KEY = 'gt_food_recent_v1'
const MAX = 20

export interface Recent { product: Product; amount: number; at: number }

export function readRecent(store: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): Recent[] {
  try {
    const v = JSON.parse(store?.getItem(KEY) || '[]')
    return Array.isArray(v) ? v.filter(r => r && r.product && r.product.code && r.product.per100) : []
  } catch { return [] }
}

/** The list with this product first (its last amount kept), at most MAX long. */
export function withRecent(list: Recent[], product: Product, amount: number, at = Date.now()): Recent[] {
  return [{ product, amount, at }, ...list.filter(r => r.product.code !== product.code)].slice(0, MAX)
}

export function rememberProduct(product: Product, amount: number,
  store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  try { store?.setItem(KEY, JSON.stringify(withRecent(readRecent(store), product, amount))) } catch { /* full or private mode */ }
}

export function forgetProduct(code: string,
  store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  try { store?.setItem(KEY, JSON.stringify(readRecent(store).filter(r => r.product.code !== code))) } catch { /* ignore */ }
}
