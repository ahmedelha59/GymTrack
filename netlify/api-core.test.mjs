// node --test netlify/   (a fake Supabase in memory: no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeHandler } from './api-core.mjs'

const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret', SIGNUP_CODE: 'GYM' }

function fakeSupabase() {
  const users = []      // { id, email, password, user_metadata }
  const rows = new Map() // uid -> { state, rev, wid }
  const tokens = new Map() // access -> uid
  let n = 0
  const res = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const issue = u => { const a = 'acc' + (++n); tokens.set(a, u.id); return { access_token: a, refresh_token: 'ref-' + u.id, user: u } }
  const fetch = async (url, init = {}) => {
    const u = new URL(url)
    const h = init.headers || {}
    const body = init.body ? JSON.parse(init.body) : null
    const p = u.pathname
    if (p === '/auth/v1/admin/users' && init.method === 'POST') {
      assert.equal(h.apikey, 'secret')
      if (users.some(x => x.email === body.email)) return res(422, { msg: 'already registered' })
      const user = { id: 'u' + (users.length + 1), email: body.email, password: body.password, user_metadata: body.user_metadata }
      users.push(user); return res(200, user)
    }
    if (p === '/auth/v1/admin/users') return res(200, { users })
    if (p.startsWith('/auth/v1/admin/users/') && init.method === 'DELETE') {
      assert.equal(h.apikey, 'secret')
      const i = users.findIndex(x => x.id === p.split('/').pop())
      if (i < 0) return res(404, {})
      rows.delete(users[i].id); users.splice(i, 1); return res(200, {})
    }
    if (p === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
      const user = users.find(x => x.email === body.email && x.password === body.password)
      return user ? res(200, issue(user)) : res(400, { error: 'invalid_grant' })
    }
    if (p === '/auth/v1/token') {
      const user = users.find(x => 'ref-' + x.id === body.refresh_token)
      return user ? res(200, issue(user)) : res(400, {})
    }
    if (p === '/auth/v1/user') {
      const uid = tokens.get((h.Authorization || '').replace('Bearer ', ''))
      const user = users.find(x => x.id === uid)
      return user ? res(200, user) : res(401, {})
    }
    if (p === '/auth/v1/logout') return res(204)
    if (p === '/rest/v1/user_state') {
      assert.equal(h.apikey, 'secret')
      const uid = (u.searchParams.get('uid') || '').replace('eq.', '') || body?.uid
      if (!init.method || init.method === 'GET') { const r = rows.get(uid); return res(200, r ? [r] : []) }
      if (init.method === 'POST') { if (rows.has(uid)) return res(409, {}); rows.set(uid, body); return res(201, [body]) }
      if (init.method === 'PATCH') {
        const want = Number(u.searchParams.get('rev').replace('eq.', ''))
        const r = rows.get(uid)
        if (!r || Number(r.rev) !== want) return res(200, [])
        rows.set(uid, { ...r, ...body }); return res(200, [rows.get(uid)])
      }
    }
    // gymbro tables (duo-core.mjs): rows filtered by eq / is.null / or(a.eq,b.eq), as PostgREST does.
    const t = p.replace('/rest/v1/', '')
    if (t === 'social_profiles') {
      const list = (gb.social_profiles ||= [])
      if (init.method === 'POST') { if (list.some(r => r.handle === body.handle)) return res(409, {}); list.push(body); return res(201, []) }
      const v = u.searchParams.get('handle')
      return res(200, !v ? list : v.startsWith('in.') ? list.filter(r => v.slice(4, -1).split(',').includes(r.handle)) : list.filter(r => 'eq.' + r.handle === v))
    }
    if (t === 'rpc/gymbro_ids') {
      const on = (a, b) => (gb.follows || []).some(f => f.follower === a && f.followee === b && f.status === 'ok')
      return res(200, users.map(x => x.id).filter(x => on(body.u, x) && on(x, body.u)))
    }
    if (t === 'gymbro_invites' || t === 'follows') {
      const list = (gb[t] ||= [])
      const ok = r => [...u.searchParams].every(([k, v]) => k === 'select' ||
        (k === 'or' ? v.slice(1, -1).split(',').some(x => { const [c, , val] = x.split('.'); return r[c] === val })
          : v === 'is.null' ? r[k] == null : String(r[k]) === v.replace(/^eq\./, '')))
      if (!init.method || init.method === 'GET') return res(200, list.filter(ok))
      if (init.method === 'POST') { list.push(body); return res(201, []) }
      if (init.method === 'PATCH') { const hit = list.filter(ok); hit.forEach(r => Object.assign(r, body)); return res(200, hit) }
    }
    return res(404, {})
  }
  const gb = {}
  return { fetch, rows, tokens, gb, users }
}

