// node --test push-core.test.mjs   (a tiny PostgREST in memory: no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makePush, userNow, endpointError } from './push-core.mjs'

const KEYS = { primary: { push_subs: 'endpoint', push_timers: ['uid', 'device_id'], push_log: 'uid' } }

function fakeRest() {
  const tables = { push_subs: [], push_timers: [], push_log: [] }
  const keyOf = (t, row) => [].concat(KEYS.primary[t]).map(k => row[k] ?? '').join('|')
  const test1 = (row, col, op, val) => {
    const v = row[col]
    if (op === 'eq') return String(v) === val
    if (op === 'neq') return v != null && String(v) !== val
    if (op === 'lte') return String(v) <= val
    if (op === 'is') return val === 'null' ? v == null : false
    throw new Error('op ' + op)
  }
  const matches = (row, params) => {
    for (const [k, raw] of params) {
      if (k === 'select') continue
      if (k === 'or') {
        const parts = raw.replace(/^\(|\)$/g, '').split(',')
        if (!parts.some(p => { const [c, op, ...v] = p.split('.'); return test1(row, c, op, v.join('.')) })) return false
        continue
      }
      const [op, ...v] = raw.split('.')
      if (!test1(row, k, op, v.join('.'))) return false
    }
    return true
  }
  async function sbJson(path, init = {}) {
    const u = new URL('http://x' + path)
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
      const patch = JSON.parse(init.body)
      const hit = rows.filter(r => matches(r, params))
      hit.forEach(r => Object.assign(r, patch))
      return { ok: true, status: 200, body: hit.map(r => ({ ...r })) }
    }
    if (method === 'DELETE') {
      const gone = rows.filter(r => matches(r, params))
      tables[t] = rows.filter(r => !gone.includes(r))
      return { ok: true, status: 200, body: gone }
    }
  }
  return { tables, sbJson }
}

const req = (method, path, body, headers = {}) => new Request('http://localhost' + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) })
const h = { json: (status, body) => ({ status, body }), readBody: async r => { const t = await r.text(); return t ? JSON.parse(t) : {} } }
const SUB = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'B'.repeat(40), auth: 'A'.repeat(20) } }

function setup(state = {}, extra = {}) {
  const db = fakeRest()
  const sent = []
  const push = makePush({
    env: { VAPID_PUBLIC_KEY: 'PUBKEY', CRON_SECRET: 'cron' },
    sbJson: db.sbJson,
    readState: async () => state,
    send: async (sub, body) => { sent.push({ endpoint: sub.endpoint, ...JSON.parse(body) }) },
    announce: null,
    ...extra
  })
  const call = (key, r, user = { id: 'u1' }) => push.routes[key](r, { user }, h)
  return { db, sent, call }
}

test('subscribe, status, unsubscribe', async () => {
  const { db, call } = setup()
  assert.equal((await call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: SUB, deviceId: 'device1234' }), null)).status, 401)
  assert.equal((await call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: { ...SUB, endpoint: 'http://127.0.0.1/x' } }))).status, 400)
  assert.equal((await call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: SUB, deviceId: 'device1234' }))).status, 200)
  assert.equal(db.tables.push_subs.length, 1)
  const st = await call('GET /api/push/status', req('GET', '/api/push/status?endpoint=' + encodeURIComponent(SUB.endpoint)))
  assert.deepEqual(st.body, { subscribed: true, deviceId: 'device1234' })
  // Someone else cannot take it over without the browser's keys.
  const steal = await call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: { ...SUB, keys: { p256dh: 'C'.repeat(40), auth: 'D'.repeat(20) } } }), { id: 'u2' })
  assert.equal(steal.status, 409)
  await call('POST /api/push/unsubscribe', req('POST', '/api/push/unsubscribe', { endpoint: SUB.endpoint }))
  assert.equal(db.tables.push_subs.length, 0)
})

