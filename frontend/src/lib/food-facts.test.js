import { describe, it, expect } from 'vitest'
import { isFoodBarcode, packSize, parseOff, portionOf, mealName, fetchProduct, withRecent, readRecent, rememberProduct, forgetProduct } from './food-facts.ts'

const skyr = {
  product_name: 'Skyr nature', product_name_fr: 'Skyr nature 0 %', brands: "Siggi's, Arla",
  quantity: '4 x 150 g', serving_quantity: '150', nutriscore_grade: 'A', nova_group: 1, additives_n: 0,
  ingredients_text_fr: 'Lait écrémé, ferments lactiques.',
  image_front_small_url: 'https://images.openfoodfacts.org/x.jpg',
  nutriments: { 'energy-kcal_100g': 63, proteins_100g: 11, carbohydrates_100g: 4, sugars_100g: 4, fat_100g: 0.2, salt_100g: 0.1 },
}

describe('isFoodBarcode', () => {
  it('accepts EAN-13, EAN-8 and UPC-A with a right check digit', () => {
    expect(isFoodBarcode('3017620422003')).toBe(true) // Nutella
    expect(isFoodBarcode('96385074')).toBe(true)
    expect(isFoodBarcode('036000291452')).toBe(true)
  })
  it('refuses a wrong check digit, letters and URLs', () => {
    expect(isFoodBarcode('3017620422004')).toBe(false)
    expect(isFoodBarcode('https://example.com')).toBe(false)
    expect(isFoodBarcode('12345')).toBe(false)
    expect(isFoodBarcode(null)).toBe(false)
  })
})

describe('packSize', () => {
  it('reads grams, kilos, litres and multipacks', () => {
    expect(packSize('500 g')).toEqual({ n: 500, unit: 'g' })
    expect(packSize('1,5 L')).toEqual({ n: 1500, unit: 'ml' })
    expect(packSize('33 cl')).toEqual({ n: 330, unit: 'ml' })
    expect(packSize('4 x 150 g')).toEqual({ n: 600, unit: 'g' })
    expect(packSize('1kg')).toEqual({ n: 1000, unit: 'g' })
    expect(packSize('')).toBe(null)
  })
})

describe('parseOff', () => {
  it('keeps the name in the language, the first brand, macros, scores and sizes', () => {
    const p = parseOff(skyr, '1234567890128')
    expect(p).toMatchObject({
      code: '1234567890128', name: 'Skyr nature 0 %', brand: "Siggi's", unit: 'g', serving: 150, pack: 600,
      nutri: 'a', nova: 1, additives: 0, ingredients: 'Lait écrémé, ferments lactiques.',
      per100: { kcal: 63, p: 11, c: 4, f: 0.2, sugar: 4, salt: 0.1 },
    })
  })
  it('turns kJ into kcal when kcal is missing', () => {
    const p = parseOff({ product_name: 'X', nutriments: { energy_100g: 418.4 } }, '96385074')
    expect(p.per100.kcal).toBe(100)
  })
  it('gives null with no energy at all', () => {
    expect(parseOff({ product_name: 'X', nutriments: {} }, '96385074')).toBe(null)
    expect(parseOff(null, '96385074')).toBe(null)
  })
  it('marks drinks in ml and ignores a grade it does not know', () => {
    const p = parseOff({ product_name: 'Cola', quantity: '33 cl', nutriscore_grade: 'not-applicable', nutriments: { 'energy-kcal_100g': 42 } }, '96385074')
    expect(p.unit).toBe('ml')
    expect(p.pack).toBe(330)
    expect(p.nutri).toBeUndefined()
  })
  it('drops an image that is not https', () => {
    expect(parseOff({ ...skyr, image_front_small_url: 'http://x' }, '1').img).toBeUndefined()
  })
})

describe('portionOf and mealName', () => {
  it('scales per 100 to the amount eaten', () => {
    const p = parseOff(skyr, '1')
    expect(portionOf(p.per100, 150)).toEqual({ kcal: 95, p: 16.5, c: 6, f: 0.3 })
    expect(portionOf(p.per100, 0)).toEqual({ kcal: 0, p: 0, c: 0, f: 0 })
    expect(mealName(p, 150)).toBe("Skyr nature 0 % · Siggi's · 150 g")
  })
})

describe('fetchProduct', () => {
  const ok = body => async () => ({ ok: true, status: 200, json: async () => body })
  it('returns the product', async () => {
    const r = await fetchProduct('3017620422003', 'fr', ok({ status: 1, product: skyr }))
    expect(r.product.name).toBe('Skyr nature 0 %')
  })
  it('says not found for status 0 or a 404', async () => {
    expect(await fetchProduct('3017620422003', 'fr', ok({ status: 0 }))).toEqual({ error: 'not-found' })
    expect(await fetchProduct('3017620422003', 'fr', async () => ({ ok: false, status: 404 }))).toEqual({ error: 'not-found' })
  })
  it('says offline when the network fails, invalid for a bad code', async () => {
    expect(await fetchProduct('3017620422003', 'fr', async () => { throw new Error('x') })).toEqual({ error: 'offline' })
    expect(await fetchProduct('123', 'fr', ok({}))).toEqual({ error: 'invalid' })
  })
  it('asks only the fields it needs', async () => {
    let url = ''
    await fetchProduct('3017620422003', 'fr', async u => { url = u; return { ok: true, status: 200, json: async () => ({ status: 1, product: skyr }) } })
    expect(url).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/3017620422003\.json\?fields=/)
  })
})

describe('recent products', () => {
  const mem = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v } } }
  it('puts the last one first, once, and remembers the amount', () => {
    const a = parseOff(skyr, '1'), b = { ...a, code: '2', name: 'B' }
    let l = withRecent([], a, 150, 1)
    l = withRecent(l, b, 30, 2)
    l = withRecent(l, a, 200, 3)
    expect(l.map(r => [r.product.code, r.amount])).toEqual([['1', 200], ['2', 30]])
  })
  it('keeps at most 20', () => {
    let l = []
    for (let i = 0; i < 25; i++) l = withRecent(l, { ...parseOff(skyr, String(i)) }, 100, i)
    expect(l).toHaveLength(20)
  })
  it('reads back what it stored and forgets on request', () => {
    const s = mem()
    rememberProduct(parseOff(skyr, '1'), 150, s)
    expect(readRecent(s)[0].product.code).toBe('1')
    forgetProduct('1', s)
    expect(readRecent(s)).toEqual([])
    expect(readRecent({ getItem: () => '{bad' })).toEqual([])
  })
})
