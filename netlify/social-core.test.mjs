// node --test social-core.test.mjs   (a tiny PostgREST in memory: no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSocial, cleanStats, cleanPost, socialPush, passedBy } from './social-core.mjs'

const id = c => `00000000-0000-4000-8000-00000000000${c}`
const A = id('a'), B = id('b'), C = id('c'), D = id('d')
const KEY = { social_profiles: ['uid'], follows: ['follower', 'followee'], posts: ['id'], post_reactions: ['post_id', 'uid', 'emoji'], post_comments: ['id'], user_blocks: ['uid', 'other'], social_hidden: ['uid', 'other', 'kind'], support_requests: ['id'] }
const UNIQUE = { social_profiles: [['handle']], posts: [['uid', 'wid']] }

function setup({ friends = [] } = {}) {
  const db = Object.fromEntries(Object.keys(KEY).map(k => [k, []]))
  let n = 0, clock = Date.parse('2026-12-24T10:00:00Z')
  const hit = (r, col, op, val) => {
    const v = r[col]
    if (op === 'not') return !hit(r, ...split(col + '.' + val))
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
      const row = { ...(KEY[t][0] === 'id' ? { id: `10000000-0000-4000-8000-${String(++n).padStart(12, '0')}` } : {}), created_at: new Date(clock).toISOString(), ...(t === 'social_profiles' ? { activity_seen: new Date(clock).toISOString(), react_push_at: null } : {}), ...JSON.parse(init.body) }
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
  for (const [a, b] of friends) for (const [follower, followee] of [[a, b], [b, a]]) db.follows.push({ follower, followee, status: 'ok', created_at: new Date(clock).toISOString() })
  const on = (a, b) => db.follows.some(f => f.follower === a && f.followee === b && f.status === 'ok')
  // How many times the database was waited for in a row: calls made together count once.
  let flying = 0, trips = 0
  const far = async (...a) => { if (!flying++) trips++; await new Promise(r => setTimeout(r, 2)); try { return await sbJson(...a) } finally { flying-- } }
  const social = makeSocial({
    sbJson: far, now: () => clock, notify: async (to, p) => { pushed.push([to, p.title, p.url]) }, langOf: async () => 'fr',
    friendIds: async u => [A, B, C, D].filter(x => on(u, x) && on(x, u)),
    users: async () => [A, B, C, D].map((x, i) => ({ id: x, user_metadata: { name: ['Amine', 'Yanis', 'Sarah', 'Karim'][i] } })),
    avatarsOf: async () => new Map([[B, { preset: 'flame' }]]), avOf: a => a?.preset, report: async r => { reports.push(r) }, isOwner: async u => u === D,
  })
  const call = async (who, key, body = {}, q = '') => {
    clock += 1000
    return social.routes[key](new Request('http://x' + key.split(' ')[1] + q), { user: who ? { id: who } : null }, { json: (status, b) => ({ status, body: b }), readBody: async () => body })
  }
  const make = (who, handle, visibility = 'private', more = {}) => call(who, 'PUT /api/social/me', { handle, visibility, ...more })
  const tripsOf = async fn => { trips = 0; await fn(); return trips }
  return { db, tripsOf, call, make, pushed, reports, social, wait: h => { clock += h * 3600e3 } }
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

test('opening a profile waits for the database twice, three times with posts, not once per question', async () => {
  const { call, make, tripsOf } = setup({ friends: [[A, B]] })
  await make(A, 'amine.lift'); await make(B, 'yanis.lift')
  assert.equal(await tripsOf(() => call(A, 'GET /api/social/me')), 1)
  assert.equal((await call(B, 'POST /api/social/post', { wid: 'w1', data: POST, audience: 'all' })).status, 200)
  assert.ok(await tripsOf(() => call(B, 'GET /api/social/me')) <= 2)
  assert.ok(await tripsOf(() => call(A, 'GET /api/social/profile', {}, '?u=' + B)) <= 3)
})

test('a username is checked and unique, and private or public must be chosen', async () => {
  const { make, call } = setup()
  for (const h of ['', 'sixsix', '.abcdefg', 'abc-defg', 'x'.repeat(21), 'ceo']) assert.equal((await make(A, h)).body.code, 'handle', h)
  assert.equal((await call(A, 'PUT /api/social/me', { handle: 'amine.lift' })).body.code, 'visibility')
  assert.equal((await make(A, 'Amine.Lift')).status, 200)
  assert.equal((await make(B, 'amine.lift')).body.code, 'taken')
  await make(B, 'yanis.lift')
  assert.equal((await make(B, 'amine.lift')).body.code, 'taken')
})

test('the founder’s username: three letters, in capitals, and for that account alone', async () => {
  const { make, call, db, social } = setup()
  assert.equal((await make(D, 'CEO', 'public')).body.profile.handle, 'CEO')
  assert.equal(db.social_profiles[0].handle, 'ceo')
  // Saved again as the app shows it, and seen by the others.
  assert.equal((await make(D, 'CEO', 'public', { bio: 'x' })).status, 200)
  await make(A, 'amine.lift')
  assert.deepEqual((await call(A, 'GET /api/social/find', {}, '?q=ceo')).body.people.map(p => p.handle), ['CEO'])
  assert.equal((await make(A, 'ceo')).body.code, 'taken')
  assert.equal((await make(A, 'ceo.fit')).body.code, 'reserved')
  // Given up for another, it still goes to nobody else, and its owner may take it back.
  assert.equal((await make(D, 'long.enough')).status, 200)
  assert.equal((await make(A, 'ceo')).body.code, 'handle')
  assert.equal((await social.refuseHandle('ceo')).code, 'handle')
  assert.equal((await make(D, 'ceo')).status, 200)
})

test('a taken username comes with others that are free; my own is mine', async () => {
  const { make, social } = setup()
  await make(A, 'amine.lift'); await make(B, 'amine.lift.gym')
  const no = await social.refuseHandle('amine.lift')
  assert.equal(no.code, 'taken')
  assert.equal(no.free.length, 3)
  assert.ok(!no.free.includes('amine.lift.gym') && no.free.every(h => h.startsWith('amine.lift')))
  assert.equal(await social.refuseHandle('amine.lift', A), null)
  assert.equal(await social.refuseHandle('amine.lifts'), null)
})

test('a private profile shows only its card until the follow is accepted', async () => {
  const { call, make, pushed } = setup()
  await make(A, 'amine.lift'); await make(B, 'yanis.lift', 'private', { bio: 'Force', stats: STATS })
  await call(B, 'POST /api/social/post', { wid: 'w1', data: POST })
  let p = (await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body
  assert.deepEqual([p.handle, p.bio, p.priv, p.full, p.n, p.av], ['yanis.lift', 'Force', true, false, 12, 'flame'])
  assert.ok(!('stats' in p) && !('posts' in p) && !('lifts' in p))
  assert.equal((await call(A, 'GET /api/social/posts', {}, '?u=' + B)).status, 404)
  assert.equal((await call(A, 'GET /api/social/people', {}, '?u=' + B)).status, 404)
  assert.equal((await call(A, 'POST /api/social/follow', { id: B })).body.rel, 'pending')
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body.full, false)
  // Only B can accept; A cannot let itself in.
  assert.equal((await call(A, 'POST /api/social/accept', { id: B })).status, 404)
  assert.equal((await call(B, 'GET /api/social/me')).body.requests, 1)
  assert.equal((await call(B, 'GET /api/social/find')).body.requests[0].handle, 'amine.lift')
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
  await make(A, 'amine.lift'); await make(B, 'yanis.lift'); await make(C, 'sarah.lift', 'public')
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body.full, true)
  assert.equal((await call(A, 'POST /api/social/follow', { id: C })).body.rel, 'ok')
  assert.equal('back' in (await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body, false)
  await call(C, 'POST /api/social/follow', { id: A }); await call(A, 'POST /api/social/accept', { id: C })
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body.back, true)
  await call(C, 'POST /api/social/unfollow', { id: A })
  await call(A, 'POST /api/social/follow', { id: B })
  await make(B, 'yanis.lift', 'public')
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + B)).body.rel, 'ok')
  // Following asks for a profile of one's own.
  assert.equal((await call(D, 'POST /api/social/follow', { id: C })).body.code, 'no-profile')
  assert.equal((await call(A, 'POST /api/social/follow', { id: A })).status, 404)
})

