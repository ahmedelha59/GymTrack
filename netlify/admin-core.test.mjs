// node --test admin-core.test.mjs   (no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAdmin, peopleOf, scoreOf, costOf, parisDay, DAYS, PASS_MS } from './admin-core.mjs'
import { makeHandler } from './api-core.mjs'

const NOW = Date.parse('2026-12-26T18:00:00Z')
const ago = n => parisDay(NOW - n * 86400e3)
const user = (id, days, name = id) => ({ id, email: id + '@x.ch', created_at: new Date(NOW - days * 86400e3).toISOString(), user_metadata: { name } })

test('a question costs what the price list says, the long ones at the higher rate', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' is not ' + b)
  near(costOf('claude-haiku-5-5', { input_tokens: 2500, cache_read_input_tokens: 38000, output_tokens: 900 }).usd, (2500 * 0.1 + 38000 * 0.01 + 900 * 0.5) / 1e6)
  near(costOf('claude-haiku-5-5', { input_tokens: 90000, cache_creation_input_tokens: 20000, output_tokens: 1000 }).usd, (90000 * 0.5 + 20000 * 0.625 + 1000 * 2.5) / 1e6)
  near(costOf('claude-haiku-5-5', { input_tokens: 1000, server_tool_use: { web_search_requests: 2 } }).usd, 0.0001 + 0.02)
  assert.deepEqual(costOf('claude-new-one', { input_tokens: 10, output_tokens: 5 }), { i: 10, w: 0, r: 0, o: 5, usd: 0 })
  assert.equal(costOf('claude-haiku-5-5', null).usd, 0)
})

test('one line per account: counts by day, who brought whom, and where they stand', () => {
  const work = (n, days) => ({ n, last: Object.keys(days).sort().pop() || ago(60), days })
  const data = {
    today: ago(0), since: ago(3),
    work: { a: work(20, Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map(d => [ago(d), 1]))), c: work(5, {}), d: work(1, { [ago(2)]: 1 }) },
    use: { a: { [ago(0)]: [1800, 2], [ago(1)]: [600, 1], [ago(2)]: [60, 1], [ago(3)]: [60, 1] }, b: { [ago(0)]: [30, 1] } },
    coach: { a: { [ago(0)]: [2, 10, 20, 30, 40, 0.002], [ago(5)]: [1, 1, 1, 1, 1, 0.001] } },
    seen: { a: { at: new Date(NOW - 60e3).toISOString(), st: 'train', dev: 'iphone', app: true }, b: { at: new Date(NOW - 60e3).toISOString(), st: 'off', dev: 'pc' }, d: { at: new Date(NOW - 3600e3).toISOString(), st: 'on' } },
    saved: { a: new Date(NOW).toISOString(), c: new Date(NOW - 40 * 86400e3).toISOString() },
    invites: [['a', 'b', true], ['a', 'c', true], ['a', null, false], ['a', null, true]], push: ['a']
  }
  const [a, b, c, d] = peopleOf(data, [{ ...user('a', 90), handle: 'ceo' }, user('b', 5), user('c', 80, 'carla.b@mail.test'), user('d', 2)], NOW)
  assert.equal(a.h, 'CEO')
  assert.equal(a.s.length, DAYS)
  assert.deepEqual([a.s.at(-1), a.s.at(-8), a.m.at(-1), a.o.at(-1), a.q.at(-1), a.q.at(-6)], [1, 0, 1800, 2, 2, 1])
  assert.deepEqual(a.tk, [11, 21, 31, 41])
  assert.deepEqual([a.on, a.dev, a.app, a.push, a.kids, a.pend, a.last, a.joined], ['train', 'iphone', true, true, 2, 1, 0, 90])
  assert.deepEqual([a.sc, a.st], [100, 'loyal'])
  // Left, or silent for an hour: not there any more.
  assert.deepEqual([b.on, b.by, b.st, b.last], ['', 'a', 'never', 0])
  assert.equal(d.on, '')
  assert.deepEqual([c.st, c.total, c.last], ['risk', 5, 40])
  assert.equal(d.st, 'reg')
  assert.equal(c.name, 'carla.b')
  assert.ok(!JSON.stringify([a, b, c, d]).includes('@'), 'no e-mail address in the figures')
})

test('no figures at all yet: everyone is there, nothing breaks', () => {
  const [p] = peopleOf({}, [{ id: 'z' }], NOW)
  assert.deepEqual([p.st, p.last, p.sc, p.on, p.name], ['never', -1, 0, '', ''])
  assert.equal(scoreOf([]).total, 0)
})

