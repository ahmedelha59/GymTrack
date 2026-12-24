// node --test social-core.test.mjs   (a tiny PostgREST in memory: no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSocial, cleanStats, cleanPost, cleanHandle, socialPush } from './social-core.mjs'

const id = c => `00000000-0000-4000-8000-00000000000${c}`
const A = id('a'), B = id('b'), C = id('c'), D = id('d')
const KEY = { social_profiles: ['uid'], follows: ['follower', 'followee'], posts: ['id'], post_reactions: ['post_id', 'uid', 'emoji'], post_comments: ['id'], user_blocks: ['uid', 'other'], support_requests: ['id'] }
const UNIQUE = { social_profiles: [['handle']], posts: [['uid', 'wid']] }

function setup({ friends = [] } = {}) {
  const db = Object.fromEntries(Object.keys(KEY).map(k => [k, []]))
  let n = 0, clock = Date.parse('2026-12-24T10:00:00Z')
  const hit = (r, col, op, val) => {
    const v = r[col]
    if (op === 'eq') return String(v) === val
    if (op === 'gt') return String(v) > val
    if (op === 'lt') return String(v) < val
    if (op === 'in') return val.slice(1, -1).split(',').includes(String(v))
    if (op === 'like') return String(v).startsWith(val.replace(/\*$/, '').replace(/\\/g, ''))
    throw new Error('op ' + op)
  }
  const split = x => { const [c, op, ...v] = x.split('.'); return [c, op, v.join('.')] }
  const sbJson = async (path, init = {}) => {
    const u = new URL('http://x' + path), t = u.pathname.replace('/rest/v1/', ''), method = init.method || 'GET'
    const prefer = init.headers?.Prefer || ''
    const ok = r => [...u.searchParams].every(([k, v]) => ['select', 'order', 'limit'].includes(k) ? true
      : k === 'or' ? v.slice(1, -1).split(',').some(x => hit(r, ...split(x))) : hit(r, ...split(k + '.' + v)))
    const same = (keys, a, b) => keys.every(k => a[k] === b[k])
    if (method === 'GET') {
      let out = db[t].filter(ok)
      const [col, dir] = (u.searchParams.get('order') || '').split('.')
      if (col) out = [...out].sort((a, b) => (a[col] < b[col] ? -1 : 1) * (dir === 'desc' ? -1 : 1))
      const cols = u.searchParams.get('select')
      const pick = r => (cols === '*' ? { ...r } : Object.fromEntries(cols.split(',').map(c => [c, r[c]])))
      return { ok: true, status: 200, body: out.slice(0, Number(u.searchParams.get('limit')) || 1e6).map(pick) }
    }
    if (method === 'POST') {
      const row = { ...(KEY[t][0] === 'id' ? { id: `10000000-0000-4000-8000-${String(++n).padStart(12, '0')}` } : {}), created_at: new Date(clock).toISOString(), ...JSON.parse(init.body) }
      const clash = db[t].some(r => same(KEY[t], r, row)), taken = (UNIQUE[t] || []).some(k => db[t].some(r => same(k, r, row)))
      if (clash && prefer.includes('ignore-duplicates')) return { ok: true, status: 200, body: [] }
      if (clash || taken) return { ok: false, status: 409, body: {} }
      db[t].push(row)
      return { ok: true, status: 201, body: [{ ...row }] }
    }
    const rows = db[t].filter(ok)
    if (method === 'DELETE') { db[t] = db[t].filter(r => !rows.includes(r)); return { ok: true, status: 200, body: [] } }
    const patch = JSON.parse(init.body)
    if (patch.handle && db.social_profiles.some(r => r.handle === patch.handle && !rows.includes(r))) return { ok: false, status: 409, body: {} }
    rows.forEach(r => Object.assign(r, patch))
    return { ok: true, status: 200, body: rows.map(r => ({ ...r })) }
  }
  const pushed = [], reports = []
  const links = friends.map(f => [...f])
  const social = makeSocial({
    sbJson, now: () => clock, notify: async (to, p) => { pushed.push([to, p.title, p.url]) }, langOf: async () => 'fr',
    friendIds: async u => links.filter(l => l.includes(u)).map(l => l.find(x => x !== u)),
    unfriend: async (a, b) => { const i = links.findIndex(l => l.includes(a) && l.includes(b)); if (i >= 0) links.splice(i, 1) },
    avatarsOf: async () => new Map([[B, { preset: 'flame' }]]), avOf: a => a?.preset, report: async r => { reports.push(r) },
  })
  const call = async (who, key, body = {}, q = '') => {
    clock += 1000
    return social.routes[key](new Request('http://x' + key.split(' ')[1] + q), { user: who ? { id: who } : null }, { json: (status, b) => ({ status, body: b }), readBody: async () => body })
  }
  const make = (who, handle, visibility = 'private', more = {}) => call(who, 'PUT /api/social/me', { handle, visibility, ...more })
  return { db, call, make, pushed, reports, social }
}
const STATS = { n: 12, streak: 3, level: 'advanced', unit: 'kg', best: [{ id: 'bench', w: 120, r: 1 }], recs: [], act: { dur: [1, 2, 3, 4, 5, 6, 7, 8] }, days: '0123' }
const POST = { title: 'Upper 2', d: '2026-12-24', dur: 78, vol: 11200, sets: 24, prs: [{ id: 'bench', w: 120, r: 1, up: 5 }] }

