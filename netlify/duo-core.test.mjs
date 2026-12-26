// node --test duo-core.test.mjs   (a tiny PostgREST in memory: no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDuo, cleanLive, cleanInviteCode, newInviteCode } from './duo-core.mjs'

const PK = { gymbro_invites: ['code'], follows: ['follower', 'followee'], live_sessions: ['uid'], social_profiles: ['uid'] }
const USERS = [
  { id: '1aaa', email: 'ahmed@x.test', user_metadata: { name: 'Ahmed' } },
  { id: '2bbb', email: 'karim@x.test', user_metadata: { name: 'Karim' } },
  { id: '3ccc', email: 'yanis@x.test', user_metadata: { name: 'Yanis' } }
]

function fakeRest(users = USERS) {
  const tables = { gymbro_invites: [], follows: [], live_sessions: [], social_profiles: [] }
  const keyOf = (t, row) => PK[t].map(k => row[k] ?? '').join('|')
  const test1 = (row, col, op, val) => {
    const v = row[col]
    if (op === 'eq') return String(v) === val
    if (op === 'gte') return String(v) >= val
    if (op === 'is') return val === 'null' ? v == null : false
    if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').includes(String(v))
    throw new Error('op ' + op)
  }
  const matches = (row, params) => params.every(([k, raw]) => {
    if (k === 'select' || k === 'order' || k === 'limit') return true
    if (k === 'or') return raw.replace(/^\(|\)$/g, '').split(',').some(p => { const [c, op, ...v] = p.split('.'); return test1(row, c, op, v.join('.')) })
    const [op, ...v] = raw.split('.')
    return test1(row, k, op, v.join('.'))
  })
  async function sbJson(path, init = {}) {
    const u = new URL('http://x' + path)
    if (u.pathname === '/auth/v1/admin/users') return { ok: true, status: 200, body: { users } }
    const t = u.pathname.replace('/rest/v1/', '')
    if (t === 'rpc/gymbro_ids') {
      const me = JSON.parse(init.body).u, on = (a, b) => tables.follows.some(f => f.follower === a && f.followee === b && f.status === 'ok')
      return { ok: true, status: 200, body: users.map(x => x.id).filter(x => on(me, x) && on(x, me)) }
    }
    const rows = tables[t]
    const params = [...u.searchParams]
    const method = init.method || 'GET'
    const prefer = init.headers?.Prefer || ''
    if (method === 'GET') return { ok: true, status: 200, body: rows.filter(r => matches(r, params)).map(r => ({ ...r })) }
    if (method === 'POST') {
      const row = JSON.parse(init.body)
      const i = rows.findIndex(r => keyOf(t, r) === keyOf(t, row))
      if (i >= 0) {
        if (prefer.includes('merge-duplicates')) rows[i] = { ...rows[i], ...row }
        else if (!prefer.includes('ignore-duplicates')) return { ok: false, status: 409, body: {} }
      } else rows.push(row)
      return { ok: true, status: 201, body: [] }
    }
    if (method === 'PATCH') {
      const hit = rows.filter(r => matches(r, params))
      hit.forEach(r => Object.assign(r, JSON.parse(init.body)))
      return { ok: true, status: 200, body: hit.map(r => ({ ...r })) }
    }
    if (method === 'DELETE') {
      tables[t] = rows.filter(r => !matches(r, params))
      return { ok: true, status: 200, body: [] }
    }
  }
  // Two who follow each other.
  const pals = (a, b) => tables.follows.push({ follower: a, followee: b, status: 'ok' }, { follower: b, followee: a, status: 'ok' })
  return { tables, sbJson, pals }
}

const json = (status, body) => ({ status, body })
const readBodyOf = body => async () => body
const call = (duo, key, uid, body = {}) => duo.routes[key]({}, { user: uid ? { id: uid } : null }, { json, readBody: readBodyOf(body) })

test('invite codes: eight letters and digits, without the ones that look alike', () => {
  const c = newInviteCode()
  assert.match(c, /^[A-HJ-NP-Z2-9]{8}$/)
  assert.equal(cleanInviteCode(' abcd-efgh '), 'ABCDEFGH')
})