test('the score adds four parts, and leaves out the one that cannot be measured yet', () => {
  const p = (total, week, joined, last, kids) => ({ total, s: [...Array(29).fill(0), week], joined, last, kids })
  const young = scoreOf([p(3, 1, 10, 0, 1), p(0, 0, 10, 3, 0)])
  assert.deepEqual(young.parts.map(x => x.pts), [14, 21, null, 20])
  assert.equal(young.total, Math.round(55 / 75 * 100))
  const full = scoreOf([p(3, 1, 90, 0, 1)])
  assert.equal(full.total, 100)
  assert.equal(scoreOf([p(3, 1, 90, 20, 1)]).total, 75)
})

function panel({ ownerEmail = 'boss@x.ch', secret = 'k', clock = { t: NOW } } = {}) {
  const calls = []
  const admin = makeAdmin({
    ownerEmail, secret, now: () => clock.t, users: async () => [user('boss', 90), user('b', 5)],
    checkPassword: async (u, pw) => (pw === 'right' ? 'ok' : pw === 'busy' ? 'busy' : 'wrong'),
    sbJson: async (path, init) => { if (init) calls.push([path.split('/').pop(), JSON.parse(init.body)]); return { ok: true, status: 200, body: path.endsWith('admin_data') ? { today: ago(0), work: {} } : null } }
  })
  const call = async (key, { who = user('boss', 1), body, cookie } = {}) => {
    const res = await admin.routes[key](new Request('https://gym.test' + key.split(' ')[1], { headers: cookie ? { cookie } : {} }), { user: who }, {
      json: (status, b) => new Response(JSON.stringify(b), { status }), readBody: async () => body || {}
    })
    const set = res.headers.get('set-cookie')
    return { status: res.status, body: await res.json(), set, cookie: set?.split(';')[0] }
  }
  return { admin, calls, call, clock }
}
const ALL = ['GET /api/admin/session', 'POST /api/admin/open', 'POST /api/admin/close', 'GET /api/admin/data']

test('to anyone but the owner the panel does not exist, the password or not', async () => {
  const { call, calls } = panel()
  for (const k of ALL) for (const who of [null, user('b', 5), { id: 'x' }]) {
    const r = await call(k, { who, body: { password: 'right' } })
    assert.deepEqual([r.status, r.body.code, r.set], [404, 'not-available', null], k)
  }
  assert.equal(calls.length, 0)
  // No owner set in Netlify: nobody is one, not even an account without an e-mail.
  const none = panel({ ownerEmail: '' })
  assert.equal((await none.call(ALL[0], { who: { id: 'x', email: '' } })).status, 404)
})

test('the owner types their password first; the pass is theirs, for two hours, and cannot be made up', async () => {
  const { call, calls, clock } = panel()
  assert.equal((await call('GET /api/admin/data')).body.code, 'admin-locked')
  assert.equal((await call('POST /api/admin/open', { body: { password: 'nope' } })).status, 403)
  assert.equal((await call('POST /api/admin/open', { body: {} })).status, 403)
  assert.equal((await call('POST /api/admin/open', { body: { password: 'busy' } })).status, 503)
  const ok = await call('POST /api/admin/open', { body: { password: 'right' } })
  assert.match(ok.set, /^gt_admin=boss\.\d+\.[\w-]+; Path=\/api; HttpOnly; SameSite=Strict; Secure; Max-Age=7200$/)
  assert.deepEqual(calls.map(c => c[1].action), ['refused', 'refused', 'open'])
  assert.equal((await call('GET /api/admin/session', { cookie: ok.cookie })).body.open, true)
  const data = await call('GET /api/admin/data', { cookie: 'gt_session=x; ' + ok.cookie })
  assert.equal(data.status, 200)
  assert.equal(data.body.people.length, 2)
  const [who, until, mac] = ok.cookie.split('=')[1].split('.')
  for (const bad of [`${who}.${Number(until) + 1}.${mac}`, `b.${until}.${mac}`, `${who}.${until}.`, `${who}.${until}`, 'x', '']) {
    assert.equal((await call('GET /api/admin/data', { cookie: 'gt_admin=' + bad })).status, 403, bad)
  }
  // Another server key, and the same pass is worth nothing.
  assert.equal((await panel({ secret: 'other' }).call('GET /api/admin/data', { cookie: ok.cookie })).status, 403)
  clock.t += PASS_MS + 1
  assert.equal((await call('GET /api/admin/data', { cookie: ok.cookie })).status, 403)
  assert.match((await call('POST /api/admin/close')).set, /Max-Age=0/)
})