test('posts: once per workout, and one for gymbros shows to gymbros only', async () => {
  const { call, make } = setup({ friends: [[A, B]] })
  await make(A, 'amine.lift', 'public'); await make(B, 'yanis.lift'); await make(C, 'sarah.lift')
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
  await make(A, 'amine.lift', 'public'); await make(B, 'yanis.lift'); await make(C, 'sarah.lift')
  const { id: pid } = (await call(A, 'POST /api/social/post', { wid: 'w1', data: POST })).body.post
  assert.equal((await call(B, 'POST /api/social/react', { id: pid, emoji: '💩' })).status, 400)
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' }); await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  await call(C, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  let p = (await call(B, 'GET /api/social/profile', {}, '?u=' + A)).body.posts[0]
  assert.deepEqual([p.re, p.my], [{ '🔥': 2 }, ['🔥']])
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥', on: false })
  assert.equal((await call(D, 'POST /api/social/comment', { id: pid, text: 'salut' })).body.code, 'no-profile')
  const c = (await call(B, 'POST /api/social/comment', { id: pid, text: ' Propre ' })).body.id
  assert.deepEqual(pushed.at(-1), [A, 'yanis.lift a commenté ta séance', '#/p/' + pid])
  const list = async who => (await call(who, 'GET /api/social/comments', {}, '?id=' + pid)).body.comments
  assert.deepEqual((await list(C)).map(x => [x.body, x.by.handle, !!x.del]), [['Propre', 'yanis.lift', false]])
  assert.equal((await list(A))[0].del, true)
  assert.equal((await call(C, 'POST /api/social/comment/delete', { id: c })).status, 404)
  assert.equal((await call(A, 'POST /api/social/comment/delete', { id: c })).status, 200)
  p = (await call(B, 'GET /api/social/profile', {}, '?u=' + A)).body.posts[0]
  assert.deepEqual([p.re, p.my, p.com], [{ '🔥': 1 }, [], 0])
})

