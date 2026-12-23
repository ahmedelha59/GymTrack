// @vitest-environment happy-dom
// GymTrack: a search by an everyday muscle word ("arrière d'épaule") lists what trains that
// muscle, the everyday moves first; the words around it narrow the list (lib/muscle-query.ts).
import { beforeAll, describe, expect, it } from 'vitest'
import { setLang } from './i18n.js'
import { muscleQuery, trainsMuscle, dropStopWords, wordsOf, stem } from './muscle-query.ts'
import { CATALOGUE, searchExercises } from './exercises.ts'

describe('muscleQuery', () => {
  it('reads the rear delts however a lifter says it', () => {
    for (const q of ["arrière d'épaule", 'arriere epaule', 'arrière des épaules', 'épaules arrière', 'deltoïdes postérieurs', 'rear delts']) {
      expect(muscleQuery(q)?.label, q).toBe('rear delts')
    }
  })
  it('takes the longest phrase: the back of the thigh is the hamstrings, not the legs', () => {
    expect(muscleQuery('arrière des cuisses')?.label).toBe('hamstrings')
    expect(muscleQuery('cuisses')?.label).toBe('legs')
    expect(muscleQuery('haut des pecs')?.label).toBe('upper chest')
    expect(muscleQuery('pectoraux')?.label).toBe('pectorals')
    expect(muscleQuery('dorsaux')?.label).toBe('lats')
    expect(muscleQuery('avant-bras')?.label).toBe('forearms')
  })
  it('keeps the other words for the plain search', () => {
    expect(muscleQuery("arrière d'épaule haltères")).toMatchObject({ label: 'rear delts', rest: 'halteres' })
  })
  it('reads a whole body part only when it is all that was typed', () => {
    expect(muscleQuery('dos')?.label).toBe('back')
    expect(muscleQuery('crunch sur le dos')).toBe(null)
    expect(muscleQuery("haussement d'épaules")).toBe(null)
  })
  it('names no muscle for an exercise name', () => {
    for (const q of ['développé couché', 'squat', 'fente arrière', 'rowing un bras', '']) expect(muscleQuery(q), q).toBe(null)
  })
})

describe('words', () => {
  it('splits at apostrophes and hyphens, drops the little French words but never all of them', () => {
    expect(wordsOf("Arrière d'Épaule")).toEqual(['arriere', 'd', 'epaule'])
    expect(dropStopWords(['arriere', 'd', 'epaule'])).toEqual(['arriere', 'epaule'])
    expect(dropStopWords(['de'])).toEqual(['de'])
    expect(dropStopWords(['un', 'bras'])).toEqual(['un', 'bras'])
  })
  it('stems plurals and -aux', () => {
    expect([stem('epaules'), stem('dorsaux'), stem('pecs'), stem('dos'), stem('abdos')]).toEqual(['epaule', 'dorsal', 'pec', 'dos', 'abdo'])
  })
})

describe('trainsMuscle', () => {
  it('needs the secondary muscle or the name for the upper chest', () => {
    const spec = muscleQuery('haut des pecs').spec
    expect(trainsMuscle({ tg: 'pectorals', n: 'barbell incline bench press' }, spec)).toBe(true)
    expect(trainsMuscle({ tg: 'pectorals', sm: ['upper chest'], n: 'cable fly' }, spec)).toBe(true)
    expect(trainsMuscle({ tg: 'pectorals', n: 'barbell bench press' }, spec)).toBe(false)
  })
})

describe('searchExercises with a muscle (in French)', () => {
  beforeAll(() => setLang('fr'))
  const ids = q => searchExercises(CATALOGUE, q).map(e => e.id)
  it('the rear delts open on the everyday flyes, and every hit trains the rear delts', () => {
    const r = searchExercises(CATALOGUE, "arrière d'épaule")
    expect(r.length).toBeGreaterThan(50)
    expect(r.every(e => e.tg === 'rear delts')).toBe(true)
    expect(r.slice(0, 6).map(e => e.id)).toEqual(expect.arrayContaining(['0378', '0602']))
  })
  it('a muscle opens on lifts, never on a stretch', () => {
    for (const q of ['pecs', 'fessiers', 'dorsaux', 'mollets', 'abdos']) {
      const top = searchExercises(CATALOGUE, q).slice(0, 10)
      expect(top.some(e => ['stretching', 'mobility', 'yoga', 'rehab'].includes(e.cat)), q).toBe(false)
    }
  })
  it('the words around the muscle narrow it, and the plain hits still follow', () => {
    const r = searchExercises(CATALOGUE, "arrière d'épaule haltères")
    expect(r[0].tg).toBe('rear delts')
    expect(r[0].eq).toBe('dumbbell')
    expect(ids('tirage poitrine').length).toBeGreaterThan(1)
  })
  it('an exercise name is searched as before', () => {
    expect(ids('crunch sur le dos').length).toBeGreaterThan(0)
    expect(ids('développé couché')).toContain('0025')
  })
})