test('an open app is counted with what it may say and nothing else', async () => {
  const { call, calls } = panel()
  assert.equal((await call('POST /api/seen', { who: null })).status, 401)
  await call('POST /api/seen', { who: user('b', 5), body: { s: 1e9, st: 'train', dev: 'iphone', app: true, fresh: true, u: 'boss' } })
  await call('POST /api/seen', { who: user('b', 5), body: { s: -5, st: 'root', dev: '<b>' } })
  assert.deepEqual(calls, [
    ['use_add', { u: 'b', secs: 900, st: 'train', dev: 'iphone', inst: true, fresh: true }],
    ['use_add', { u: 'b', secs: 0, st: 'on', dev: '', inst: false, fresh: false }]
  ])
})

test('counting the Coach never breaks an answer', async () => {
  const quiet = console.error
  console.error = () => {}
  try {
    const down = makeAdmin({ sbJson: async () => { throw new Error('down') }, users: async () => [], checkPassword: async () => 'wrong' })
    await down.coachUse('u', 'claude-haiku-5-5', { input_tokens: 5 })
  } finally { console.error = quiet }
  const { admin, calls } = panel()
  await admin.coachUse('b', 'claude-haiku-5-5', { input_tokens: 1000, output_tokens: 100 })
  await admin.coachUse('b', 'claude-haiku-5-5', {})
  assert.deepEqual(calls, [['coach_add', { u: 'b', i: 1000, r: 0, w: 0, o: 100, cost: 0.00015 }]])
})

test('through the real server: the owner is told so, opens the panel with their own password, and keeps their session', async () => {
  const accounts = { 'boss@x.ch': 'boss-password-1', 'b@x.ch': 'other-password-1' }, out = []
  const res = (status, body) => new Response(JSON.stringify(body), { status })
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), body = init.body ? JSON.parse(init.body) : null, tok = (init.headers?.Authorization || '').replace('Bearer ', '')
    if (u.pathname === '/auth/v1/user') return tok ? res(200, { id: tok.split('@')[0], email: tok.split('|')[0], user_metadata: { name: 'N' } }) : res(401, {})
    if (u.pathname === '/auth/v1/token') return accounts[body.email] === body.password ? res(200, { access_token: body.email + '|2', refresh_token: 'r', user: { id: body.email.split('@')[0], email: body.email } }) : res(400, {})
    if (u.pathname === '/auth/v1/logout') { out.push(tok); return res(200, {}) }
    if (u.pathname === '/auth/v1/admin/users') return res(200, { users: [] })
    if (u.pathname.endsWith('/rate_hit')) return res(200, 0)
    if (u.pathname.endsWith('/admin_data')) return res(200, { today: ago(0) })
    return res(200, [])
  }
  const h = makeHandler({ SUPABASE_URL: 'https://sb.test', SUPABASE_PUBLISHABLE_KEY: 'p', SUPABASE_SECRET_KEY: 's', SUPPORT_EMAIL: ' Boss@x.ch ' }, fetchImpl)
  const session = who => 'gt_session=' + encodeURIComponent(btoa(JSON.stringify({ a: who + '|1', r: 'r' })))
  const call = async (method, path, cookie, body) => {
    const r = await h(new Request('https://gym.test' + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }))
    return { status: r.status, body: await r.json(), set: r.headers.getSetCookie() }
  }
  assert.equal((await call('GET', '/api/me', session('boss@x.ch'))).body.user.owner, true)
  assert.equal('owner' in (await call('GET', '/api/me', session('b@x.ch'))).body.user, false)
  assert.equal((await call('GET', '/api/admin/data', session('b@x.ch'))).status, 404)
  assert.equal((await call('POST', '/api/admin/open', session('boss@x.ch'), { password: 'other-password-1' })).status, 403)
  const ok = await call('POST', '/api/admin/open', session('boss@x.ch'), { password: 'boss-password-1' })
  assert.equal(ok.status, 200)
  assert.equal(ok.set.length, 1)
  assert.deepEqual(out, ['boss@x.ch|2'], 'the session opened to check the password is closed, not the one in use')
  const pass = session('boss@x.ch') + '; ' + ok.set[0].split(';')[0]
  assert.equal((await call('GET', '/api/admin/data', pass)).status, 200)
  // The reads sent together keep the same door.
  assert.deepEqual((await call('POST', '/api/batch', pass, { r: ['/api/admin/session', '/api/admin/data'] })).body.r.map(x => x.s), [200, 200])
  assert.deepEqual((await call('POST', '/api/batch', session('boss@x.ch'), { r: ['/api/admin/data'] })).body.r.map(x => x.s), [403])
  assert.deepEqual((await call('POST', '/api/batch', session('b@x.ch') + '; ' + ok.set[0].split(';')[0], { r: ['/api/admin/data'] })).body.r.map(x => x.s), [404])
})