test('a block hides each from the other everywhere and ends follows and the gymbro link', async () => {
  const { call, make, db, social } = setup({ friends: [[A, B]] })
  await make(A, 'amine.lift', 'public'); await make(B, 'yanis.lift', 'public'); await make(C, 'sarah.lift', 'public')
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
  assert.deepEqual((await call(A, 'GET /api/social/blocked')).body.people.map(p => p.handle), ['yanis.lift'])
  // The one blocked cannot lift it.
  await call(B, 'POST /api/social/unblock', { id: A })
  assert.equal(await social.isBlocked(A, B), true)
  await call(A, 'POST /api/social/unblock', { id: B })
  assert.equal((await call(B, 'GET /api/social/profile', {}, '?u=' + A)).status, 200)
})

test('search by handle, with what I am to each', async () => {
  const { call, make } = setup()
  await make(A, 'amine.lift'); await make(B, 'yan_isa'); await make(C, 'yanxisa', 'public')
  await call(A, 'POST /api/social/follow', { id: C })
  const find = async q => (await call(A, 'GET /api/social/find', {}, '?q=' + encodeURIComponent(q))).body.people.map(p => [p.handle, p.rel])
  assert.deepEqual(await find('@Yan'), [['yan_isa', ''], ['yanxisa', 'ok']])
  assert.deepEqual(await find('yan_'), [['yan_isa', '']])
  assert.deepEqual(await find('y'), [])
  assert.deepEqual(await find('am'), [])
})

test('a report quotes what was reported, and only of someone I can see', async () => {
  const { call, make, reports } = setup()
  await make(A, 'amine.lift'); await make(B, 'yanis.lift', 'public')
  const { id: pid } = (await call(B, 'POST /api/social/post', { wid: 'w1', data: POST, body: 'insulte' })).body.post
  assert.equal((await call(A, 'POST /api/social/report', { uid: B, post: pid, reason: 'abuse' })).status, 200)
  assert.equal(reports[0].text, 'Report (abuse): @yanis.lift\n« insulte »')
  assert.deepEqual([reports[0].info.target, reports[0].info.post], [B, pid])
  assert.equal((await call(A, 'POST /api/social/report', { uid: D })).status, 404)
})

