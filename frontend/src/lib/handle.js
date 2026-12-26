// GymTrack: the rules of a username, one copy for the app and the server (netlify/social-core.mjs
// and api-core.mjs import this file as it is, so it stays plain JavaScript with no imports).
//
// 7 to 20 characters: letters, digits, dots and underscores, a letter or digit first. One
// exception, the founder's, three letters long and shown in capitals; the server gives it to
// nobody else. Whoever looks official without being so is refused too.

export const HANDLE_MIN = 7
export const HANDLE_MAX = 20
export const FOUNDER = 'ceo'
const OFFICIAL = ['ceo', 'admin', 'support', 'founder', 'fondateur']

/** What was typed, as it is kept: lower case, no accents or @, a dot for a space. */
export const cleanHandle = v => (typeof v === 'string'
  ? v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trimStart().replace(/^@/, '').replace(/\s+/g, '.') : '')

/** What is wrong with a cleaned username: 'empty', 'chars', 'start', 'short', 'long', 'reserved', or ''. */
export function handleProblem(h) {
  if (!h) return 'empty'
  if (/[^a-z0-9._]/.test(h)) return 'chars'
  if (!/^[a-z0-9]/.test(h)) return 'start'
  if (h.length < HANDLE_MIN) return 'short'
  if (h.length > HANDLE_MAX) return 'long'
  const bare = h.replace(/[._0-9]/g, '')
  if (bare.includes('gymtrack') || OFFICIAL.includes(bare) || h.split(/[._]/).some(w => OFFICIAL.includes(w))) return 'reserved'
  return ''
}

/** As people see it. */
export const showHandle = h => (h === FOUNDER ? h.toUpperCase() : h)
/** Only the founder's shows this way: a username is lower case for everyone else. */
export const isFounder = h => h === FOUNDER.toUpperCase()

/** Others to try when one is taken, the free ones to be picked by the server. */
export function otherHandles(h, rand = Math.random) {
  const base = h.replace(/[._]+$/, '').slice(0, HANDLE_MAX - 5), n = () => 10 + Math.floor(rand() * 90)
  return [base + n(), base + '.gym', base + '.fit', base + '_lift', base + '.' + n(), base + n()]
    .filter((x, i, all) => !handleProblem(x) && all.indexOf(x) === i)
}

/** A username to start from, out of a name or an e-mail address: '' when nothing usable is left. */
export function handleFrom(name) {
  const h = cleanHandle(String(name || '').trim().replace(/(.)@.*/, '$1')).replace(/[^a-z0-9._]+/g, '.').replace(/^[._]+|[._]+$/g, '').slice(0, HANDLE_MAX)
  return handleProblem(h) ? '' : h
}
