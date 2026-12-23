// GymTrack: everyday muscle words in a search ("arrière d'épaule", "haut des pecs", "fessiers").
//
// The plain word search takes each word at its letter: "arrière d'épaule" found reverse lunges and
// boxing punches ("arrière") ahead of the rear-delt flyes, and "pecs" opened on stretches. Someone
// who does not know an exercise's name searches by the part of the body they want to train, so a
// phrase that names a muscle is read as that muscle: the catalogue's own target (`tg`), body part
// (`bp`) or secondary muscles (`sm`), whatever the words around it.
//
// Every muscle of the catalogue, in French and in gym English. A body part on its own ("dos",
// "bras", "jambes") counts only when nothing else is typed: "une jambe" or "crunch sur le dos" is
// an exercise name. Pure: exercises.ts does the filtering and the ordering.

export type MuscleSpec = {
  /** Catalogue targets (`tg`) that count. */
  tg?: string[]
  /** Body parts (`bp`) that count. */
  bp?: string[]
  /** With `tg`: a secondary muscle (`sm`) or an English name word one of these must also have. */
  also?: { sm?: string[]; name?: RegExp }
  /** Only when nothing else is typed: "dos" alone is the back, "crunch sur le dos" is not. */
  alone?: boolean
}

export type MuscleQuery = { spec: MuscleSpec; label: string; rest: string }

// Little French words a search does not need ("arrière DE l'épaule", "haut DES pecs"). "un" and
// "une" stay: "un bras" is a one-arm exercise.
const STOP = new Set(['de', 'd', 'des', 'du', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'et', 'en', 's', 'pour'])

