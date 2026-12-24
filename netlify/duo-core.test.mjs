// node --test duo-core.test.mjs   (a tiny PostgREST in memory: no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDuo, cleanLive, cleanInviteCode, newInviteCode, pairOf } from './duo-core.mjs'

const PK = { gymbro_invites: ['code'], gymbros: ['a', 'b'], live_sessions: ['uid'] }
const USERS = [
  { id: '1aaa', email: 'ahmed@x.test', user_metadata: { name: 'Ahmed' } },
  { id: '2bbb', email: 'karim@x.test', user_metadata: { name: 'Karim' } },
  { id: '3ccc', email: 'yanis@x.test', user_metadata: { name: 'Yanis' } }
]

function fakeRest(users = USERS) {
  const tables = { gymbro_invites: [], gymbros: [], live_sessions: [] }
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
  return { tables, sbJson }
}

const json = (status, body) => ({ status, body })
const readBodyOf = body => async () => body
const call = (duo, key, uid, body = {}) => duo.routes[key]({}, { user: uid ? { id: uid } : null }, { json, readBody: readBodyOf(body) })

test('invite codes: eight letters and digits, without the ones that look alike', () => {
  const c = newInviteCode()
  assert.match(c, /^[A-HJ-NP-Z2-9]{8}$/)
  assert.equal(cleanInviteCode(' abcd-efgh '), 'ABCDEFGH')
  assert.deepEqual(pairOf('b', 'a'), ['a', 'b'])
})

test('add by name asks, the other accepts, and both see each other as gymbros', async () => {
  const { sbJson, tables } = fakeRest()
  const duo = makeDuo({ sbJson })
  const asked = await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'karim' })
  assert.equal(asked.status, 200)
  assert.deepEqual(asked.body.gymbro, { id: '2bbb', name: 'Karim', status: 'outgoing' })
  assert.equal(tables.gymbros[0].status, 'pending')
  assert.deepEqual((await call(duo, 'GET /api/gymbros', '2bbb')).body.gymbros, [{ id: '1aaa', name: 'Ahmed', status: 'incoming' }])
  // Asking again from the same side changes nothing.
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'Karim' })).body.gymbro.status, 'outgoing')
  // The one who asked cannot accept for the other.
  assert.equal((await call(duo, 'POST /api/gymbros/accept', '1aaa', { id: '2bbb' })).status, 404)
  assert.equal((await call(duo, 'POST /api/gymbros/accept', '2bbb', { id: '1aaa' })).status, 200)
  assert.deepEqual((await call(duo, 'GET /api/gymbros', '1aaa')).body.gymbros, [{ id: '2bbb', name: 'Karim', status: 'ok' }])
})

test('add by e-mail; asking someone who already asked you accepts; nobody and yourself are refused', async () => {
  const { sbJson } = fakeRest()
  const duo = makeDuo({ sbJson })
  await call(duo, 'POST /api/gymbros/add', '3ccc', { who: 'AHMED@x.test' })
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'yanis' })).body.gymbro.status, 'ok')
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'nobody' })).body.code, 'not-found')
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'Ahmed' })).body.code, 'self')
  assert.equal((await call(duo, 'POST /api/gymbros/add', null, { who: 'Karim' })).status, 401)
  // A friend's e-mail is never in the answers.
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
  assert.equal(tables.gymbros[0].status, 'ok')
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
  assert.deepEqual(list.map(x => [x.name, x.used, x.by || '']), [['Sam', false, ''], ['Mehdi', true, 'Karim']])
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
  const { sbJson } = fakeRest()
  let now = Date.parse('2026-12-17T18:00:00Z')
  const duo = makeDuo({ sbJson, now: () => now })
  await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'Karim' })
  await call(duo, 'POST /api/gymbros/accept', '2bbb', { id: '1aaa' })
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
  // Removing the gymbro ends the sharing.
  await call(duo, 'PUT /api/live', '2bbb', { data })
  await call(duo, 'POST /api/gymbros/remove', '1aaa', { id: '2bbb' })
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
  for (const who of ['Karim', 'Yanis']) {
    const other = USERS.find(u => u.user_metadata.name === who).id
    await call(duo, 'POST /api/gymbros/add', '1aaa', { who })
    await call(duo, 'POST /api/gymbros/accept', other, { id: '1aaa' })
  }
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
  await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'Karim' })
  await call(duo, 'POST /api/gymbros/accept', '2bbb', { id: '1aaa' })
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
  await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'Karim' })
  await call(duo, 'POST /api/gymbros/accept', other, { id: '1aaa' })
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

test('asked from a profile, by id: only between two who follow each other', async () => {
  const { sbJson, tables } = fakeRest()
  let mutual = false
  const duo = makeDuo({ sbJson, isMutual: async () => mutual })
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { id: '2bbb' })).status, 404)
  mutual = true
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { id: '2bbb' })).body.gymbro.status, 'outgoing')
  assert.equal(tables.gymbros.length, 1)
})

test('someone blocked is nobody when added by name', async () => {
  const { sbJson, tables } = fakeRest()
  const duo = makeDuo({ sbJson, isBlocked: async (a, b) => [a, b].sort().join() === '1aaa,2bbb' })
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'karim' })).status, 404)
  assert.equal((await call(duo, 'POST /api/gymbros/add', '1aaa', { who: 'yanis' })).status, 200)
  assert.equal(tables.gymbros.length, 1)
})