test('gymbros are two who follow each other, by the handle they chose or their sign-up name', async () => {
  const { sbJson, tables, pals } = fakeRest()
  const duo = makeDuo({ sbJson, avatarsOf: async () => new Map([['3ccc', 'flame']]), avOf: a => a })
  assert.deepEqual((await call(duo, 'GET /api/gymbros', '1aaa')).body.gymbros, [])
  tables.follows.push({ follower: '1aaa', followee: '2bbb', status: 'ok' }, { follower: '2bbb', followee: '1aaa', status: 'pending' })
  assert.deepEqual((await call(duo, 'GET /api/gymbros', '1aaa')).body.gymbros, [])
  tables.follows[1].status = 'ok'
  pals('1aaa', '3ccc')
  tables.social_profiles.push({ uid: '2bbb', handle: 'krm.lift' })
  assert.deepEqual((await call(duo, 'GET /api/gymbros', '1aaa')).body.gymbros, [{ id: '2bbb', name: 'krm.lift', handle: 'krm.lift' }, { id: '3ccc', name: 'Yanis', av: 'flame' }])
  assert.deepEqual((await call(duo, 'GET /api/gymbros', '2bbb')).body.gymbros, [{ id: '1aaa', name: 'Ahmed' }])
  assert.equal((await call(duo, 'GET /api/gymbros', null)).status, 401)
  assert.doesNotMatch(JSON.stringify((await call(duo, 'GET /api/gymbros', '1aaa')).body), /@/)
})

test('an invite is used once and links the new account to whoever made it', async () => {
  const { sbJson, tables } = fakeRest()
  const duo = makeDuo({ sbJson })
  const { code } = (await call(duo, 'POST /api/gymbros/invite', '1aaa')).body
  assert.equal(code.length, 8)
  const inv = await duo.openInvite(code.toLowerCase())
  assert.equal(inv.from_uid, '1aaa')
  assert.equal(await duo.useInvite(inv, '2bbb'), true)
  assert.deepEqual(tables.follows.map(f => [f.follower, f.followee, f.status]), [['1aaa', '2bbb', 'ok'], ['2bbb', '1aaa', 'ok']])
  assert.equal(await duo.openInvite(code), null)
  assert.equal(await duo.useInvite(inv, '3ccc'), false)
  assert.equal(await duo.openInvite('NOPE'), null)
})

test('invites: as many as wanted, each named, listed with who used it, cancelled when unused', async () => {
  const { sbJson, tables } = fakeRest()
  let t = 0
  const duo = makeDuo({ sbJson, now: () => 1e12 + (t += 1000) })
  const mehdi = (await call(duo, 'POST /api/gymbros/invite', '1aaa', { name: '  Mehdi ' })).body
  const sam = (await call(duo, 'POST /api/gymbros/invite', '1aaa', { name: 'Sam' })).body
  assert.equal(mehdi.name, 'Mehdi')
  assert.notEqual(mehdi.code, sam.code)
  assert.equal(tables.gymbro_invites.length, 2)
  // Karim signs up with Mehdi's code (it was handed on): the list says so.
  const inv = await duo.openInvite(mehdi.code)
  await duo.useInvite(inv, '2bbb')
  const list = (await call(duo, 'GET /api/gymbros/invites', '1aaa')).body.invites
  assert.deepEqual(list.map(x => [x.name, !!x.used, x.by || '', x.uid || '']), [['Sam', false, '', ''], ['Mehdi', true, 'Karim', '2bbb']])
  // Someone else sees none of them, and cannot cancel them.
  assert.deepEqual((await call(duo, 'GET /api/gymbros/invites', '3ccc')).body.invites, [])
  await call(duo, 'POST /api/gymbros/invite/cancel', '3ccc', { code: sam.code })
  assert.equal(tables.gymbro_invites.length, 2)
  // A used one stays; an open one goes.
  await call(duo, 'POST /api/gymbros/invite/cancel', '1aaa', { code: mehdi.code })
  await call(duo, 'POST /api/gymbros/invite/cancel', '1aaa', { code: sam.code })
  assert.deepEqual(tables.gymbro_invites.map(x => x.name), ['Mehdi'])
})