const call = async (h, method, path, body, cookie) => {
  // Signing up needs a username: the name's, for the tests that are about something else.
  if (path === '/api/register/password' && !('handle' in body)) body = { handle: body.name.toLowerCase() + '.lifter', ...body }
  const r = await h(new Request('http://localhost' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  }))
  const set = r.headers.get('set-cookie')
  return { status: r.status, body: await r.json(), cookie: set ? set.split(';')[0] : null }
}

test('anyone signs up without a code; a wrong one is refused, a right one is welcome', async () => {
  const sb = fakeSupabase()
  const h = makeHandler(ENV, sb.fetch)
  const cfg = (await call(h, 'GET', '/api/config')).body
  assert.equal(cfg.invite_only, false)
  assert.equal(cfg.referral, true)
  const none = await call(h, 'POST', '/api/register/password', { name: 'Lina', password: 'long-enough-1', email: 'l@x.ch' })
  assert.equal(none.status, 200)
  assert.equal(none.body.user.name, 'Lina')
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'Noah', password: 'long-enough-1', email: 'n@x.ch', code: '  ' })).status, 200)
  const bad = await call(h, 'POST', '/api/register/password', { name: 'Tom', password: 'long-enough-1', email: 't@x.ch', code: 'ABCD2345' })
  assert.equal(bad.status, 403)
  assert.equal(bad.body.code, 'invite')
})

test('register with the shared code, then signs in and syncs with revisions', async () => {
  const sb = fakeSupabase()
  const h = makeHandler(ENV, sb.fetch)
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'long-enough-1', email: 'a@x.ch', code: 'nope' })).status, 403)
  const reg = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'long-enough-1', email: 'a@x.ch', code: 'gym' })
  assert.equal(reg.status, 200)
  assert.equal(reg.body.user.name, 'Ahmed')
  const c = reg.cookie
  assert.ok(c)

  assert.equal((await call(h, 'GET', '/api/config', null, c)).body.signed_in, true)
  assert.equal((await call(h, 'GET', '/api/config')).body.signed_in, false)
  assert.equal((await call(h, 'GET', '/api/data')).status, 401)
  assert.deepEqual((await call(h, 'GET', '/api/data', null, c)).body, { state: null, rev: 0 })

  const first = await call(h, 'PUT', '/api/data', { state: { workouts: [{ d: '2026-12-15' }, null], routines: [] }, baseRev: 0 }, c)
  assert.equal(first.status, 200)
  assert.equal(first.body.rev, 1)
  const read = await call(h, 'GET', '/api/data', null, c)
  assert.equal(read.body.rev, 1)
  assert.equal(read.body.state.workouts.length, 1)   // the null entry is dropped, as openGym does

  // A device that last saw revision 0 is refused with the current document, to merge and retry.
  const stale = await call(h, 'PUT', '/api/data', { state: { workouts: [], routines: [] }, baseRev: 0 }, c)
  assert.equal(stale.status, 409)
  assert.equal(stale.body.state.workouts.length, 1)

  const rev = await call(h, 'GET', '/api/data/rev', null, c)
  assert.equal(rev.body.rev, 1)
  assert.equal(rev.body.wid, first.body.wid)
})