test('only what a profile may show is kept: no body weight, no unknown field', () => {
  const s = cleanStats({ ...STATS, bodyweight: 82, bw: 82, best: [{ id: 'bench', w: 120, r: 1, bodyweight: 80, d: '2026-12-01' }, { id: 'x' }], days: '9', act: 'x' })
  assert.deepEqual(Object.keys(s).sort(), ['act', 'best', 'days', 'level', 'n', 'recs', 'streak', 'unit'])
  assert.deepEqual([s.best, s.days, s.act.dur], [[{ id: 'bench', w: 120, u: 'kg', r: 1, d: '2026-12-01' }], '', [0, 0, 0, 0, 0, 0, 0, 0]])
  assert.deepEqual(cleanPost({ ...POST, note: 'secret', ex: [{ id: 'bench', w: 120, r: 1, sets: 4, note: 'x' }] }).ex, [{ id: 'bench', w: 120, u: 'kg', r: 1, sets: 4 }])
  assert.equal(cleanPost({ ...POST, d: 'hier' }), null)
  assert.equal(socialPush('en-US', 'follow', 'yanis.lift').body, 'yanis.lift follows you now')
})

const feedOf = async (call, who, q = '') => (await call(who, 'GET /api/social/feed', {}, q)).body

test('the feed: mine, my gymbros’ and the people I follow, newest first, never what I may not read', async () => {
  const { call, make } = setup({ friends: [[A, B]] })
  await make(A, 'amine.lift'); await make(B, 'yanis.lift'); await make(C, 'sarah.lift', 'public'); await make(D, 'karim.lift', 'public')
  const post = (who, wid, more = {}) => call(who, 'POST /api/social/post', { wid, data: POST, ...more })
  await post(A, 'a1'); await post(B, 'b1', { audience: 'gymbros' }); await post(C, 'c1'); await post(C, 'c2', { audience: 'gymbros' }); await post(D, 'd1')
  const uids = async () => (await feedOf(call, A)).posts.map(p => p.uid)
  assert.deepEqual(await uids(), [B, A])
  await call(A, 'POST /api/social/follow', { id: C })
  // C's post for gymbros and D's, whom A does not follow, stay out.
  assert.deepEqual(await uids(), [C, B, A])
  const f = await feedOf(call, A)
  assert.deepEqual([f.by.map(x => x.handle).sort(), f.me.handle, f.following, f.more], [['amine.lift', 'sarah.lift', 'yanis.lift'], 'amine.lift', 2, false])
  // Older than a given post: no second copy of what stands around the feed.
  const older = await feedOf(call, A, '?before=' + f.posts[1].at)
  assert.deepEqual([older.posts.map(p => p.uid), 'people' in older], [[A], false])
  // Put aside, then back.
  await call(A, 'POST /api/social/hide', { id: C, kind: 'feed' })
  assert.deepEqual(await uids(), [B, A])
  assert.equal((await call(A, 'GET /api/social/profile', {}, '?u=' + C)).body.muted, true)
  await call(A, 'POST /api/social/hide', { id: C, kind: 'feed', on: false })
  assert.deepEqual(await uids(), [C, B, A])
  await call(C, 'POST /api/social/block', { id: A })
  assert.deepEqual(await uids(), [B, A])
})

test('two who follow each other are gymbros, told once, until one of them stops', async () => {
  const { call, make, pushed, social, db } = setup()
  await make(A, 'amine.lift', 'public'); await make(B, 'yanis.lift')
  assert.deepEqual((await call(B, 'POST /api/social/follow', { id: A })).body, { rel: 'ok' })
  const card = async (who, kind) => (await call(who, 'GET /api/social/people', {}, '?kind=' + kind)).body.people.map(p => [p.handle, p.rel, !!p.back])
  assert.deepEqual(await card(A, 'followers'), [['yanis.lift', '', true]])
  assert.deepEqual((await feedOf(call, A)).people.map(p => [p.why.k, p.back]), [['follows', true]])
  // B is private: following back is asked, and B's yes makes them gymbros.
  assert.deepEqual((await call(A, 'POST /api/social/follow', { id: B })).body, { rel: 'pending' })
  assert.deepEqual((await call(B, 'POST /api/social/accept', { id: A })).body, { ok: true, gymbro: true })
  assert.deepEqual(pushed.at(-1).slice(0, 2), [A, 'Vous êtes gymbros'])
  assert.deepEqual([await card(A, 'followers'), await card(B, 'following')], [[['yanis.lift', 'ok', true]], [['amine.lift', 'ok', true]]])
  assert.equal((await call(A, 'GET /api/social/activity')).body.items.find(e => e.k === 'follow').gymbro, true)
  const post = (await call(A, 'POST /api/social/post', { wid: 'g1', data: POST, audience: 'gymbros' })).body.post
  assert.equal((await call(B, 'GET /api/social/post', {}, '?id=' + post.id)).status, 200)
  await call(B, 'POST /api/social/unfollow', { id: A })
  assert.equal((await call(B, 'GET /api/social/post', {}, '?id=' + post.id)).status, 404)
  // Back again: A is public and follows B still.
  assert.deepEqual((await call(B, 'POST /api/social/follow', { id: A })).body, { rel: 'ok', gymbro: true })
})

