import { describe, it, expect } from 'vitest'

import { recordsFromWorkouts, perfFromRecord } from './chat-perf.js'

describe('sharing one record', () => {
  const set = (w, r, x = {}) => ({ w, r, done: true, ...x })
  const ws = [
    { id: 'a', d: '2026-12-01', prs: ['bench'], entries: [{ id: 'bench', sets: [set(80, 5)] }, { id: 'row', sets: [set(60, 8)] }] },
    { id: 'b', d: '2026-12-10', prs: ['bench', 'squat'], entries: [{ id: 'bench', sets: [set(20, 10, { warmup: true }), set(85, 5)] }, { id: 'squat', sets: [set(120, 3)] }] },
    { id: 'c', d: '2026-12-12', entries: [{ id: 'bench', sets: [set(90, 1)] }] }
  ]
  it('keeps the latest record of each exercise, newest first, with its best working set', () => {
    const r = recordsFromWorkouts(ws)
    expect(r.map(x => [x.id, x.d, x.best.w, x.best.r])).toEqual([['bench', '2026-12-10', 85, 5], ['squat', '2026-12-10', 120, 3]])
  })
  it('turns one into a record card', () => {
    const [bench] = recordsFromWorkouts(ws)
    expect(perfFromRecord(bench, { unit: 'kg', name: id => id === 'bench' ? 'Développé couché' : id })).toEqual({ title: 'Développé couché', sub: '2026-12-10', lines: ['85 kg × 5'], pr: true })
  })
})