test('signs in by name or e-mail, refuses a wrong password, refreshes an expired token', async () => {
  const sb = fakeSupabase()
  const h = makeHandler(ENV, sb.fetch)
  await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'long-enough-1', email: 'a@x.ch', code: 'GYM' })
  assert.equal((await call(h, 'POST', '/api/login/password', { name: 'ahmed', password: 'wrong-one' })).status, 401)
  const byName = await call(h, 'POST', '/api/login/password', { name: 'ahmed', password: 'long-enough-1' })
  assert.equal(byName.status, 200)
  const byMail = await call(h, 'POST', '/api/login/password', { name: 'A@x.ch', password: 'long-enough-1' })
  assert.equal(byMail.status, 200)

  sb.tokens.clear()   // every access token expired
  const me = await call(h, 'GET', '/api/me', null, byName.cookie)
  assert.equal(me.status, 200)
  assert.ok(me.cookie && me.cookie !== byName.cookie)   // a fresh token pair

  const out = await call(h, 'POST', '/api/logout', null, me.cookie)
  assert.equal(out.cookie, 'gt_session=')
})

test('routes openGym has and GymTrack does not answer 404, not a crash', async () => {
  const h = makeHandler(ENV, fakeSupabase().fetch)
  assert.equal((await call(h, 'GET', '/api/coach/status')).status, 404)
})

test('a gymbro invite opens sign-up once and links the two accounts', async () => {
  const sb = fakeSupabase()
  const h = makeHandler(ENV, sb.fetch)
  const ahmed = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'long-enough-1', email: 'a@x.ch', code: 'GYM' })
  const { code } = (await call(h, 'POST', '/api/gymbros/invite', null, ahmed.cookie)).body
  assert.match(code, /^[A-Z0-9]{8}$/)
  const karim = await call(h, 'POST', '/api/register/password', { name: 'Karim', password: 'long-enough-1', email: 'k@x.ch', code: code.toLowerCase() })
  assert.equal(karim.status, 200)
  assert.deepEqual((await call(h, 'GET', '/api/gymbros', null, ahmed.cookie)).body.gymbros, [{ id: karim.body.user.id, name: 'karim.lifter', handle: 'karim.lifter' }])
  // Spent: a second friend cannot use the same code.
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'Yanis', password: 'long-enough-1', email: 'y@x.ch', code })).status, 403)
})

test('the shared code is read loosely: quotes, spaces or a pasted SIGNUP_CODE= in the value', async () => {
  for (const value of ['TEST2CDE', ' "TEST2CDE" ', 'SIGNUP_CODE=TEST2CDE', "'test2cde'\n"]) {
    const sb = fakeSupabase()
    const h = makeHandler({ ...ENV, SIGNUP_CODE: value }, sb.fetch)
    const r = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'long-enough-1', email: 'a@x.ch', code: ' test-2cde ' })
    assert.equal(r.status, 200, value)
  }
  // Without one set, no code works as the shared one, and signing up without any still does.
  const h = makeHandler({ ...ENV, SIGNUP_CODE: '' }, fakeSupabase().fetch)
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'A', password: 'long-enough-1', email: 'a@x.ch', code: 'SIGNUP_CODE=' })).status, 403)
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'A', password: 'long-enough-1', email: 'a@x.ch', code: '' })).status, 200)
})

test('BFF batch: several reads in one request, one session check, each answered as alone', async () => {
  const sb = fakeSupabase()
  let checks = 0
  const counting = async (url, init) => { if (new URL(url).pathname === '/auth/v1/user') checks++; return sb.fetch(url, init) }
  const h = makeHandler(ENV, counting)
  const reg = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'long-enough-1', email: 'a@x.ch', code: 'gym' })
  const c = reg.cookie
  checks = 0
  const b = await call(h, 'POST', '/api/batch', { r: ['/api/me', '/api/data/rev', '/api/nope'] }, c)
  assert.equal(b.status, 200)
  assert.equal(checks, 1)
  assert.deepEqual(b.body.r.map(x => x.s), [200, 200, 404])
  assert.equal(b.body.r[0].b.user.name, 'Ahmed')
  assert.equal(b.body.r[1].b.rev, 0)
  // Signed out: each read says so, as it would alone.
  assert.deepEqual((await call(h, 'POST', '/api/batch', { r: ['/api/me'] })).body.r[0].s, 401)
  // Reads only, a few at a time, and nothing outside /api.
  assert.equal((await call(h, 'POST', '/api/batch', { r: [] }, c)).status, 400)
  assert.equal((await call(h, 'POST', '/api/batch', { r: Array(13).fill('/api/me') }, c)).status, 400)
  assert.equal((await call(h, 'POST', '/api/batch', { r: ['https://evil.test/x'] }, c)).status, 400)
  assert.equal((await call(h, 'POST', '/api/batch', { r: ['/api/batch'] }, c)).body.r[0].s, 404)
})

