import { describe, it, expect, vi } from 'vitest'
import { targetsFor, latestKg, mealsOn, totalsOf, withMeal, withoutMeal, parseEstimate, estimatePrompt, nutritionSummary } from './nutrition.ts'
import { MEAL_IDEAS, ideasFor, ideaName } from './meal-ideas.ts'
import { estimateMeal, answerText } from './nutrition-estimate.ts'

const bw = (d, w, t = 0) => ({ d, w, t })

describe('targetsFor (the knowledge base rules)', () => {
  it('estimates maintenance at 33 kcal/kg and adds the phase', () => {
    const S = { unit: 'kg', bodyweight: [bw('2026-12-01', 80), bw('2026-12-10', 82)] }
    expect(targetsFor({ ...S, nutrition: { phase: 'maintain' } })).toMatchObject({ kg: 82, maint: 2700, kcal: 2700, protein: 150, from: 'estimate' })
    expect(targetsFor({ ...S, nutrition: { phase: 'bulk' } })).toMatchObject({ kcal: 2950, protein: 165 })
    expect(targetsFor({ ...S, nutrition: { phase: 'cut' } })).toMatchObject({ kcal: 2400, protein: 180 })
  })
  it('your own maintenance beats the estimate, your own targets beat both', () => {
    const S = { unit: 'kg', bodyweight: [bw('2026-12-10', 82)] }
    expect(targetsFor({ ...S, nutrition: { phase: 'cut', maint: 3000 } })).toMatchObject({ maint: 3000, kcal: 2700, from: 'own' })
    expect(targetsFor({ ...S, nutrition: { phase: 'cut', maint: 3000, kcal: 2500, protein: 200 } })).toMatchObject({ kcal: 2500, protein: 200 })
  })
  it('reads a pound profile in kilos, and gives nothing without a weigh-in', () => {
    expect(latestKg({ unit: 'lb', bodyweight: [bw('2026-12-10', 180)] })).toBeCloseTo(81.6, 1)
    expect(targetsFor({ unit: 'kg', bodyweight: [] })).toMatchObject({ phase: 'maintain', kcal: null, protein: null, from: null })
  })
  it('the latest weigh-in is the latest day, then the latest time', () => {
    expect(latestKg({ bodyweight: [bw('2026-12-10', 81, 5), bw('2026-12-10', 80, 9), bw('2026-12-02', 90)] })).toBe(80)
  })
})

describe('the meal journal', () => {
  const meal = (id, kcal, p) => ({ id, t: 'Meal ' + id, kcal, p })
  it('adds, totals and removes meals per day', () => {
    let food = withMeal(null, '2026-12-16', meal('a', 500, 40))
    food = withMeal(food, '2026-12-16', meal('b', 300, 25.5))
    food = withMeal(food, '2026-12-15', meal('c', 700, 50))
    const S = { food }
    expect(mealsOn(S, '2026-12-16').map(m => m.id)).toEqual(['a', 'b'])
    expect(totalsOf(mealsOn(S, '2026-12-16'))).toEqual({ kcal: 800, p: 65.5 })
    food = withoutMeal(food, '2026-12-15', 'c')
    expect(food['2026-12-15']).toBeUndefined()
    expect(withoutMeal(food, '2026-12-16', 'a')['2026-12-16'].map(m => m.id)).toEqual(['b'])
  })
  it('drops a meal with no name or no id, and bad numbers become 0', () => {
    expect(withMeal({}, 'd', { id: 'x', t: ' ', kcal: 1, p: 1 })).toEqual({})
    expect(mealsOn({ food: { d: [{ id: 'x', t: 'Toast', kcal: 'abc', p: -3 }, 'junk'] } }, 'd')).toEqual([{ id: 'x', t: 'Toast', kcal: 0, p: 0 }])
  })
})

describe('the coach estimate', () => {
  it('reads the JSON out of the answer, in range only', () => {
    expect(parseEstimate('Sure! {"name": "Poulet riz", "kcal": 712.4, "protein": 55} Enjoy')).toEqual({ t: 'Poulet riz', kcal: 712, p: 55 })
    expect(parseEstimate('{"kcal": 300, "protein": 20}', 'my toast')).toEqual({ t: 'my toast', kcal: 300, p: 20 })
    expect(parseEstimate('{"name": "x", "kcal": 90000, "protein": 20}')).toBeNull()
    expect(parseEstimate('no numbers here')).toBeNull()
  })
  it('asks for one JSON object, in the app language', () => {
    const p = estimatePrompt('200 g poulet, riz', 'fr')
    expect(p).toContain('200 g poulet, riz')
    expect(p).toContain('language fr')
  })
  it('calls the relay with the coach model and reads the text blocks', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"name":"Wrap","kcal":480,"protein":38}' }] }) }))
    expect(await estimateMeal('wrap poulet', { fetchImpl, base: '/api/coach/claude' })).toEqual({ t: 'Wrap', kcal: 480, p: 38 })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('/api/coach/claude/v1/messages')
    expect(JSON.parse(init.body).model).toMatch(/^claude-haiku/)
  })
  it('says what went wrong rather than inventing numbers', async () => {
    expect(await estimateMeal('', { fetchImpl: vi.fn() })).toEqual({ error: 'empty' })
    expect(await estimateMeal('x', { fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }), base: '' })).toEqual({ error: 'signed-out' })
    expect(await estimateMeal('x', { fetchImpl: async () => { throw new Error('net') }, base: '' })).toEqual({ error: 'offline' })
    expect(await estimateMeal('x', { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'hmm' }] }) }), base: '' })).toEqual({ error: 'unreadable' })
    expect(answerText(null)).toBe('')
  })
})

describe('what the coach is told', () => {
  it('the phase, the targets and each logged day of the last week', () => {
    const S = { unit: 'kg', bodyweight: [bw('2026-12-10', 80)], nutrition: { phase: 'cut' },
      food: { '2026-12-16': [{ id: 'a', t: 'x', kcal: 600, p: 50 }], '2026-12-14': [{ id: 'b', t: 'y', kcal: 2000, p: 120 }], '2026-12-01': [{ id: 'c', t: 'z', kcal: 9, p: 1 }] } }
    const s = nutritionSummary(S, '2026-12-16')
    expect(s).toMatchObject({ phase: 'cut', kcal: 2350, protein: 175 })
    expect(s.days).toEqual([{ d: '2026-12-14', kcal: 2000, p: 120, meals: 1 }, { d: '2026-12-16', kcal: 600, p: 50, meals: 1 }])
  })
  it('nothing when nutrition was never set up', () => {
    expect(nutritionSummary({ bodyweight: [bw('2026-12-10', 80)] }, '2026-12-16')).toBeNull()
  })
})

describe('meal ideas', () => {
  it('every idea has both names, numbers and a phase', () => {
    for (const m of MEAL_IDEAS) {
      expect(m.fr && m.en).toBeTruthy()
      expect(m.kcal).toBeGreaterThan(0)
      expect(m.for.length).toBeGreaterThan(0)
    }
    expect(new Set(MEAL_IDEAS.map(m => m.id)).size).toBe(MEAL_IDEAS.length)
  })
  it('a cut leaves out the big bulk meals and puts protein-dense ones first when protein is short', () => {
    const cut = ideasFor('cut', 80)
    expect(cut.some(m => m.id === 'mass-shake')).toBe(false)
    expect(cut[0].p / cut[0].kcal).toBeGreaterThanOrEqual(cut.at(-1).p / cut.at(-1).kcal)
    expect(ideaName(cut[0], 'en-GB')).toBe(cut[0].en)
  })
})
