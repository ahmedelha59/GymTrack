// node --test security-core.test.mjs   (no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { clientIp, harden, makeLimiter, passwordProblem, refuseCrossSite, sameSecret } from './security-core.mjs'

const req = (method, headers = {}, body) => new Request('https://gym.test/api/x', { method, headers, body })
const JSON_TYPE = { 'content-type': 'application/json' }

test('a change must come from the app\'s own page, as JSON', () => {
  const code = (...a) => refuseCrossSite(req(...a))?.code || null
  assert.equal(code('POST', { ...JSON_TYPE, origin: 'https://gym.test' }, '{}'), null)
  assert.equal(code('POST', { ...JSON_TYPE, origin: 'https://evil.test' }, '{}'), 'cross-site')
  assert.equal(code('POST', { ...JSON_TYPE, origin: 'null' }, '{}'), 'cross-site')
  assert.equal(code('POST', { ...JSON_TYPE, origin: 'https://gym.test.evil.test' }, '{}'), 'cross-site')
  assert.equal(code('DELETE', { 'sec-fetch-site': 'cross-site' }), 'cross-site')
  assert.equal(code('DELETE', { 'sec-fetch-site': 'same-origin' }), null)
  // What a form on another site can send without asking first.
  for (const t of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) assert.equal(code('POST', { 'content-type': t }, '{}'), 'content-type')
  assert.equal(code('POST', { 'content-type': 'Application/JSON; charset=utf-8' }, '{}'), null)
  assert.equal(code('POST', JSON_TYPE, '{}'), null)      // Supabase's cron: no browser, no Origin
  assert.equal(code('GET', { origin: 'https://evil.test' }), null)
  assert.equal(refuseCrossSite(req('POST', { ...JSON_TYPE, origin: 'http://localhost:5173' }, '{}'), o => o === 'http://localhost:5173'), null)
})

test('the limiter asks the database, and counts here when it does not answer', async () => {
  const calls = []
  let answer = { ok: true, body: 0 }
  const hit = makeLimiter({ sbJson: async (p, i) => { calls.push([p, JSON.parse(i.body)]); return answer }, secret: 's' })
  assert.equal(await hit([['login:ip:1.2.3.4', [5, 60]]]), 0)
  assert.equal(calls[0][0], '/rest/v1/rpc/rate_hit')
  assert.deepEqual([calls[0][1].rules[0].n, calls[0][1].rules[0].s], [5, 60])
  assert.doesNotMatch(JSON.stringify(calls), /1\.2\.3\.4|login/)   // hashed
  answer = { ok: true, body: 42 }
  assert.equal(await hit([['a', [5, 60]]]), 42)

  let t = 0
  const local = makeLimiter({ sbJson: async () => ({ ok: false, status: 404, body: { message: 'no function' } }), secret: 's', now: () => t })
  for (let i = 0; i < 3; i++) assert.equal(await local([['a', [3, 60]]]), 0)
  assert.equal(await local([['a', [3, 60]]]), 60)
  assert.equal(await local([['b', [3, 60]]]), 0)
  t = 61_000
  assert.equal(await local([['a', [3, 60]]]), 0)
  const down = makeLimiter({ sbJson: async () => { throw new Error('down') }, secret: 's' })
  assert.equal(await down([['a', [1, 60]]]), 0)
  assert.ok(await down([['a', [1, 60]]]) > 0)
})

test('the caller\'s address is Netlify\'s word, never a header the caller writes', () => {
  assert.equal(clientIp(req('GET', { 'x-nf-client-connection-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1' })), '9.9.9.9')
  assert.equal(clientIp(req('GET', { 'x-forwarded-for': '1.1.1.1' })), 'unknown')
})

test('a new password: 12 characters, not an easy one, not a leaked one, and only 5 characters of its hash go out', async () => {
  const asked = []
  // SHA-1 of "correct horse battery" starts with B8C1D; the fake says whatever is asked was seen or not.
  const pwned = n => async url => { asked.push(url); const sha = (await import('node:crypto')).createHash('sha1').update('correct horse battery').digest('hex').toUpperCase(); return new Response(`0000000000000000000000000000000000A:3\r\n${sha.slice(5)}:${n}`) }
  assert.equal(await passwordProblem('short-pass1', 'A', pwned(0)), 'too-short')
  assert.equal(await passwordProblem('Password12345', 'A', pwned(0)), 'too-common')
  assert.equal(asked.length, 0)
  assert.equal(await passwordProblem('correct horse battery', 'A', pwned(9)), 'too-common')
  assert.equal(await passwordProblem('correct horse battery', 'A', pwned(0)), null)   // padding rows count 0
  assert.match(asked[0], /^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/)
  assert.equal(await passwordProblem('correct horse battery', 'A', async () => { throw new Error('offline') }), null)
})

test('secrets compare whole; answers carry the headers', () => {
  assert.equal(sameSecret('abc', 'abc'), true)
  for (const [a, b] of [['abc', 'abd'], ['', ''], [null, 'x'], ['x', undefined]]) assert.equal(sameSecret(a, b), false)
  const r = harden(new Response('{}', { headers: { 'cache-control': 'no-store' } }))
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal(r.headers.get('cache-control'), 'no-store')
})