test('deleting the account asks for its name and password, then the account and its data are gone', async () => {
  const sb = fakeSupabase()
  const h = makeHandler(ENV, sb.fetch)
  const reg = n => call(h, 'POST', '/api/register/password', { name: n, password: 'long-enough-1', email: n + '@x.ch', code: 'gym' })
  const a = await reg('Ahmed'), b = await reg('Karim')
  await call(h, 'PUT', '/api/data', { state: { workouts: [], routines: [] }, baseRev: 0 }, a.cookie)
  const del = (body, cookie = a.cookie) => call(h, 'POST', '/api/account/delete', body, cookie)
  assert.equal((await call(h, 'POST', '/api/account/delete', { name: 'Ahmed', current: 'long-enough-1' })).status, 401)
  assert.equal((await call(h, 'GET', '/api/account/passkeys', null, a.cookie)).body.password, true)
  assert.equal((await del({ name: 'ahme', current: 'long-enough-1' })).body.code, 'confirm-name')
  assert.equal((await del({ name: 'Ahmed' })).body.code, 'current-wrong')
  assert.equal((await del({ name: 'Ahmed', current: 'not this one' })).body.code, 'current-wrong')
  assert.equal(sb.users.length, 2)
  const gone = await del({ name: 'Ahmed', current: 'long-enough-1' })
  assert.equal(gone.status, 200)
  assert.equal(gone.cookie, 'gt_session=')
  assert.deepEqual([sb.users.map(u => u.user_metadata.name), sb.rows.size], [['Karim'], 0])
  assert.equal((await call(h, 'GET', '/api/me', null, b.cookie)).status, 200)
})

/* ---------- security (docs/dev/SECURITY.md) ---------- */
const PW = 'long-enough-1'
const signUp = (h, name, code = 'gym', email = name.toLowerCase() + '@x.ch') => call(h, 'POST', '/api/register/password', { name, password: PW, email, code })

