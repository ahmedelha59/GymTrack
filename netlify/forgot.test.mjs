// node --test netlify/   The forgotten password by e-mail (api-core.mjs /api/login/forgot): a fake
// Supabase in memory, no network, no keys.
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeHandler } from './api-core.mjs'

const R = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
function forgot({ mail, count, settings = {} } = {}) {
  const u = { id: '00000000-0000-4000-8000-000000000001', email: 'a@x.ch', user_metadata: { name: 'Ana' } }
  const log = []; let pw = 'the old words 11', code = '482913'
  const f = async (url, init = {}) => {
    const at = new URL(url), p = at.pathname, b = init.body ? JSON.parse(init.body) : null
    if (at.hostname === 'api.pwnedpasswords.com') return new Response('', { status: 200 })
    if (p === '/auth/v1/recover') { log.push('mail ' + b.email); return mail ? R(...mail) : R(200, {}) }
    if (p === '/auth/v1/verify') {
      assert.equal(b.type, 'recovery')
      if (b.email !== u.email || !code || b.token !== code) return R(403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' })
      code = null
      return R(200, { access_token: 'one-off', refresh_token: 'r', user: u })
    }
    if (p === '/auth/v1/logout') { log.push('logout ' + at.search); return R(204, null) }
    if (p === '/auth/v1/token') return b.email === u.email && b.password === pw ? R(200, { access_token: 't', refresh_token: 'r', user: u }) : R(400, {})
    if (p === '/auth/v1/admin/users') return R(200, { users: [u] })
    if (p === '/auth/v1/admin/users/' + u.id) { if (init.method === 'PUT') { log.push('password'); pw = b.password } return R(200, u) }
    if (p.endsWith('/app_settings')) return R(200, [{ signups: true, invites: true, coach: true, maintenance: false, note: '', coach_budget: null, ...settings }])
    if (p.endsWith('/rate_hit')) return count ? R(404, {}) : R(200, 0)
    return R(200, [])
  }
  const h = makeHandler({ SUPABASE_URL: 'https://sb.test', SUPABASE_PUBLISHABLE_KEY: 'p', SUPABASE_SECRET_KEY: 's', SUPPORT_EMAIL: 'boss@x.ch', SIGNUP_CODE: 'GYM' }, f, { forgotMs: 0 })
  const call = async (method, path, body, cookie) => {
    const r = await h(new Request('https://gym.test' + path, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }))
    return { status: r.status, body: await r.json().catch(() => null), set: r.headers.getSetCookie() }
  }
  return { call, log }
}

test('a forgotten password: a code by e-mail, then a new password, and the others are signed out', async () => {
  const s = forgot()
  assert.equal((await s.call('GET', '/api/config')).body.reset_mail, true)
  // The same answer for someone who has no account, and only the real one gets an e-mail.
  const real = await s.call('POST', '/api/login/forgot', { name: 'A@x.ch' }), none = await s.call('POST', '/api/login/forgot', { name: 'nobody@x.ch' })
  assert.deepEqual([real.status, real.body], [none.status, none.body])
  assert.deepEqual(s.log.filter(x => x.startsWith('mail')), ['mail a@x.ch', 'mail nobody@x.ch'], 'Supabase sends nothing to an address without an account')
  // Wrong digits, no digits, someone without an account: one answer, and no pass.
  for (const b of [{ name: 'a@x.ch', code: '111111' }, { name: 'a@x.ch', code: 'abc' }, { name: 'nobody@x.ch', code: '482913' }, { code: '482913' }]) {
    const r = await s.call('POST', '/api/login/forgot/code', b)
    assert.deepEqual([r.status, r.body.code, r.set.length], [400, 'code-invalid', 0])
  }
  const ok = await s.call('POST', '/api/login/forgot/code', { name: 'a@x.ch', code: '482 913' })
  assert.equal(ok.status, 200)
  assert.equal(ok.set.length, 1, 'the code alone signs nobody in')
  assert.match(ok.set[0], /^gt_reset=[^;]+; Path=\/api\/login\/forgot; HttpOnly; SameSite=Strict; Secure; Max-Age=600$/)
  assert.ok(s.log.includes('logout ?scope=local'))
  assert.equal((await s.call('POST', '/api/login/forgot/code', { name: 'a@x.ch', code: '482913' })).status, 400, 'once only')
  const pass = ok.set[0].split(';')[0], next = 'brand new words 42'
  assert.equal((await s.call('POST', '/api/login/forgot/password', { next: 'short' }, pass)).body.code, 'too-short')
  assert.equal(s.log.includes('password'), false)
  const done = await s.call('POST', '/api/login/forgot/password', { next }, pass)
  assert.equal(done.status, 200)
  assert.deepEqual(done.set.map(c => c.split('=')[0]), ['gt_session', 'gt_reset'])
  assert.match(done.set[1], /^gt_reset=;.*Max-Age=0/)
  assert.deepEqual(s.log.slice(-2), ['password', 'logout ?scope=others'])
})

test('no new password without the pass of a right code: none, forged, someone else\'s, or run out', async () => {
  const s = forgot(), next = 'brand new words 42'
  const pass = (await s.call('POST', '/api/login/forgot/code', { name: 'a@x.ch', code: '482913' })).set[0].split(';')[0]
  const [uid, until, sig] = pass.slice('gt_reset='.length).split('.')
  const boss = '00000000-0000-4000-8000-000000000009'
  for (const c of [null, 'gt_reset=', `gt_reset=${uid}.${until}`, `gt_reset=${uid}.${until}.x`, `gt_reset=${boss}.${until}.${sig}`, `gt_reset=${uid}.${Number(until) + 1}.${sig}`]) {
    const r = await s.call('POST', '/api/login/forgot/password', { next }, c)
    assert.deepEqual([r.status, r.body.code], [400, 'code-invalid'], String(c))
  }
  const real = Date.now
  try { Date.now = () => real() + 11 * 60 * 1000; assert.equal((await s.call('POST', '/api/login/forgot/password', { next }, pass)).status, 400) } finally { Date.now = real }
  assert.equal(s.log.includes('password'), false)
})

test('the mail that cannot leave is said; one asked for twice in a minute is not an error', async () => {
  const ask = mail => forgot({ mail }).call('POST', '/api/login/forgot', { name: 'a@x.ch' })
  assert.equal((await ask([429, { msg: 'For security purposes, you can only request this after 42 seconds.' }])).status, 200)
  for (const m of [[429, { msg: 'email rate limit exceeded' }], [500, { msg: 'Error sending recovery email' }]]) assert.deepEqual([(await ask(m)).status, (await ask(m)).body.code], [503, 'mail'])
})

test('six tries at a code, five e-mails an hour, for one account by whatever name', async () => {
  const s = forgot({ count: true }), tries = [], mails = []
  for (let i = 0; i < 8; i++) tries.push((await s.call('POST', '/api/login/forgot/code', { name: i % 2 ? 'A@x.ch' : 'a@x.ch', code: '111111' })).status)
  for (let i = 0; i < 7; i++) mails.push((await s.call('POST', '/api/login/forgot', { name: 'a@x.ch' })).status)
  assert.deepEqual(tries, [400, 400, 400, 400, 400, 400, 429, 429])
  assert.deepEqual(mails, [200, 200, 200, 200, 200, 429, 429])
})

test('a reset still works while the app is closed for maintenance', async () => {
  assert.equal((await forgot({ settings: { maintenance: true } }).call('POST', '/api/login/forgot', { name: 'a@x.ch' })).status, 200)
})