test('open invites are capped at thirty', async () => {
  const { sbJson, tables } = fakeRest()
  const duo = makeDuo({ sbJson })
  for (let i = 0; i < 30; i++) assert.equal((await call(duo, 'POST /api/gymbros/invite', '1aaa', { name: 'x' + i })).status, 200)
  assert.equal((await call(duo, 'POST /api/gymbros/invite', '1aaa', { name: 'one more' })).status, 429)
  assert.equal(tables.gymbro_invites.length, 30)
})

test('live sessions: only gymbros see them, stale ones disappear, finishing removes it', async () => {
  const { sbJson, tables, pals } = fakeRest()
  let now = Date.parse('2026-12-17T18:00:00Z')
  const duo = makeDuo({ sbJson, now: () => now })
  pals('1aaa', '2bbb')
  const data = { name: 'Lower 2', start: now, unit: 'kg', cur: '0032', ex: [{ id: '0032', sets: [{ w: 140, r: 6 }, { junk: 1 }] }], extra: 'x' }
  assert.equal((await call(duo, 'PUT /api/live', '2bbb', { data })).status, 200)
  const seen = (await call(duo, 'GET /api/live/gymbros', '1aaa')).body.live
  assert.equal(seen.length, 1)
  assert.equal(seen[0].name, 'Karim')
  assert.deepEqual(seen[0].data.ex, [{ id: '0032', sets: [{ w: 140, r: 6, sec: null }] }])
  assert.equal(seen[0].data.extra, undefined)
  // Yanis is not their gymbro.
  assert.deepEqual((await call(duo, 'GET /api/live/gymbros', '3ccc')).body.live, [])
  now += 4 * 60 * 60 * 1000
  assert.deepEqual((await call(duo, 'GET /api/live/gymbros', '1aaa')).body.live, [])
  now -= 4 * 60 * 60 * 1000
  await call(duo, 'DELETE /api/live', '2bbb')
  assert.deepEqual((await call(duo, 'GET /api/live/gymbros', '1aaa')).body.live, [])
  // One of them stops following: nothing is shared any more, either way.
  await call(duo, 'PUT /api/live', '2bbb', { data })
  tables.follows = tables.follows.filter(f => f.follower !== '2bbb')
  assert.deepEqual((await call(duo, 'GET /api/live/gymbros', '1aaa')).body.live, [])
})

test('cleanLive drops what is not a session and refuses one too large', () => {
  assert.equal(cleanLive(null), null)
  assert.equal(cleanLive([]), null)
  const big = { ex: Array.from({ length: 40 }, (_, i) => ({ id: 'x'.repeat(60) + i, sets: Array.from({ length: 30 }, () => ({ w: 100, r: 10, sec: 60 })) })) }
  assert.equal(cleanLive(big), null)
  assert.deepEqual(cleanLive({ unit: 'lb', ex: [{ id: 'a', sets: [{ w: -1 }] }] }), { name: '', start: null, unit: 'lb', cur: '', ex: [{ id: 'a', sets: [] }] })
})

