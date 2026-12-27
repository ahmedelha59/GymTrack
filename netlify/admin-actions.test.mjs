// node --test admin-actions.test.mjs   (no network, no keys): what the owner can do from the panel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAdmin, peopleOf, audience, cleanSettings, cleanCode } from './admin-core.mjs'
import { makeHandler } from './api-core.mjs'

const id = n => '00000000-0000-4000-8000-00000000000' + n
const BOSS = { id: id(0), email: 'boss@x.ch', user_metadata: { name: 'Boss' }, handle: 'ceo', created_at: '2026-12-01T00:00:00Z' }
const users = () => [BOSS,
  { id: id(1), email: 'a@x.ch', user_metadata: { name: 'Ana' }, handle: 'ana.lift', created_at: '2026-12-01T00:00:00Z' },
  { id: id(2), email: 'b@x.ch', user_metadata: { name: 'old.name@x.ch' }, created_at: '2026-12-01T00:00:00Z' }]

/** The panel over tables kept in memory; its password door is already open. */
async function panel(tables = {}) {
  const calls = [], sent = [], wrote = [], list = users(), clock = { t: Date.parse('2026-12-26T12:00:00Z') }
  const admin = makeAdmin({
    ownerEmail: 'boss@x.ch', secret: 'k', now: () => clock.t, users: async () => list, checkPassword: async () => 'ok',
    write: async (from, to, text) => { if (!text) return ''; wrote.push([from, to, text]); return 'conv-1' },
    notify: async (uid, p) => { sent.push([uid, p]); return uid === id(2) ? 0 : 1 },
    sbJson: async (path, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : undefined, m = init.method || 'GET', name = path.replace(/^\/rest\/v1\/(rpc\/)?/, '').split('?')[0]
      calls.push([m, name, body])
      const f = tables[m + ' ' + name] ?? tables[name]
      return { ok: true, status: 200, body: typeof f === 'function' ? f(body, path) : f ?? [] }
    }
  })
  let cookie = ''
  const call = async (key, body, who = BOSS) => {
    const res = await admin.routes[key](new Request('https://gym.test' + key.split(' ')[1], { headers: { cookie } }), { user: who }, { json: (status, b) => new Response(JSON.stringify(b), { status }), readBody: async () => body || {} })
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie
    return { status: res.status, body: await res.json() }
  }
  assert.equal((await call('POST /api/admin/open', { password: 'x' })).status, 200)
  calls.length = 0
  const logged = () => calls.filter(c => c[1] === 'admin_log').map(c => [c[2].action, c[2].detail])
  return { admin, call, calls, sent, wrote, logged, clock, list }
}
const ACTIONS = ['write', 'limit', 'suspend', 'reset', 'delete', 'settings', 'announce', 'support'].map(a => 'POST /api/admin/' + a).concat('GET /api/admin/support', 'GET /api/admin/log')

test('nothing can be done without the password, nor by anyone else', async () => {
  const { admin, calls } = await panel()
  for (const k of ACTIONS) for (const [who, status] of [[BOSS, 403], [users()[1], 404], [null, 404]]) {
    const r = await admin.routes[k](new Request('https://gym.test/x'), { user: who }, { json: (s, b) => new Response(JSON.stringify(b), { status: s }), readBody: async () => ({ uid: id(1), id: id(1), text: 'x', to: 'all', off: true }) })
    assert.equal(r.status, status, k)
  }
  assert.equal(calls.length, 0)
})

test('the owner cannot lock themself out, and an account must exist', async () => {
  const { call, calls } = await panel()
  for (const a of ['write', 'suspend', 'reset', 'delete']) assert.equal((await call('POST /api/admin/' + a, { uid: BOSS.id, off: true, name: 'CEO', text: 'x' })).body.code, 'self', a)
  for (const uid of [id(9), 'x', undefined, '../users']) assert.equal((await call('POST /api/admin/delete', { uid, name: '' })).status, 404)
  assert.equal(calls.length, 0)
})