test('guessing a password or an invite code is stopped, and says for how long', async () => {
  const h = makeHandler(ENV, fakeSupabase().fetch)
  await signUp(h, 'Ahmed')
  const tries = []
  for (let i = 0; i < 12; i++) tries.push((await call(h, 'POST', '/api/login/password', { name: 'ahmed', password: 'guess-' + i })).status)
  assert.deepEqual([...new Set(tries)], [401, 429])
  const r = await h(new Request('http://localhost/api/login/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'ahmed', password: PW }) }))
  assert.equal(r.status, 429)      // even the right one, for now
  assert.ok(Number(r.headers.get('retry-after')) > 0)
  assert.equal((await r.json()).code, 'locked')
  let last
  for (let i = 0; i < 16; i++) last = await call(h, 'POST', '/api/register/password', { name: 'X', password: PW, email: 'x@x.ch', code: 'WRONG' + i })
  assert.equal(last.status, 429)
})

test('passwords are counted per account, not per name typed, and one address cannot lock its owner out', async () => {
  const sb = fakeSupabase(), keys = []
  const h = makeHandler(ENV, (url, init) => { if (String(url).includes('grant_type=password')) keys.push(init.headers.apikey); return sb.fetch(url, init) })
  await signUp(h, 'Ahmed'); await signUp(h, 'Karim')
  const from = async (ip, name, password = 'guess') => (await h(new Request('http://localhost/api/login/password', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-nf-client-connection-ip': ip }, body: JSON.stringify({ name, password }) }))).status
  // The name and the e-mail of one account share its ten tries.
  const mixed = []
  for (let i = 0; i < 12; i++) mixed.push(await from('203.0.113.1', i % 2 ? 'ahmed' : 'AHMED@x.ch'))
  assert.deepEqual(mixed, [...Array(10).fill(401), 429, 429])
  assert.equal(await from('203.0.113.1', 'karim', PW), 200, 'someone else on that wifi still gets in')
  for (let i = 0; i < 40; i++) await from('203.0.113.1', 'ahmed')
  assert.equal(await from('198.51.100.7', 'ahmed', PW), 200, 'and so does Ahmed, from their own phone')
  // From many addresses at once: 30 an hour, whatever they are.
  const many = []
  for (let i = 0; i < 40; i++) many.push(await from('192.0.2.' + i, 'ahmed'))
  assert.equal(many.filter(s => s === 401).length, 19)   // 30 less the ten and the one above
  assert.equal(many.at(-1), 429)
  // Asked with the server's key, which a CAPTCHA at Supabase lets through.
  assert.deepEqual([...new Set(keys)], [ENV.SUPABASE_SECRET_KEY])
})

test('an account\'s own limits hold, alone or through the batch', async () => {
  const h = makeHandler(ENV, fakeSupabase().fetch)
  const c = (await signUp(h, 'Ahmed')).cookie
  const st = []
  for (let i = 0; i < 8; i++) st.push((await call(h, 'POST', '/api/account/delete', { name: 'Ahmed', current: 'no' }, c)).status)
  assert.deepEqual([...new Set(st)], [403, 429])
})

test('another site can change nothing, and errors say nothing about the server', async () => {
  const h = makeHandler(ENV, fakeSupabase().fetch)
  const c = (await signUp(h, 'Ahmed')).cookie
  const send = (headers, body = '{}', path = '/api/gymbros/invite') => h(new Request('http://localhost' + path, { method: 'POST', headers: { cookie: c, ...headers }, body }))
  assert.equal((await send({ 'content-type': 'application/json', origin: 'https://evil.test' })).status, 403)
  assert.equal((await send({ 'content-type': 'text/plain' })).status, 415)
  assert.equal((await send({ 'content-type': 'application/json', origin: 'https://evil.test' }, '{"r":["/api/data"]}', '/api/batch')).status, 403)
  const ok = await send({ 'content-type': 'application/json', origin: 'http://localhost' })
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff')
  for (const body of ['{bad', 'null', '"x"', '5']) assert.equal((await send({ 'content-type': 'application/json' }, body)).status, 400, body)
  for (const p of ['/api/constructor', '/api/__proto__', '/api/toString']) assert.equal((await h(new Request('http://localhost' + p))).status, 404)
  assert.equal((await send({ 'content-type': 'application/json' }, '{"r":["/api/toString"]}', '/api/batch')).status, 200)
})

test('one invite opens one account: not two at once, and not again once that account is deleted', async () => {
  const sb = fakeSupabase()
  const h = makeHandler(ENV, sb.fetch)
  const a = await signUp(h, 'Ahmed')
  const { code } = (await call(h, 'POST', '/api/gymbros/invite', null, a.cookie)).body
  const two = await Promise.all([signUp(h, 'Karim', code), signUp(h, 'Yanis', code)])
  assert.deepEqual(two.map(r => r.status).sort(), [200, 403])
  sb.gb.gymbro_invites[0].used_by = null      // what "on delete set null" leaves
  assert.equal((await signUp(h, 'Later', code)).status, 403)
  // An address already in use gives the code back.
  const next = (await call(h, 'POST', '/api/gymbros/invite', null, a.cookie)).body.code
  assert.equal((await signUp(h, 'Copy', next, 'ahmed@x.ch')).status, 409)
  assert.equal((await signUp(h, 'Lina', next)).status, 200)
})

test('Supabase down is no sign-out; signing out ends the session that is really open', async () => {
  const sb = fakeSupabase()
  let down = false
  const outs = []
  const h = makeHandler(ENV, async (u, i) => {
    if (down && u.includes('/auth/v1/')) return new Response('{}', { status: 502 })
    if (u.includes('/auth/v1/logout')) outs.push(i.headers.Authorization)
    return sb.fetch(u, i)
  })
  const c = (await signUp(h, 'Ahmed')).cookie
  down = true
  const r = await call(h, 'GET', '/api/me', null, c)
  assert.equal(r.status, 503)
  assert.equal(r.cookie, null)
  down = false
  sb.tokens.clear()
  // Renewed on a request that is then refused: the new session still comes back.
  const no = await call(h, 'PUT', '/api/data', { state: 'x' }, c)
  assert.equal(no.status, 400)
  assert.ok(no.cookie && no.cookie !== c)
  sb.tokens.clear()
  const oops = await h(new Request('http://localhost/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', cookie: c }, body: '{bad' }))
  assert.equal(oops.status, 400)
  assert.ok(oops.headers.get('set-cookie'))
  sb.tokens.clear()
  await call(h, 'POST', '/api/logout', null, c)
  assert.equal(sb.tokens.has(outs[0].replace('Bearer ', '')), true)
})

test('a weak password is refused, and an e-mail used as a name is not shown to others', async () => {
  const h = makeHandler(ENV, fakeSupabase().fetch)
  const reg = (name, password) => call(h, 'POST', '/api/register/password', { name, password, email: 'z@x.ch', code: 'gym' })
  assert.equal((await reg('Zoe', 'short1234')).body.code, 'too-short')
  assert.equal((await reg('Zoe', 'Password123456')).body.code, 'too-common')
  const { nameOf } = await import('./duo-core.mjs')
  assert.equal(nameOf({ user_metadata: { name: 'zoe.martin@mail.test' } }), 'zoe.martin')
  assert.equal(nameOf({ user_metadata: { name: '\u202eadmin\u0000' } }), 'admin')
  assert.equal(nameOf({ user_metadata: { name: { a: 1 } } }), 'GymTrack')
})

/* ---------- usernames ---------- */
test('signing up takes a username, free and well made; the account has a private profile from the start', async () => {
  const sb = fakeSupabase(), h = makeHandler(ENV, sb.fetch)
  const reg = (handle, email = 'a@x.ch') => call(h, 'POST', '/api/register/password', { handle, password: PW, email, code: 'gym' })
  for (const [x, code] of [[undefined, 'handle'], ['mehdi', 'handle'], ['ceo', 'handle'], ['gymtrack.fr', 'reserved']]) assert.equal((await reg(x)).body.code, code)
  assert.equal(sb.users.length, 0)
  const a = await reg('Mehdi.Lift')
  assert.deepEqual([a.status, a.body.user.name], [200, 'mehdi.lift'])
  assert.deepEqual(sb.gb.social_profiles.map(p => [p.uid, p.handle, p.visibility]), [['u1', 'mehdi.lift', 'private']])
  const b = await reg('mehdi.lift', 'b@x.ch')
  assert.deepEqual([b.status, b.body.code, b.body.free.length, sb.users.length], [409, 'taken', 3, 1])
  // Asked while typing, signed in or not. Mine is not taken for me.
  const ask = async (q, c) => (await call(h, 'GET', '/api/handle?h=' + q, null, c)).body
  assert.equal((await ask('mehdi.lift')).code, 'taken')
  assert.deepEqual(await ask('mehdi.lift', a.cookie), { ok: true })
  assert.deepEqual(await ask('mehdi.lifts'), { ok: true })
  assert.equal((await ask('ceo')).code, 'handle')
})

test('signing in works with the username, and still with the name of before', async () => {
  const sb = fakeSupabase(), h = makeHandler(ENV, sb.fetch)
  await signUp(h, 'Ahmed'); await call(h, 'POST', '/api/register/password', { name: 'Yanis', handle: 'ahmed.b.lift', password: 'long-enough-2', email: 'y@x.ch', code: 'gym' })
  const login = async (name, password) => (await call(h, 'POST', '/api/login/password', { name, password })).body.user?.id
  assert.deepEqual([await login('ahmed.lifter', PW), await login('@Ahmed.Lifter', PW), await login('Ahmed', PW), await login('ahmed@x.ch', PW)], ['u1', 'u1', 'u1', 'u1'])
  // One account's username is another one's name: each gets in with its own password.
  sb.users[0].user_metadata.name = 'ahmed.b.lift'
  assert.deepEqual([await login('ahmed.b.lift', PW), await login('ahmed.b.lift', 'long-enough-2'), await login('ahmed.b.lift', 'neither-of-them')], ['u1', 'u2', undefined])
})