test('a gymbro who made no profile is in my own lists by name, and can be followed again', async () => {
  const { call, make } = setup({ friends: [[A, B]] })
  const mine = async () => (await call(A, 'GET /api/social/people', {}, '?kind=following')).body.people
  assert.deepEqual(await mine(), [{ id: B, handle: 'Yanis', bare: true, rel: 'ok', back: true }])
  await call(A, 'POST /api/social/unfollow', { id: B })
  assert.deepEqual(await mine(), [])
  assert.deepEqual((await call(A, 'POST /api/social/follow', { id: B })).body, { rel: 'ok', gymbro: true })
  // Someone else without a profile stays out of reach, and nobody else sees the name.
  assert.equal((await call(A, 'POST /api/social/follow', { id: C })).status, 404)
  await make(A, 'amine.lift', 'public')
  assert.deepEqual((await call(D, 'GET /api/social/people', {}, '?kind=following&u=' + A)).body.people, [])
  await call(B, 'POST /api/social/block', { id: A })
  assert.equal((await call(A, 'POST /api/social/follow', { id: B })).status, 404)
})

test('a request not accepted yet brings nothing to the feed, and no profile still reads gymbros', async () => {
  const { call, make } = setup({ friends: [[C, B]] })
  await make(A, 'amine.lift'); await make(B, 'yanis.lift')
  await call(B, 'POST /api/social/post', { wid: 'b1', data: POST })
  await call(A, 'POST /api/social/follow', { id: B })
  assert.deepEqual((await feedOf(call, A)).posts, [])
  const c = await feedOf(call, C)
  assert.deepEqual([c.posts.length, c.me, c.unread], [1, null, 0])
  assert.equal((await feedOf(call, B)).requests, 1)
})

test('suggestions say why, never someone followed, blocked or dismissed', async () => {
  const { call, make } = setup({ friends: [[A, B]] })
  await make(A, 'amine.lift', 'public'); await make(B, 'yanis.lift', 'public'); await make(C, 'sarah.lift'); await make(D, 'karim.lift', 'public')
  const why = async () => (await feedOf(call, A)).people.map(p => [p.handle, p.why])
  // B is a gymbro, so followed already.
  assert.deepEqual(await why(), [['karim.lift', { k: 'public' }]])
  await call(B, 'POST /api/social/follow', { id: C }); await call(C, 'POST /api/social/accept', { id: B })
  await call(D, 'POST /api/social/follow', { id: A })
  assert.deepEqual(await why(), [['karim.lift', { k: 'follows' }], ['sarah.lift', { k: 'via', n: 1, by: ['yanis.lift'] }]])
  await call(A, 'POST /api/social/hide', { id: D, kind: 'suggest' })
  assert.deepEqual((await why()).map(x => x[0]), ['sarah.lift'])
  assert.deepEqual((await call(A, 'GET /api/social/find')).body.people.map(p => p.handle), ['sarah.lift'])
  await call(C, 'POST /api/social/block', { id: A })
  assert.deepEqual(await why(), [])
  assert.equal((await call(A, 'POST /api/social/hide', { id: D, kind: 'x' })).status, 404)
})

test('one post opens with its comments and who reacted, for whoever may read it', async () => {
  const { call, make } = setup()
  await make(A, 'amine.lift'); await make(B, 'yanis.lift'); await make(C, 'sarah.lift')
  const { id: pid } = (await call(A, 'POST /api/social/post', { wid: 'w1', data: POST })).body.post
  assert.equal((await call(B, 'GET /api/social/post', {}, '?id=' + pid)).status, 404)
  await call(B, 'POST /api/social/follow', { id: A }); await call(A, 'POST /api/social/accept', { id: B })
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' }); await call(B, 'POST /api/social/react', { id: pid, emoji: '💪' })
  await call(B, 'POST /api/social/comment', { id: pid, text: 'Propre' })
  const r = (await call(B, 'GET /api/social/post', {}, '?id=' + pid)).body
  assert.deepEqual([r.by.handle, r.post.com, r.comments[0].body, r.n], ['amine.lift', 1, 'Propre', 1])
  assert.deepEqual([r.who[0].handle, [...r.who[0].emoji].sort()], ['yanis.lift', ['💪', '🔥'].sort()])
  assert.equal((await call(C, 'GET /api/social/post', {}, '?id=' + pid)).status, 404)
})