test('nobody can be found or opened before they make a profile, and everything asks to be signed in', async () => {
  const { call, make, social } = setup({ friends: [[A, B]] })
  for (const k of Object.keys(social.routes)) assert.equal((await call(null, k)).status, 401, k)
  assert.deepEqual((await call(A, 'GET /api/social/me')).body, { profile: null })
  await make(A, 'amine.fit')
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + B)).status, 404)
  assert.deepEqual((await call(A, 'GET /api/social/find')).body, { requests: [], people: [] })
})

test('a handle is checked and unique, and private or public must be chosen', async () => {
  const { make, call } = setup()
  assert.equal(cleanHandle(' @Amine.Fit '), 'amine.fit')
  for (const h of ['ab', '.abc', 'a b c', 'é'.repeat(4), 'x'.repeat(21)]) assert.equal((await make(A, h)).body.code, 'handle', h)
  assert.equal((await call(A, 'PUT /api/social/me', { handle: 'amine' })).body.code, 'visibility')
  assert.equal((await make(A, 'Amine')).status, 200)
  assert.equal((await make(B, 'amine')).body.code, 'taken')
  await make(B, 'yanis')
  assert.equal((await make(B, 'amine')).body.code, 'taken')
})

test('a private profile shows only its card until the follow is accepted', async () => {
  const { call, make, pushed } = setup()
  await make(A, 'amine'); await make(B, 'yanis', 'private', { bio: 'Force', stats: STATS })
  await call(B, 'POST /api/social/post', { wid: 'w1', data: POST })
  let p = (await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body
  assert.deepEqual([p.handle, p.bio, p.priv, p.full, p.n, p.av], ['yanis', 'Force', true, false, 12, 'flame'])
  assert.ok(!('stats' in p) && !('posts' in p) && !('lifts' in p))
  assert.equal((await call(A, 'GET /api/social/posts', {}, '?u=' + B)).status, 404)
  assert.equal((await call(A, 'GET /api/social/people', {}, '?u=' + B)).status, 404)
  assert.equal((await call(A, 'POST /api/social/follow', { id: B })).body.rel, 'pending')
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body.full, false)
  // Only B can accept; A cannot let itself in.
  assert.equal((await call(A, 'POST /api/social/accept', { id: B })).status, 404)
  assert.equal((await call(B, 'GET /api/social/me')).body.requests, 1)
  assert.equal((await call(B, 'GET /api/social/find')).body.requests[0].handle, 'amine')
  assert.equal((await call(B, 'POST /api/social/accept', { id: A })).status, 200)
  p = (await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body
  assert.deepEqual([p.rel, p.full, p.followers, p.stats.best[0].w, p.posts.length], ['ok', true, 1, 120, 1])
  assert.deepEqual(pushed.map(x => x[1]), ["Demande d'abonnement", 'Demande acceptée'])
  // Dropped as a follower: shut again.
  await call(B, 'POST /api/social/refuse', { id: A })
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body.full, false)
})

test('a public profile is open and followed at once; going public lets in who was waiting', async () => {
  const { call, make } = setup()
  await make(A, 'amine'); await make(B, 'yanis'); await make(C, 'sarah', 'public')
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body.full, true)
  assert.equal((await call(A, 'POST /api/social/follow', { id: C })).body.rel, 'ok')
  assert.equal('mutual' in (await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body, false)
  await call(C, 'POST /api/social/follow', { id: A }); await call(A, 'POST /api/social/accept', { id: C })
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body.mutual, true)
  await call(C, 'POST /api/social/unfollow', { id: A })
  await call(A, 'POST /api/social/follow', { id: B })
  await make(B, 'yanis', 'public')
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body.rel, 'ok')
  // Following asks for a profile of one's own.
  assert.equal((await call(D, 'POST /api/social/follow', { id: C })).body.code, 'no-profile')
  assert.equal((await call(A, 'POST /api/social/follow', { id: A })).status, 404)
})

