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
    if (t === 'gymbro_invites' || t === 'gymbros') {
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
  const r = await h(new Request('http://localhost' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  }))
  const set = r.headers.get('set-cookie')
  return { status: r.status, body: await r.json(), cookie: set ? set.split(';')[0] : null }
}

test('register needs the invite code, then signs in and syncs with revisions', async () => {
  const sb = fakeSupabase()
  const h = makeHandler(ENV, sb.fetch)
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'longenough', email: 'a@x.ch', code: 'nope' })).status, 403)
  const reg = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'longenough', email: 'a@x.ch', code: 'gym' })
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
  await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'longenough', email: 'a@x.ch', code: 'GYM' })
  assert.equal((await call(h, 'POST', '/api/login/password', { name: 'ahmed', password: 'wrong-one' })).status, 401)
  const byName = await call(h, 'POST', '/api/login/password', { name: 'ahmed', password: 'longenough' })
  assert.equal(byName.status, 200)
  const byMail = await call(h, 'POST', '/api/login/password', { name: 'A@x.ch', password: 'longenough' })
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
  const ahmed = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'longenough', email: 'a@x.ch', code: 'GYM' })
  const { code } = (await call(h, 'POST', '/api/gymbros/invite', null, ahmed.cookie)).body
  assert.match(code, /^[A-Z0-9]{8}$/)
  const karim = await call(h, 'POST', '/api/register/password', { name: 'Karim', password: 'longenough', email: 'k@x.ch', code: code.toLowerCase() })
  assert.equal(karim.status, 200)
  assert.deepEqual((await call(h, 'GET', '/api/gymbros', null, ahmed.cookie)).body.gymbros, [{ id: karim.body.user.id, name: 'Karim', status: 'ok' }])
  // Spent: a second friend cannot use the same code.
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'Yanis', password: 'longenough', email: 'y@x.ch', code })).status, 403)
})

test('the shared code is read loosely: quotes, spaces or a pasted SIGNUP_CODE= in the value', async () => {
  for (const value of ['TEST2CDE', ' "TEST2CDE" ', 'SIGNUP_CODE=TEST2CDE', "'test2cde'\n"]) {
    const sb = fakeSupabase()
    const h = makeHandler({ ...ENV, SIGNUP_CODE: value }, sb.fetch)
    const r = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'longenough', email: 'a@x.ch', code: ' test-2cde ' })
    assert.equal(r.status, 200, value)
  }
  const h = makeHandler({ ...ENV, SIGNUP_CODE: '' }, fakeSupabase().fetch)
  assert.equal((await call(h, 'POST', '/api/register/password', { name: 'A', password: 'longenough', email: 'a@x.ch', code: '' })).status, 403)
})

test('BFF batch: several reads in one request, one session check, each answered as alone', async () => {
  const sb = fakeSupabase()
  let checks = 0
  const counting = async (url, init) => { if (new URL(url).pathname === '/auth/v1/user') checks++; return sb.fetch(url, init) }
  const h = makeHandler(ENV, counting)
  const reg = await call(h, 'POST', '/api/register/password', { name: 'Ahmed', password: 'longenough', email: 'a@x.ch', code: 'gym' })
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
  const reg = n => call(h, 'POST', '/api/register/password', { name: n, password: 'longenough', email: n + '@x.ch', code: 'gym' })
  const a = await reg('Ahmed'), b = await reg('Karim')
  await call(h, 'PUT', '/api/data', { state: { workouts: [], routines: [] }, baseRev: 0 }, a.cookie)
  const del = (body, cookie = a.cookie) => call(h, 'POST', '/api/account/delete', body, cookie)
  assert.equal((await call(h, 'POST', '/api/account/delete', { name: 'Ahmed', current: 'longenough' })).status, 401)
  assert.equal((await call(h, 'GET', '/api/account/passkeys', null, a.cookie)).body.password, true)
  assert.equal((await del({ name: 'ahme', current: 'longenough' })).body.code, 'confirm-name')
  assert.equal((await del({ name: 'Ahmed' })).body.code, 'current-wrong')
  assert.equal((await del({ name: 'Ahmed', current: 'not this one' })).body.code, 'current-wrong')
  assert.equal(sb.users.length, 2)
  const gone = await del({ name: 'Ahmed', current: 'longenough' })
  assert.equal(gone.status, 200)
  assert.equal(gone.cookie, 'gt_session=')
  assert.deepEqual([sb.users.map(u => u.user_metadata.name), sb.rows.size], [['Karim'], 0])
  assert.equal((await call(h, 'GET', '/api/me', null, b.cookie)).status, 200)
})