test('a rest timer waits for its time, then the tick sends it once', async () => {
  const { db, sent, call } = setup({ lang: 'fr' })
  await call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: SUB, deviceId: 'device1234' }))
  assert.equal((await call('POST /api/push/rest-timer', req('POST', '/api/push/rest-timer', { seconds: 0 }))).status, 400)
  await call('POST /api/push/rest-timer', req('POST', '/api/push/rest-timer', { seconds: 90, deviceId: 'device1234', next: 'Bench press, 80 kg × 8' }))
  assert.equal(db.tables.push_timers.length, 1)

  const tick = what => call('POST /api/push/tick', req('POST', '/api/push/tick?what=' + what, null, { 'x-cron-secret': 'cron' }), null)
  assert.equal((await call('POST /api/push/tick', req('POST', '/api/push/tick', null, { 'x-cron-secret': 'wrong' }), null)).status, 403)
  assert.equal((await tick('timers')).body.timers, 0)   // not due yet
  db.tables.push_timers[0].due_at = new Date(Date.now() - 1000).toISOString()
  assert.equal((await tick('timers')).body.timers, 1)
  assert.equal((await tick('timers')).body.timers, 0)   // claimed: never twice
  assert.equal(sent.length, 1)
  assert.match(sent[0].body, /Bench press/)
})

test('the day reminder goes out once, in its window, only on a planned day', async () => {
  const now = userNow('Europe/Paris')
  const state = {
    lang: 'en',
    reminder: { on: true, tz: 'Europe/Paris', time: now.hhmm },
    routines: [{ id: 'r1', name: 'Upper A', ex: [] }],
    week: { [now.weekday]: ['r1'] },
    workouts: []
  }
  const { sent, call } = setup(state)
  await call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: SUB }))
  const tick = () => call('POST /api/push/tick', req('POST', '/api/push/tick?what=all', null, { 'x-cron-secret': 'cron' }), null)
  await tick()
  await tick()
  const reminders = sent.filter(p => /Upper A/.test(JSON.stringify(p)))
  assert.equal(reminders.length, 1, JSON.stringify(sent))

  // Trained already today: nothing.
  const done = setup({ ...state, workouts: [{ d: now.date }] })
  await done.call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: SUB }))
  await done.call('POST /api/push/tick', req('POST', '/api/push/tick?what=all', null, { 'x-cron-secret': 'cron' }), null)
  assert.equal(done.sent.length, 0)
})

test('a release announcement goes out in its first minute only', async () => {
  const { announceDue } = await import('./push-core.mjs')
  const at = '2026-12-24T09:00:00Z'
  assert.equal(announceDue(at, new Date('2026-12-24T08:59:59Z')), false)
  assert.equal(announceDue(at, new Date('2026-12-24T09:00:00Z')), true)
  assert.equal(announceDue(at, new Date('2026-12-24T09:00:59Z')), true)
  assert.equal(announceDue(at, new Date('2026-12-24T09:01:00Z')), false)
  assert.equal(announceDue('nope', new Date()), false)

  let now = new Date('2026-12-24T09:00:20Z')
  const { sent, call } = setup({}, { announce: { at, payload: { title: 'New', body: 'Try it', tag: 'rel' } }, clock: () => now })
  await call('POST /api/push/subscribe', req('POST', '/api/push/subscribe', { subscription: SUB }))
  const tick = () => call('POST /api/push/tick', req('POST', '/api/push/tick?what=all', null, { 'x-cron-secret': 'cron' }), null)
  await tick()
  now = new Date('2026-12-24T09:01:20Z')
  await tick()
  assert.equal(sent.filter(p => p.tag === 'rel').length, 1)
})

test('a push service that says the subscription is gone removes it', async () => {
  const db = fakeRest()
  const push = makePush({ env: { CRON_SECRET: 'c' }, sbJson: db.sbJson, readState: async () => ({}), send: async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }) } })
  await push.routes['POST /api/push/subscribe'](req('POST', '/x', { subscription: SUB }), { user: { id: 'u1' } }, h)
  await push.routes['POST /api/push/test'](req('POST', '/x'), { user: { id: 'u1' } }, h)
  assert.equal(db.tables.push_subs.length, 0)
})

test('only the push services browsers really use may be an address, never a private network', () => {
  for (const ok of ['https://web.push.apple.com/QA', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://jmt17.google.com/fcm/send/x']) assert.equal(endpointError(ok), null, ok)
  for (const no of ['http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://100.64.0.1/x', 'https://[::1]/x', 'https://2130706433/x', 'https://evil.example/x',
    'https://web.push.apple.com.evil.example/x', 'https://web.push.apple.com@evil.example/x', 'https://web.push.apple.com:8443/x', 'https://evil-web.push.apple.com.x/', 'https://notify.windows.com.evil/x', 'file:///etc/passwd', '']) assert.ok(endpointError(no), no)
})