test('posts: once per workout, and one for gymbros shows to gymbros only', async () => {
  const { call, make } = setup({ friends: [[A, B]] })
  await make(A, 'amine', 'public'); await make(B, 'yanis'); await make(C, 'sarah')
  assert.equal((await call(D, 'POST /api/social/post', { wid: 'w', data: POST })).body.code, 'no-profile')
  assert.equal((await call(A, 'POST /api/social/post', { wid: 'w1', data: { ...POST, sets: 0 } })).status, 400)
  const post = (await call(A, 'POST /api/social/post', { wid: 'w1', data: POST, body: 'Enfin 120', audience: 'gymbros' })).body.post
  assert.equal((await call(A, 'POST /api/social/post', { wid: 'w1', data: POST })).body.code, 'already')
  await call(A, 'POST /api/social/post', { wid: 'w2', data: POST })
  const seen = async who => (await call(who, 'GET /api/social/profile', {}, '?u=' + A)).body.posts.map(p => p.audience)
  assert.deepEqual(await seen(B), ['all', 'gymbros'])
  assert.deepEqual(await seen(C), ['all'])
  for (const [k, b] of [['POST /api/social/react', { id: post.id, emoji: '🔥' }], ['POST /api/social/comment', { id: post.id, text: 'x' }]]) assert.equal((await call(C, k, b)).status, 404, k)
  assert.equal((await call(C, 'GET /api/social/comments', {}, '?id=' + post.id)).status, 404)
  // Only its author deletes it.
  await call(B, 'POST /api/social/post/delete', { id: post.id })
  assert.deepEqual(await seen(B), ['all', 'gymbros'])
  await call(A, 'POST /api/social/post/delete', { id: post.id })
  assert.deepEqual(await seen(B), ['all'])
})

test('reactions and comments, and who may delete a comment', async () => {
  const { call, make, pushed } = setup()
  await make(A, 'amine', 'public'); await make(B, 'yanis'); await make(C, 'sarah')
  const { id: pid } = (await call(A, 'POST /api/social/post', { wid: 'w1', data: POST })).body.post
  assert.equal((await call(B, 'POST /api/social/react', { id: pid, emoji: '💩' })).status, 400)
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' }); await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  await call(C, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  let p = (await call(B, 'GET /api/social/profile', {}, '?u=' + A)).body.posts[0]
  assert.deepEqual([p.re, p.my], [{ '🔥': 2 }, ['🔥']])
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥', on: false })
  assert.equal((await call(D, 'POST /api/social/comment', { id: pid, text: 'salut' })).body.code, 'no-profile')
  const c = (await call(B, 'POST /api/social/comment', { id: pid, text: ' Propre ' })).body.id
  assert.deepEqual(pushed.at(-1), [A, 'yanis a commenté ta séance', '#/profile'])
  const list = async who => (await call(who, 'GET /api/social/comments', {}, '?id=' + pid)).body.comments
  assert.deepEqual((await list(C)).map(x => [x.body, x.by.handle, !!x.del]), [['Propre', 'yanis', false]])
  assert.equal((await list(A))[0].del, true)
  assert.equal((await call(C, 'POST /api/social/comment/delete', { id: c })).status, 404)
  assert.equal((await call(A, 'POST /api/social/comment/delete', { id: c })).status, 200)
  p = (await call(B, 'GET /api/social/profile', {}, '?u=' + A)).body.posts[0]
  assert.deepEqual([p.re, p.my, p.com], [{ '🔥': 1 }, [], 0])
})