test('activity: requests, followers, comments, reactions grouped, with a mark until seen', async () => {
  const { call, make, db } = setup()
  await make(A, 'amine.lift'); await make(B, 'yanis.lift'); await make(C, 'sarah.lift', 'public')
  const { id: pid } = (await call(A, 'POST /api/social/post', { wid: 'w1', data: POST })).body.post
  await call(C, 'POST /api/social/follow', { id: A }); await call(B, 'POST /api/social/follow', { id: A }); await call(A, 'POST /api/social/accept', { id: B })
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' }); await call(B, 'POST /api/social/comment', { id: pid, text: 'Propre' })
  // C, still waiting, cannot react: put in by hand, as someone since refused.
  db.post_reactions.push({ post_id: pid, uid: C, emoji: '💪', created_at: '2026-12-24T11:00:00.000Z' })
  // My own reaction and comment are no news.
  await call(A, 'POST /api/social/react', { id: pid, emoji: '👏' }); await call(A, 'POST /api/social/comment', { id: pid, text: 'Merci' })
  const items = async () => (await call(A, 'GET /api/social/activity')).body.items
  const got = await items()
  assert.deepEqual(got.map(e => [e.k, e.n, e.by[0].handle, !!e.nw]).sort(), [['comment', 1, 'yanis.lift', true], ['follow', 1, 'yanis.lift', true], ['react', 2, 'sarah.lift', true], ['request', 1, 'sarah.lift', true]].sort())
  assert.deepEqual(got.find(e => e.k === 'comment').post, { id: pid, title: 'Upper 2', lift: { id: 'bench', w: 120, u: 'kg', r: 1, up: 5 } })
  assert.equal((await feedOf(call, A)).unread, 4)
  await call(A, 'POST /api/social/seen')
  db.post_reactions[db.post_reactions.length - 2].created_at = '2026-12-24T09:00:00.000Z'
  assert.equal((await items()).filter(e => e.k !== 'react').some(e => e.nw), false)
  assert.deepEqual((await call(D, 'GET /api/social/activity')).body, { items: [] })
})

test('a push for reactions once an hour at most, and none for my own', async () => {
  const { call, make, pushed, wait } = setup()
  await make(A, 'amine.lift', 'public'); await make(B, 'yanis.lift'); await make(C, 'sarah.lift')
  const { id: pid } = (await call(A, 'POST /api/social/post', { wid: 'w1', data: POST })).body.post
  await call(A, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  assert.deepEqual(pushed, [])
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  assert.deepEqual(pushed, [[A, 'yanis.lift a réagi à ta séance', '#/p/' + pid]])
  // Off and on again, or someone else within the hour: nothing more.
  await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥', on: false }); await call(B, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  await call(C, 'POST /api/social/react', { id: pid, emoji: '🔥' })
  assert.equal(pushed.length, 1)
  wait(2)
  await call(C, 'POST /api/social/react', { id: pid, emoji: '💪' })
  assert.deepEqual(pushed.at(-1)[1], 'sarah.lift et 1 autre ont réagi à ta séance')
})

test('someone went past my lift only when they were under it before', async () => {
  const best = [{ id: 'bench', w: 120, u: 'kg', r: 1 }]
  const past = (w, up, more = {}) => passedBy([{ id: 'bench', w, u: 'kg', r: 1, up, ...more }], best).length
  assert.deepEqual([past(122.5, 2.5), past(125, 10), past(130, 5), past(120, 5), past(125, 0), past(125, 10, { id: 'squat' }), past(270, 10, { u: 'lb' })], [1, 1, 0, 0, 0, 0, 1])
  const { call, make } = setup({ friends: [[A, B]] })
  await make(A, 'amine.lift', 'private', { stats: STATS }); await make(B, 'yanis.lift')
  await call(B, 'POST /api/social/post', { wid: 'b1', data: { ...POST, prs: [{ id: 'bench', w: 122.5, r: 1, up: 5 }] } })
  const e = (await call(A, 'GET /api/social/activity')).body.items[0]
  assert.deepEqual([e.k, e.by[0].handle, e.lift.w, e.gymbro], ['passed', 'yanis.lift', 122.5, true])
})