test('write, limit, suspend and restore, each one kept in the log', async () => {
  const { call, calls, wrote, logged } = await panel()
  assert.equal((await call('POST /api/admin/write', { uid: id(1), text: 'Salut' })).body.c, 'conv-1')
  assert.equal((await call('POST /api/admin/write', { uid: id(1), text: '' })).status, 400)
  assert.deepEqual(wrote, [[BOSS.id, id(1), 'Salut']])
  for (const day of [5, 0, null]) assert.equal((await call('POST /api/admin/limit', { uid: id(1), day })).status, 200)
  for (const day of [-1, 1.5, '5', undefined, 5000]) assert.equal((await call('POST /api/admin/limit', { uid: id(1), day })).status, 400)
  assert.deepEqual(calls.filter(c => c[1] === 'admin_users').map(c => c[2].coach_day), [5, 0, null])
  await call('POST /api/admin/suspend', { uid: id(2), off: true })
  await call('POST /api/admin/suspend', { uid: id(2), off: false })
  assert.deepEqual(calls.filter(c => c[0] === 'PUT').map(c => [c[1], c[2].ban_duration]), [['/auth/v1/admin/users/' + id(2), '876000h'], ['/auth/v1/admin/users/' + id(2), 'none']])
  assert.deepEqual(logged().map(x => [x[0], x[1].who]), [['write', 'ana.lift'], ['limit', 'ana.lift'], ['limit', 'ana.lift'], ['limit', 'ana.lift'], ['suspend', 'old.name'], ['restore', 'old.name']])
})

test('deleting asks for the name, typed back', async () => {
  const { call, calls } = await panel()
  for (const name of ['', 'ana', 'Ana', undefined]) assert.equal((await call('POST /api/admin/delete', { uid: id(1), name })).body.code, 'confirm-name')
  assert.ok(!calls.some(c => c[0] === 'DELETE'))
  assert.equal((await call('POST /api/admin/delete', { uid: id(1), name: ' Ana.Lift ' })).status, 200)
  assert.deepEqual(calls.filter(c => c[0] === 'DELETE').map(c => c[1]), ['/auth/v1/admin/users/' + id(1)])
})

test('a reset code is shown once, kept only as a hash, and is good for one person', async () => {
  const { call, calls, admin, logged } = await panel({ reset_take: b => b.h === calls.find(c => c[1] === 'reset_codes')[2].hash })
  const { body: { code } } = await call('POST /api/admin/reset', { uid: id(1) })
  assert.match(code, /^[A-HJ-KM-NP-Z2-9]{5}-[A-HJ-KM-NP-Z2-9]{5}$/)
  const row = calls.find(c => c[1] === 'reset_codes')[2]
  assert.ok(!JSON.stringify(calls).includes(cleanCode(code)) && !JSON.stringify(logged()).includes(code))
  assert.equal(row.expires_at, '2026-12-27T12:00:00.000Z')
  assert.equal(await admin.takeCode(id(1), code.toLowerCase()), true)
  assert.equal(await admin.takeCode(id(2), code), false)
  assert.equal(await admin.takeCode(id(1), 'AAAAA-AAAAA'), false)
  assert.equal(await admin.takeCode(id(1), ''), false)
})