/** The same word in the singular, without its accents: "épaules" and "epaule", "dorsaux" and "dorsal". */
export const stem = (w: string): string => {
  if (w.length > 4 && w.endsWith('aux')) return w.slice(0, -3) + 'al'
  if (w.length > 3 && /[sx]$/.test(w) && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** A query's words: lowercased, without accents, split at spaces, hyphens and apostrophes. */
export const wordsOf = (q: string | null | undefined): string[] => norm(q || '').split(/[\s'’`\-‐-―]+/).filter(Boolean)

/** Without the little French words, unless nothing else is left. */
export function dropStopWords(words: string[]): string[] {
  const kept = words.filter(w => !STOP.has(w))
  return kept.length ? kept : words
}

const TABLE: Array<{ spec: MuscleSpec; label: string; phrases: string[] }> = [
  // Shoulders
  { label: 'rear delts', spec: { tg: ['rear delts'] }, phrases: [
    'arriere epaule', 'epaule arriere', 'arriere delto', 'arriere deltoide', 'deltoide posterieur', 'delto posterieur',
    'delt posterieur', 'posterieur epaule', 'epaule posterieure', 'rear delt', 'rear deltoid', 'posterior delt', 'rear shoulder'] },
  { label: 'front delts', spec: { tg: ['front delts'] }, phrases: [
    'avant epaule', 'epaule avant', 'deltoide anterieur', 'delto anterieur', 'delt anterieur', 'front delt', 'front deltoid',
    'anterior delt', 'front shoulder'] },
  { label: 'side delts', spec: { tg: ['side delts'] }, phrases: [
    'cote epaule', 'epaule cote', 'epaule laterale', 'milieu epaule', 'deltoide lateral', 'deltoide moyen', 'delto lateral',
    'delto moyen', 'side delt', 'lateral delt', 'middle delt', 'side shoulder'] },
  { label: 'delts', spec: { tg: ['front delts', 'side delts', 'rear delts'] }, phrases: ['delto', 'deltoide', 'delt', 'deltoid'] },
  { label: 'rotator cuff', spec: { also: { sm: ['rotator cuff'] } }, phrases: ['coiffe rotateur', 'coiffe', 'rotateur', 'rotator cuff'] },
  { label: 'shoulders', spec: { bp: ['shoulders'], alone: true }, phrases: ['epaule', 'shoulder'] },
  // Chest
  { label: 'upper chest', spec: { tg: ['pectorals'], also: { sm: ['upper chest'], name: /\b(incline|upper|low to high)\b/ } }, phrases: [
    'haut pec', 'haut pectoral', 'haut poitrine', 'pec haut', 'pectoral haut', 'pec superieur', 'pectoral superieur', 'upper chest', 'upper pec'] },
  { label: 'lower chest', spec: { tg: ['pectorals'], also: { name: /\b(decline|dip|dips|high to low)\b/ } }, phrases: [
    'bas pec', 'bas pectoral', 'bas poitrine', 'pec bas', 'pectoral bas', 'pec inferieur', 'pectoral inferieur', 'lower chest', 'lower pec'] },
  { label: 'pectorals', spec: { tg: ['pectorals'] }, phrases: ['pec', 'pectoral', 'poitrine', 'torse', 'pecto', 'chest', 'pecs'] },
  { label: 'serratus', spec: { tg: ['serratus anterior'] }, phrases: ['dentele', 'grand dentele', 'serratus', 'serratus anterior'] },
  // Back
  { label: 'lats', spec: { tg: ['lats'] }, phrases: ['dorsal', 'grand dorsal', 'largeur dos', 'dos large', 'lat', 'latissimus'] },
  { label: 'upper back', spec: { tg: ['upper back'] }, phrases: ['haut dos', 'milieu dos', 'epaisseur dos', 'rhomboide', 'upper back', 'mid back', 'rhomboid'] },
  { label: 'lower back', spec: { tg: ['spine'] }, phrases: ['bas dos', 'lombaire', 'lombe', 'lower back', 'erector', 'spinal erector'] },
  { label: 'traps', spec: { tg: ['traps'] }, phrases: ['trapeze', 'trap', 'trapezius'] },
  { label: 'back', spec: { bp: ['back'], alone: true }, phrases: ['dos', 'back'] },
  { label: 'neck', spec: { bp: ['neck'] }, phrases: ['cou', 'nuque', 'neck'] },
  // Arms
  { label: 'biceps', spec: { tg: ['biceps'] }, phrases: ['biceps', 'bicep', 'bi'] },
  { label: 'triceps', spec: { tg: ['triceps'] }, phrases: ['triceps', 'tricep', 'tri'] },
  { label: 'forearms', spec: { tg: ['forearms'] }, phrases: ['avant bra', 'forearm', 'poignet'] },
  { label: 'arms', spec: { bp: ['upper arms', 'lower arms'], alone: true }, phrases: ['bra', 'arm'] },
  // Core
  { label: 'obliques', spec: { tg: ['obliques'] }, phrases: ['oblique', 'poignee amour', 'flanc', 'love handle'] },
  { label: 'abs', spec: { tg: ['abs', 'obliques'] }, phrases: [
    'abdo', 'abdominal', 'ventre', 'sangle abdominale', 'tablette', 'tablette chocolat', 'six pack', 'grand droit', 'abs', 'core', 'stomach'] },
  // Legs
  { label: 'glutes', spec: { tg: ['glutes'] }, phrases: ['fessier', 'fesse', 'grand fessier', 'moyen fessier', 'glute', 'gluteus', 'butt'] },
  { label: 'quads', spec: { tg: ['quads'] }, phrases: ['quadri', 'quadriceps', 'quad', 'devant cuisse', 'avant cuisse', 'cuisse avant'] },
  { label: 'hamstrings', spec: { tg: ['hamstrings'] }, phrases: [
    'ischio', 'ischio jambier', 'arriere cuisse', 'cuisse arriere', 'biceps femoral', 'hamstring', 'hammy', 'hammie'] },
  { label: 'adductors', spec: { tg: ['adductors'] }, phrases: ['adducteur', 'interieur cuisse', 'cuisse interieur', 'adductor', 'inner thigh'] },
  { label: 'abductors', spec: { tg: ['abductors'] }, phrases: ['abducteur', 'exterieur cuisse', 'cuisse exterieur', 'abductor', 'outer thigh'] },
  { label: 'hip flexors', spec: { tg: ['hip flexors'] }, phrases: ['psoas', 'flechisseur hanche', 'hip flexor'] },
  { label: 'calves', spec: { tg: ['calves'] }, phrases: ['mollet', 'jumeaux', 'soleaire', 'calf', 'calve', 'calves'] },
  { label: 'shins', spec: { tg: ['shins'] }, phrases: ['tibia', 'tibial', 'devant tibia', 'shin'] },
  { label: 'legs', spec: { bp: ['upper legs', 'lower legs'], alone: true }, phrases: ['cuisse', 'jambe', 'leg'] },
  // All of it
  { label: 'full body', spec: { bp: ['full body'], alone: true }, phrases: ['corps entier', 'full body', 'tout corps'] },
]

// Each phrase as its stemmed words, longest first, so "arrière de la cuisse" is the hamstrings
// and not the legs.
const PHRASES = TABLE.flatMap(row => row.phrases.map(p => ({ row, words: p.split(' ').map(stem) })))
  .sort((a, b) => b.words.length - a.words.length)

/**
 * The muscle a query names, and what is left of the query once that phrase is taken out
 * (in its typed words, for the plain search). Null when it names none.
 */
export function muscleQuery(q: string | null | undefined): MuscleQuery | null {
  const words = dropStopWords(wordsOf(q))
  if (!words.length) return null
  const stems = words.map(stem)
  for (const { row, words: p } of PHRASES) {
    for (let at = 0; at + p.length <= stems.length; at++) {
      if (!p.every((w, k) => stems[at + k] === w)) continue
      const rest = [...words.slice(0, at), ...words.slice(at + p.length)]
      if (row.spec.alone && rest.length) continue
      return { spec: row.spec, label: row.label, rest: rest.join(' ') }
    }
  }
  return null
}

type MuscleFields = { tg?: string | null; bp?: string | null; sm?: string[] | string | null; n?: string | null }

/** Whether an exercise trains what `spec` names. */
export function trainsMuscle(e: MuscleFields | null | undefined, spec: MuscleSpec): boolean {
  if (!e) return false
  if (spec.bp && !spec.bp.includes(e.bp || '')) return false
  if (spec.tg && !spec.tg.includes(e.tg || '')) return false
  if (spec.also) {
    const sm = Array.isArray(e.sm) ? e.sm : typeof e.sm === 'string' ? [e.sm] : []
    const bySm = !!spec.also.sm?.some(m => sm.includes(m))
    const byName = !!spec.also.name?.test(String(e.n || '').toLowerCase())
    if (!bySm && !byName) return false
  }
  return true
}