test('a session together: the invite reaches only that gymbro, with a push, and the join comes back', async () => {
  const db = fakeRest()
  const sent = []
  const duo = makeDuo({ sbJson: db.sbJson, notify: async (uid, p) => { sent.push([uid, p]); return 1 }, langOf: async () => 'fr' })
  db.pals('1aaa', '2bbb'); db.pals('1aaa', '3ccc')
  const plan = [{ id: '2289', sets: 3, reps: 10, rest: 90, junk: 'x' }, { nope: 1 }]
  const r = await call(duo, 'POST /api/live/invite', '1aaa', { to: '2bbb', title: 'Upper 3', plan })
  assert.equal(r.status, 200)
  assert.equal(sent.length, 1)
  assert.equal(sent[0][0], '2bbb')
  assert.match(sent[0][1].title, /^Ahmed t'invite/)
  // No chat hooked up: the notification opens Home, where the card is.
  assert.equal(sent[0][1].url, '#/home')
  const forB = (await call(duo, 'GET /api/live/gymbros', '2bbb')).body.live
  assert.deepEqual(forB[0].invite.plan, [{ id: '2289', sets: 3, reps: 10, rest: 90 }])
  assert.equal(forB[0].invite.title, 'Upper 3')
  assert.equal(forB[0].data.invite, undefined)
  const forC = (await call(duo, 'GET /api/live/gymbros', '3ccc')).body.live
  assert.equal(forC[0].invite, undefined)
  // Karim says yes: his live row carries the join, and Ahmed sees it was for him.
  assert.equal((await call(duo, 'PUT /api/live', '2bbb', { data: { name: 'Upper 3', start: 1, ex: [], join: '1aaa' } })).status, 200)
  const forA = (await call(duo, 'GET /api/live/gymbros', '1aaa')).body.live
  assert.equal(forA.find(x => x.id === '2bbb').joined, true)
  assert.equal(forA.find(x => x.id === '2bbb').data.join, undefined)
  // Not a gymbro, or nothing to do: refused.
  assert.equal((await call(duo, 'POST /api/live/invite', '2bbb', { to: '3ccc', title: 'x', plan })).status, 404)
  assert.equal((await call(duo, 'POST /api/live/invite', '1aaa', { to: '2bbb', title: 'x', plan: [] })).status, 400)
})

test('a session together asked for while mine already runs keeps my sets and the invitation', async () => {
  const db = fakeRest()
  const duo = makeDuo({ sbJson: db.sbJson, notify: async () => 1, langOf: async () => 'fr' })
  db.pals('1aaa', '2bbb')
  const session = { name: 'Lower 2', start: 5, unit: 'kg', cur: '0251', ex: [{ id: '0251', sets: [{ w: 30, r: 8 }] }] }
  const plan = [{ id: '0251', sets: 3, reps: 8 }]
  const r = await call(duo, 'POST /api/live/invite', '1aaa', { to: '2bbb', title: 'Lower 2', plan, session })
  assert.equal(r.status, 200)
  assert.equal(typeof r.body.at, 'number')
  const forB = (await call(duo, 'GET /api/live/gymbros', '2bbb')).body.live[0]
  assert.equal(forB.invite.title, 'Lower 2')
  assert.deepEqual(forB.data.ex, [{ id: '0251', sets: [{ w: 30, r: 8, sec: null }] }])
  assert.equal(forB.data.start, 5)
  // My next set keeps the invitation on my row until it is answered.
  assert.equal((await call(duo, 'PUT /api/live', '1aaa', { data: { ...session, invite: { to: '2bbb', title: 'Lower 2', plan, at: r.body.at } } })).status, 200)
  assert.equal((await call(duo, 'GET /api/live/gymbros', '2bbb')).body.live[0].invite.plan.length, 1)
})

test('a session together: the invitation is also written into our chat, and its push opens it', async () => {
  const db = fakeRest()
  const sent = [], posted = []
  const duo = makeDuo({
    sbJson: db.sbJson, notify: async (uid, p) => { sent.push([uid, p]); return 1 }, langOf: async () => 'fr',
    onInvite: async (...a) => { posted.push(a); return 'c0nv' }
  })
  const other = USERS.find(u => u.user_metadata.name === 'Karim').id
  db.pals('1aaa', other)
  const r = await call(duo, 'POST /api/live/invite', '1aaa', { to: other, title: 'Lower 2', plan: [{ id: '2289', sets: 3, reps: 10 }] })
  assert.equal(r.status, 200)
  assert.equal(r.body.conv, 'c0nv')
  assert.deepEqual(posted[0].slice(0, 3), ['1aaa', other, 'Lower 2'])
  assert.equal(posted[0][3], r.body.at)
  assert.equal(posted[0][4], 'fr')
  assert.equal(sent[0][1].url, '#/chat/c0nv')
  // The chat failing never stops the invitation.
  const duo2 = makeDuo({ sbJson: db.sbJson, notify: async (uid, p) => { sent.push([uid, p]); return 1 }, onInvite: async () => { throw new Error('down') } })
  const r2 = await call(duo2, 'POST /api/live/invite', '1aaa', { to: other, title: 'Lower 2', plan: [{ id: '2289', sets: 3, reps: 10 }] })
  assert.equal(r2.status, 200)
  assert.equal(sent.at(-1)[1].url, '#/home')
})