test('a block hides each from the other everywhere and ends follows and the gymbro link', async () => {
  const { call, make, db, social } = setup({ friends: [[A, B]] })
  await make(A, 'amine', 'public'); await make(B, 'yanis', 'public'); await make(C, 'sarah', 'public')
  await call(A, 'POST /api/social/follow', { id: B }); await call(B, 'POST /api/social/follow', { id: A })
  const { id: pid } = (await call(C, 'POST /api/social/post', { wid: 'w1', data: POST })).body.post
  await call(B, 'POST /api/social/comment', { id: pid, text: 'moi' }); await call(B, 'POST /api/social/react', { id: pid, emoji: '💪' })
  await call(A, 'POST /api/social/block', { id: B })
  assert.equal(db.follows.length, 0)
  assert.equal(await social.isBlocked(B, A), true)
  assert.equal(await social.mayViewFace(B, A), false)
  for (const [x, y] of [[A, B], [B, A]]) {
    assert.equal((await call(x, 'GET /api/social/profile', {}, '?u=' + y)).status, 404)
    assert.equal((await call(x, 'POST /api/social/follow', { id: y })).status, 404)
  }
  assert.deepEqual((await call(B, 'GET /api/social/find', {}, '?q=ami')).body.people, [])
  // On someone else's post too.
  assert.deepEqual((await call(A, 'GET /api/social/comments', {}, '?id=' + pid)).body.comments, [])
  assert.deepEqual((await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body.posts[0].re, {})
  assert.deepEqual((await call(A, 'GET /api/social/blocked')).body.people.map(p => p.handle), ['yanis'])
  // The one blocked cannot lift it.
  await call(B, 'POST /api/social/unblock', { id: A })
  assert.equal(await social.isBlocked(A, B), true)
  await call(A, 'POST /api/social/unblock', { id: B })
  assert.equal((await call(B, 'GET /api/social/profile', {}, '?u=' + A)).status, 200)
})

test('search by handle, with what I am to each', async () => {
  const { call, make } = setup()
  await make(A, 'amine'); await make(B, 'yan_is'); await make(C, 'yanxis', 'public')
  await call(A, 'POST /api/social/follow', { id: C })
  const find = async q => (await call(A, 'GET /api/social/find', {}, '?q=' + encodeURIComponent(q))).body.people.map(p => [p.handle, p.rel])
  assert.deepEqual(await find('@Yan'), [['yan_is', ''], ['yanxis', 'ok']])
  assert.deepEqual(await find('yan_'), [['yan_is', '']])
  assert.deepEqual(await find('y'), [])
  assert.deepEqual(await find('am'), [])
})

test('a report quotes what was reported, and only of someone I can see', async () => {
  const { call, make, reports } = setup()
  await make(A, 'amine'); await make(B, 'yanis', 'public')
  const { id: pid } = (await call(B, 'POST /api/social/post', { wid: 'w1', data: POST, body: 'insulte' })).body.post
  assert.equal((await call(A, 'POST /api/social/report', { uid: B, post: pid, reason: 'abuse' })).status, 200)
  assert.equal(reports[0].text, 'Report (abuse): @yanis\n« insulte »')
  assert.deepEqual([reports[0].info.target, reports[0].info.post], [B, pid])
  assert.equal((await call(A, 'POST /api/social/report', { uid: D })).status, 404)
})

test('taking the profile down removes the posts, follows and words left', async () => {
  const { call, make, db } = setup()
  await make(A, 'amine', 'public'); await make(B, 'yanis', 'public')
  await call(A, 'POST /api/social/post', { wid: 'w1', data: POST }); await call(B, 'POST /api/social/follow', { id: A })
  await call(A, 'DELETE /api/social/me')
  assert.deepEqual([db.posts.length, db.follows.length, db.social_profiles.length], [0, 0, 1])
})

test('only what a profile may show is kept: no body weight, no unknown field', () => {
  const s = cleanStats({ ...STATS, bodyweight: 82, bw: 82, best: [{ id: 'bench', w: 120, r: 1, bodyweight: 80, d: '2026-12-01' }, { id: 'x' }], days: '9', act: 'x' })
  assert.deepEqual(Object.keys(s).sort(), ['act', 'best', 'days', 'level', 'n', 'recs', 'streak', 'unit'])
  assert.deepEqual([s.best, s.days, s.act.dur], [[{ id: 'bench', w: 120, u: 'kg', r: 1, d: '2026-12-01' }], '', [0, 0, 0, 0, 0, 0, 0, 0]])
  assert.deepEqual(cleanPost({ ...POST, note: 'secret', ex: [{ id: 'bench', w: 120, r: 1, sets: 4, note: 'x' }] }).ex, [{ id: 'bench', w: 120, u: 'kg', r: 1, sets: 4 }])
  assert.equal(cleanPost({ ...POST, d: 'hier' }), null)
  assert.equal(socialPush('en-US', 'follow', 'yanis').body, 'yanis follows you now')
})