test('support: read, answered in the person\'s messages, closed and opened again', async () => {
  const row = { id: id(5), uid: id(1), topic: 'bug', body: 'help', info: { platform: 'iPhone' }, status: 'open', created_at: '2026-12-26T10:00:00Z', conv_id: 'c' }
  const { call, calls, wrote, logged } = await panel({ 'GET support_requests': (b, path) => (path.includes('eq.done') ? [] : [row]) })
  assert.deepEqual((await call('GET /api/admin/support')).body.list, [{ id: id(5), uid: id(1), topic: 'bug', body: 'help', info: { platform: 'iPhone' }, done: false, at: row.created_at, c: 'c' }])
  await call('POST /api/admin/support', { id: id(5), text: ' Corrigé ' })
  await call('POST /api/admin/support', { id: id(5) })
  await call('POST /api/admin/support', { id: id(5), done: false })
  assert.equal((await call('POST /api/admin/support', { id: 'x' })).status, 404)
  assert.deepEqual(wrote, [[BOSS.id, id(1), 'Corrigé']])
  assert.deepEqual(calls.filter(c => c[0] === 'PATCH').map(c => c[2].status), ['done', 'done', 'open'])
  assert.deepEqual(logged().map(x => x[0]), ['support-answer', 'support-done', 'support-open'])
})

test('an announcement reaches those who take notifications, of the state asked for', async () => {
  const data = { today: '2026-12-26', work: { [id(1)]: { n: 3, last: '2026-12-26', days: { '2026-12-26': 1 } } }, push: [id(0), id(1), id(2)] }
  const { call, sent, logged, list } = await panel({ admin_data: data })
  assert.deepEqual((await call('POST /api/admin/announce', { text: ' La V2 est là ', to: 'all' })).body, { sent: 2, of: 3 })
  assert.deepEqual(sent[1], [id(1), { title: 'GymTrack', body: 'La V2 est là', tag: 'gt-announce', url: '#/home' }])
  assert.deepEqual((await call('POST /api/admin/announce', { text: 'x', to: 'reg' })).body, { sent: 1, of: 1 })
  for (const b of [{ text: '', to: 'all' }, { text: 'x', to: 'nobody' }, { text: 'x' }]) assert.equal((await call('POST /api/admin/announce', b)).status, 400)
  assert.deepEqual(logged()[0], ['announce', { to: 'all', text: 'La V2 est là', sent: 2 }])
  list[1].banned_until = '2099-01-01T00:00:00Z'
  const people = peopleOf(data, list, Date.parse('2026-12-26T12:00:00Z'), new Map([[id(2), 0]]))
  assert.deepEqual(audience(people, 'all').map(p => p.id), [id(0), id(2)])
  assert.deepEqual([people[1].off, people[2].lim, 'lim' in people[0]], [true, 0, false])
})

test('the switches: only what is known is written, and they are read at most every 30 s', async () => {
  assert.equal(cleanSettings({ admin: true, signups: 'no' }), null)
  assert.deepEqual(cleanSettings({ signups: false, note: ' Retour à 18 h ', coach_budget: 9.999, id: 2 }), { signups: false, note: 'Retour à 18 h', coach_budget: 10 })
  assert.deepEqual(cleanSettings({ coach_budget: null }), { coach_budget: null })
  assert.equal(cleanSettings({ coach_budget: -1 }), null)
  let db = { signups: true, invites: true, coach: true, maintenance: false, note: '', coach_budget: '5.00' }
  const { call, admin, calls, clock } = await panel({ 'GET app_settings': () => [db], 'POST app_settings': b => { db = { ...db, ...b } } })
  const reads = () => calls.filter(c => c[0] === 'GET' && c[1] === 'app_settings').length
  assert.equal((await admin.settings()).coach_budget, 5)
  await Promise.all([admin.settings(), admin.settings()])
  assert.equal(reads(), 1)
  assert.equal((await call('POST /api/admin/settings', { signups: false })).body.settings.signups, false)
  clock.t += 31e3
  await Promise.all([admin.settings(), admin.settings()])
  assert.equal(reads(), 3)
})

test('before the SQL is run, everything stays open', async () => {
  const admin = makeAdmin({ users: async () => [], checkPassword: async () => 'wrong', sbJson: async () => ({ ok: false, status: 404, body: { message: 'no table' } }) })
  assert.deepEqual(await admin.settings(), { signups: true, invites: true, coach: true, maintenance: false, note: '', coach_budget: null })
  assert.equal(await admin.coachGate('u'), '')
  assert.equal(await admin.takeCode('u', 'AAAAAAAAAA'), false)
})

