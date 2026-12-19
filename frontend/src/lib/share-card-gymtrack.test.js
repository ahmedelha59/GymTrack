import { describe, it, expect } from 'vitest'
import { pickRecords, recordsText, layoutShareCard, shownElements } from './share-card.js'

const lifts = [
  { id: 'a', name: 'Pec deck', best: '60 kg × 12', pr: true },
  { id: 'b', name: 'Weighted pull-up', best: '20 kg × 8', pr: true },
  { id: 'c', name: 'Curl', best: '14 kg × 10', pr: false },
]
const model = { title: 'Upper 1', date: '', stats: [{ id: 'volume', label: 'Volume', value: '8 225 kg' }, { id: 'prs', label: 'PRs', value: '2' }], lifts, streak: 0 }
const measure = (s, w, size) => String(s).length * size * 0.5

describe('the record named on the share card', () => {
  it('every record until one is picked; a pick that is not a record changes nothing', () => {
    expect(pickRecords(lifts).map(l => l.id)).toEqual(['a', 'b'])
    expect(pickRecords(lifts, 'b').map(l => l.id)).toEqual(['b'])
    expect(pickRecords(lifts, 'c').map(l => l.id)).toEqual(['a', 'b'])
  })
  it('one picked record comes with its best set; several are listed', () => {
    expect(recordsText(pickRecords(lifts, 'b'), 'b')).toBe('Weighted pull-up · 20 kg × 8')
    expect(recordsText(pickRecords(lifts))).toMatch(/: Pec deck, Weighted pull-up$/)
  })
  it('the sticker writes the picked record only', () => {
    const show = { ...shownElements(), exercises: false }
    const texts = l => l.items.filter(i => i.kind === 'text').map(i => i.text)
    expect(texts(layoutShareCard(model, { template: 'sticker', show, measure, pr: 'b' }))).toContain('Weighted pull-up · 20 kg × 8')
  })
})

describe('a sticker with a background', () => {
  it('draws a rounded card behind, its corners still clear; without, none', () => {
    const show = shownElements()
    const solid = layoutShareCard(model, { template: 'sticker', show, measure, solid: true })
    expect(solid.items[0]).toEqual({ kind: 'panel', r: 56 })
    expect(solid.transparent).toBe(true)
    expect(layoutShareCard(model, { template: 'sticker', show, measure }).items.some(i => i.kind === 'panel')).toBe(false)
  })
})