/* ---------- the whole server, for what the members meet ---------- */
function server(settings = {}, { gate = '', taken = false } = {}) {
  const R = (status, body) => new Response(JSON.stringify(body), { status }), log = []
  const acc = { 'boss@x.ch': 'boss-password-1', 'a@x.ch': 'a-password-1234', 'out@x.ch': 'out-password-1' }
  const user = e => ({ id: id({ 'boss@x.ch': 0, 'a@x.ch': 1, 'out@x.ch': 2 }[e]), email: e, user_metadata: { name: e.split('@')[0] }, ...(e === 'out@x.ch' ? { banned_until: '2099-01-01T00:00:00Z' } : {}) })
  const f = async (url, init = {}) => {
    const u = new URL(url), p = u.pathname, b = init.body ? JSON.parse(init.body) : null, m = init.method || 'GET', tok = (init.headers?.Authorization || '').replace('Bearer ', '')
    if (u.hostname === 'api.anthropic.com') { log.push('claude'); return R(200, { content: [], usage: {} }) }
    if (u.hostname === 'api.pwnedpasswords.com') return new Response('', { status: 200 })
    if (p === '/auth/v1/user') return acc[tok] ? R(200, user(tok)) : R(401, {})
    if (p === '/auth/v1/token') return b.email === 'out@x.ch' ? R(400, { error_code: 'user_banned', msg: 'User is banned' }) : acc[b.email] && acc[b.email] === b.password ? R(200, { access_token: b.email, refresh_token: 'r', user: user(b.email) }) : R(400, {})
    if (p === '/auth/v1/logout') { log.push('logout ' + u.search); return R(200, {}) }
    if (p === '/auth/v1/admin/users') return R(200, { users: Object.keys(acc).map(user) })
    if (p.startsWith('/auth/v1/admin/users/') && m === 'PUT') { log.push('password'); acc['a@x.ch'] = b.password; return R(200, {}) }
    if (p.endsWith('/app_settings')) return R(200, [{ signups: true, invites: true, coach: true, maintenance: false, note: '', coach_budget: null, ...settings }])
    if (p.endsWith('/rate_hit')) return R(200, 0)
    if (p.endsWith('/coach_gate')) return R(200, gate)
    if (p.endsWith('/reset_take')) return R(200, taken && b.u === id(1))
    return R(200, [])
  }
  const h = makeHandler({ SUPABASE_URL: 'https://sb.test', SUPABASE_PUBLISHABLE_KEY: 'p', SUPABASE_SECRET_KEY: 's', SUPPORT_EMAIL: 'boss@x.ch', ANTHROPIC_API_KEY: 'k', SIGNUP_CODE: 'GYM' }, f)
  const call = async (method, path, who, body) => {
    const r = await h(new Request('https://gym.test' + path, { method, headers: { ...(who ? { cookie: 'gt_session=' + encodeURIComponent(btoa(JSON.stringify({ a: who, r: 'r' }))) } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }))
    return { status: r.status, body: await r.json().catch(() => null), set: r.headers.get('set-cookie') || '' }
  }
  return { call, log }
}

test('a suspended account is signed out, and told so when it signs in', async () => {
  const { call } = server()
  const me = await call('GET', '/api/me', 'out@x.ch')
  assert.equal(me.status, 401)
  assert.match(me.set, /gt_session=;.*Max-Age=0/)
  assert.deepEqual([(await call('POST', '/api/login/password', null, { name: 'out@x.ch', password: 'x' })).body.code, (await call('POST', '/api/login/password', null, { name: 'a@x.ch', password: 'x' })).body.code], ['disabled', 'bad-credentials'])
})

test('sign-ups and invitations closed: refused, but not for the owner\'s invitations', async () => {
  const { call } = server({ signups: false, invites: false })
  const r = await call('POST', '/api/register/password', null, { handle: 'newcomer1', email: 'n@x.ch', password: 'long enough words here', code: 'GYM' })
  assert.deepEqual([r.status, r.body.code], [403, 'closed'])
  assert.equal((await call('POST', '/api/gymbros/invite', 'a@x.ch', { name: '' })).body.code, 'closed')
  assert.equal((await call('POST', '/api/gymbros/invite', null, { name: '' })).status, 401)
  assert.equal((await call('POST', '/api/gymbros/invite', 'boss@x.ch', { name: '' })).status, 200)
  assert.equal((await server().call('POST', '/api/gymbros/invite', 'a@x.ch', { name: '' })).status, 200)
})

test('maintenance closes the app to the members and not to the owner', async () => {
  const { call, log } = server({ maintenance: true, note: 'Retour à 18 h' })
  assert.deepEqual((await call('GET', '/api/config', 'a@x.ch')).body.maintenance, { note: 'Retour à 18 h' })
  assert.equal('maintenance' in (await call('GET', '/api/config', 'boss@x.ch')).body, false)
  for (const [m, p, b] of [['GET', '/api/data'], ['PUT', '/api/data', { state: { a: 1 } }], ['POST', '/api/batch', { r: ['/api/data'] }]]) assert.deepEqual([(await call(m, p, 'a@x.ch', b)).status, (await call(m, p, 'a@x.ch', b)).body.code], [503, 'maintenance'], p)
  assert.equal((await call('POST', '/api/coach/claude/v1/messages', 'a@x.ch', { model: 'claude-haiku-5-5', messages: [{ role: 'user', content: 'x' }] })).status, 503)
  assert.equal(log.includes('claude'), false)
  assert.equal((await call('GET', '/api/me', 'a@x.ch')).status, 200)
  assert.equal((await call('GET', '/api/data', 'boss@x.ch')).status, 200)
})

test('the Coach stops at a person\'s limit, at the budget, or for everyone', async () => {
  const ask = ['POST', '/api/coach/claude/v1/messages', 'a@x.ch', { model: 'claude-haiku-5-5', messages: [{ role: 'user', content: 'x' }] }]
  for (const [gate, status] of [['', 200], ['limit', 429], ['budget', 503], ['off', 503]]) {
    const s = server({}, { gate })
    assert.equal((await s.call(...ask)).status, status, gate)
    assert.equal(s.log.includes('claude'), !gate, gate)
  }
  assert.equal((await server({ coach: false }).call('GET', '/api/config', 'a@x.ch')).body.gymtrack_coach, false)
  assert.equal((await server().call('GET', '/api/config', 'a@x.ch')).body.gymtrack_coach, true)
})

test('a new password with a code: a good one only, and the other devices are signed out', async () => {
  const next = 'brand new words 42'
  const good = server({}, { taken: true })
  assert.equal((await good.call('POST', '/api/login/password-reset', null, { name: 'a@x.ch', code: 'ABCDE-FGHJK', next: 'short' })).body.code, 'too-short')
  assert.deepEqual(good.log, [], 'a weak password does not use the code up')
  const ok = await good.call('POST', '/api/login/password-reset', null, { name: 'a@x.ch', code: 'ABCDE-FGHJK', next })
  assert.equal(ok.status, 200)
  assert.match(ok.set, /^gt_session=/)
  assert.deepEqual(good.log, ['password', 'logout ?scope=others'])
  const bad = server()
  const one = await bad.call('POST', '/api/login/password-reset', null, { name: 'a@x.ch', code: 'ABCDE-FGHJK', next }), none = await bad.call('POST', '/api/login/password-reset', null, { name: 'nobody@x.ch', code: 'ABCDE-FGHJK', next })
  assert.deepEqual([one.status, one.body], [none.status, none.body])
  assert.equal(one.body.code, 'reset-invalid')
  assert.deepEqual(bad.log, [])
})
