// node --test pro-core.test.mjs   (no network, no keys): subscriptions, over a pretend Stripe.
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { makePro, cleanPro, formOf, signedByStripe, addMonths, rowOf } from './pro-core.mjs'
import { makeAdmin } from './admin-core.mjs'
import { makeCoachProxy } from './coach-proxy.mjs'
import { makeHandler } from './api-core.mjs'

const id = n => '00000000-0000-4000-8000-00000000000' + n
const BOSS = { id: id(0), email: 'boss@x.ch', user_metadata: { name: 'Boss' }, handle: 'ceo', created_at: '2026-12-01T00:00:00Z' }
const ANA = { id: id(1), email: 'a@x.ch', user_metadata: { name: 'Ana' }, handle: 'ana.lift', created_at: '2026-12-01T00:00:00Z' }
const T = Date.parse('2026-12-26T12:00:00Z'), HOOK = 'whsec_test', LIVE_ENV = { STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_WEBHOOK_SECRET: HOOK }
const SALE = { id: 1, open: true, month: '4.99', year: '39.99', trial: 7, free: 10, feats: ['coach', 'stats'], licence: true, status: true, goal: 100, told: false, goal_day: null }
const stripeSub = (o = {}) => ({ id: 'sub_1', customer: 'cus_1', status: 'active', livemode: true, metadata: { uid: ANA.id }, current_period_end: T / 1000 + 864e3, created: T / 1000, cancel_at_period_end: false, items: { data: [{ price: { unit_amount: 499, recurring: { interval: 'month' } } }] }, ...o })

function world({ env = LIVE_ENV, tables = {}, stripe = {} } = {}) {
  const calls = [], asked = [], sent = [], told = [], clock = { t: T }
  const sbJson = async (path, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined, m = init.method || 'GET', name = path.replace(/^\/rest\/v1\/(rpc\/)?/, '').split('?')[0]
    calls.push([m, name, body, path])
    const f = tables[m + ' ' + name] ?? tables[name], b = typeof f === 'function' ? f(body, path) : f ?? []
    return b?.status ? { ok: false, ...b } : { ok: true, status: 200, body: b }
  }
  const fetchImpl = async (url, init = {}) => {
    const p = url.replace('https://api.stripe.com/v1/', ''), f = stripe[(init.method || 'GET') + ' ' + p]
    asked.push([init.method || 'GET', p, init.body ? decodeURIComponent(init.body) : '', init.headers])
    const b = typeof f === 'function' ? f(init.body) : f
    return new Response(JSON.stringify(b ?? { error: { code: 'none' } }), { status: b ? 200 : 404 })
  }
  let admin
  const users = async () => [BOSS, ANA]
  const pro = makePro({ env, sbJson, fetchImpl, users, isOwner: u => admin.isOwner(u), notify: async (uid, p) => { sent.push([uid, p.body]); return 1 }, trusted: o => o === 'http://localhost:5173', now: () => clock.t })
  admin = makeAdmin({ ownerEmail: BOSS.email, secret: 'k', now: () => clock.t, users, checkPassword: async () => 'ok', sbJson, pro, write: async (from, to, text) => { told.push([to, text]); return 'c' } })
  let cookie = ''
  const call = async (key, body, user = ANA) => {
    const res = await (pro.routes[key] || admin.routes[key])(new Request('https://gym.test' + key.split(' ')[1], { headers: { cookie } }), { user }, { json: (status, b) => new Response(JSON.stringify(b), { status }), readBody: async () => body || {} })
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie
    return { status: res.status, body: await res.json() }
  }
  return { pro, admin, call, calls, asked, sent, told, clock, wrote: name => calls.filter(c => c[0] === 'POST' && c[1] === name).map(c => c[2]) }
}
const event = (o, type = 'customer.subscription.updated') => JSON.stringify({ type, data: { object: o } })
const sig = (raw, t = T / 1000, secret = HOOK) => `t=${t},v1=${crypto.createHmac('sha256', secret).update(t + '.' + raw).digest('hex')}`

test('Stripe forms, months and the settings sent', () => {
  assert.deepEqual(formOf({ a: 1, b: [{ c: 'x y', d: null }], e: { f: true } }), ['a=1', 'b%5B0%5D%5Bc%5D=x%20y', 'e%5Bf%5D=true'])
  assert.equal(addMonths('2027-01-31T10:00:00Z', 1), '2027-02-28T10:00:00.000Z')
  assert.equal(addMonths('2026-12-26T10:00:00Z', 12), '2027-12-26T10:00:00.000Z')
  assert.deepEqual(cleanPro({ month: 4.999, year: null, feats: ['ads', 'coach'], other: 1 }), { month: 5, year: null, feats: ['coach', 'ads'] })
  for (const bad of [{ month: 0 }, { month: '5' }, { trial: 1.5 }, { free: -1 }, { feats: ['all'] }, { open: 'yes' }, {}, null]) assert.equal(cleanPro(bad), null, JSON.stringify(bad))
})

test('only what Stripe signed, and lately, is heard', () => {
  const raw = event({ id: 'sub_1' })
  assert.equal(signedByStripe(raw, sig(raw), HOOK, T), true)
  for (const [r, h, s, t] of [[raw + ' ', sig(raw), HOOK, T], [raw, sig(raw, T / 1000, 'other'), HOOK, T], [raw, sig(raw), HOOK, T + 6 * 60e3], [raw, '', HOOK, T], [raw, 't=1,v1=zz', HOOK, 1000], [raw, sig(raw, T / 1000, ''), '', T]]) assert.equal(signedByStripe(r, h, s, t), false)
})

test('while the sale is closed nothing is locked, and nothing is read about anyone', async () => {
  const w = world({ env: {}, tables: { pro_settings: [{ ...SALE, open: false }] } })
  assert.deepEqual(await w.pro.configFor(ANA), {})
  assert.equal(w.calls.some(c => c[1] === 'pro_of'), false)
  const r = await w.call('GET /api/pro')
  assert.equal(r.body.open, false); assert.equal('month' in r.body, false)
  assert.equal((await w.call('POST /api/pro/checkout', { per: 'month' })).body.code, 'closed')
  // Closed after having been open: a card still paying keeps its page, and nothing is locked.
  const again = pro_of => world({ tables: { pro_settings: [{ ...SALE, open: false }], pro_of } }).pro.configFor(ANA)
  assert.deepEqual(await again({ pro: true, sub: { id: 'sub_1' } }), { pro: { locked: [] } }); assert.deepEqual(await again({ pro: false }), {})
  // 0016 not run: the same.
  assert.deepEqual(await world({ tables: { pro_settings: { status: 404 } } }).pro.configFor(ANA), {})
})

test('open: locked for those without access, never for the owner, nor when it cannot be told', async () => {
  const at = async (pro_of, user = ANA) => (await world({ tables: { pro_settings: [SALE], pro_of } }).pro.configFor(user)).pro.locked
  assert.deepEqual(await at({ pro: false, used: 3 }), ['coach', 'stats'])
  assert.deepEqual(await at({ pro: true }), [])
  assert.deepEqual(await at({ pro: false }, BOSS), [])
  assert.deepEqual(await at({ status: 500 }), [])
})

test('checkout: the price is the server\'s, the trial comes once, nobody pays twice', async () => {
  const stripe = { 'POST checkout/sessions': { url: 'https://checkout.stripe.com/c/x' } }
  const w = world({ tables: { pro_settings: [SALE], pro_of: { pro: false } }, stripe })
  assert.equal((await w.call('POST /api/pro/checkout', { per: 'year', eur: 1, from: 'http://localhost:5173' })).body.url, 'https://checkout.stripe.com/c/x')
  const f = w.asked[0][2]
  for (const x of ['[unit_amount]=3999', '[interval]=year', 'subscription_data[metadata][uid]=' + ANA.id, 'trial_period_days]=7', 'success_url=http://localhost:5173/#/pro?paid=1']) assert.ok(f.includes(x), x + ' in ' + f)
  const again = world({ tables: { pro_settings: [SALE], pro_of: { pro: false, had: true } }, stripe })
  await again.call('POST /api/pro/checkout', { per: 'month', from: 'https://evil.example' })
  assert.ok(!again.asked[0][2].includes('trial_period')); assert.ok(again.asked[0][2].includes('success_url=https://gym.test/'))
  for (const x of [{ sub: { id: 'sub_1' } }, { plan: { kind: 'gift', until: null } }]) assert.equal((await world({ tables: { pro_settings: [SALE], pro_of: { pro: true, ...x } }, stripe }).call('POST /api/pro/checkout', {})).body.code, 'already')
  // An address that is not Stripe's is never handed to the browser.
  assert.equal((await world({ tables: { pro_settings: [SALE], pro_of: {} }, stripe: { 'POST checkout/sessions': { url: 'https://evil.example' } } }).call('POST /api/pro/checkout', {})).status, 502)
})

test('Stripe\'s test mode is for the owner alone, and cannot open the sale', async () => {
  const env = { ...LIVE_ENV, STRIPE_SECRET_KEY: 'sk_test_x' }, stripe = { 'POST checkout/sessions': { url: 'https://checkout.stripe.com/c/x' } }
  const w = world({ env, tables: { pro_settings: [{ ...SALE, open: false }], pro_of: {} }, stripe })
  assert.equal((await w.call('POST /api/pro/checkout', {})).status, 403)
  assert.equal((await w.call('POST /api/pro/checkout', {}, BOSS)).status, 200)
  await w.call('POST /api/admin/open', { password: 'x' }, BOSS)
  const r = await w.call('POST /api/admin/pro', { open: true }, BOSS)
  assert.deepEqual([r.body.code, r.body.missing], ['not-ready', ['stripe']])
})

test('the sale opens only when everything is there', async () => {
  let row = { ...SALE, open: false, month: null, licence: false, status: false }
  const w = world({ tables: { 'GET pro_settings': () => [row], 'POST pro_settings': b => { row = { ...row, ...b }; return [] } } })
  await w.call('POST /api/admin/open', { password: 'x' }, BOSS)
  assert.deepEqual((await w.call('POST /api/admin/pro', { open: true }, BOSS)).body.missing, ['price', 'licence', 'status'])
  assert.equal((await w.call('POST /api/admin/pro', { month: 4.99, licence: true, status: true }, BOSS)).status, 200)
  assert.equal((await w.call('POST /api/admin/pro', { open: true }, BOSS)).status, 200)
  // Nor can the price go while it is open.
  assert.deepEqual((await w.call('POST /api/admin/pro', { month: null }, BOSS)).body.missing, ['price'])
  assert.equal((await w.call('POST /api/admin/pro', { month: 0.2 }, BOSS)).body.code, 'number')
})

test('the panel\'s routes stay shut to others, and without the password', async () => {
  const w = world()
  for (const k of ['pro', 'pro/gift', 'pro/take', 'pro/paid', 'pro/invite']) {
    assert.equal((await w.call('POST /api/admin/' + k, { uid: ANA.id, span: 'life' })).status, 404, k)
    assert.equal((await w.call('POST /api/admin/' + k, { uid: ANA.id, span: 'life' }, BOSS)).status, 403, k)
  }
  assert.equal(w.calls.length, 0)
})

test('given, paid by hand, taken back, and for a friend with no account', async () => {
  let plan = null
  const w = world({ tables: { 'GET plans': () => (plan ? [plan] : []), 'POST plans': b => { plan = b; return [] }, 'DELETE plans': () => { plan = null; return [] }, stripe_subs: [{ id: 'sub_1' }] }, stripe: { 'POST subscriptions/sub_1': stripeSub({ cancel_at_period_end: true }), 'GET subscriptions/sub_1': stripeSub({ cancel_at_period_end: true }) } })
  await w.call('POST /api/admin/open', { password: 'x' }, BOSS)
  const a = (k, b) => w.call('POST /api/admin/pro/' + k, { uid: ANA.id, ...b }, BOSS)
  await a('gift', { span: '3m', tell: true }); assert.deepEqual(w.told, [[ANA.id, 'Ton accès complet à GymTrack est offert pendant 3 mois. Tu n’as rien à faire ni à payer.']]); assert.equal(plan.until, '2027-03-26T12:00:00.000Z')
  // A payment goes on from the end of what they had.
  await a('paid', { eur: 4.99, how: 'Espèces', span: '1m' }); assert.deepEqual([plan.kind, plan.until], ['hand', '2027-04-26T12:00:00.000Z'])
  assert.deepEqual(w.wrote('pro_payments'), [{ uid: ANA.id, eur: 4.99, how: 'Espèces', months: 1 }])
  for (const b of [{ eur: -1, how: 'x', span: '1m' }, { eur: 5, how: '', span: '1m' }, { eur: 5, how: 'x', span: 'life' }]) assert.equal((await a('paid', b)).body.code, 'number')
  // For life: a card they had is not charged again.
  assert.equal(w.asked.length, 0); await a('gift', { span: 'life' })
  assert.equal(plan.until, null); assert.deepEqual(w.asked[0].slice(0, 3), ['POST', 'subscriptions/sub_1', 'cancel_at_period_end=true'])
  assert.equal((await a('paid', { eur: 5, how: 'x', span: '1m' })).body.code, 'already')
  assert.equal((await a('gift', { span: '2m' })).status, 400)
  await a('take'); assert.equal(plan, null)
  const inv = await a('invite', { name: 'Nassim', span: 'life' })
  assert.match(inv.body.code, /^[A-Z0-9]{8}$/)
  assert.deepEqual([w.wrote('gymbro_invites')[0].gift, w.wrote('gymbro_invites')[0].name], ['life', 'Nassim'])
  assert.deepEqual(w.wrote('admin_log').map(x => x.action), ['open', 'pro-gift', 'pro-paid', 'pro-gift', 'pro-take', 'pro-invite'])
})

test('the webhook keeps what Stripe says now, not what the event says', async () => {
  const w = world({ stripe: { 'GET subscriptions/sub_1': stripeSub({ status: 'past_due' }), 'GET subscriptions/sub_2': stripeSub({ id: 'sub_2', metadata: {} }) } })
  const hook = async (raw, h = sig(raw)) => (await w.pro.routes['POST /api/stripe/webhook'](new Request('https://gym.test/x', { method: 'POST', body: raw, headers: { 'stripe-signature': h } }), {}, { json: (status, b) => new Response(JSON.stringify(b), { status }) })).status
  assert.equal(await hook(event({ id: 'sub_1', status: 'active' }), 't=1,v1=00'), 400); assert.equal(w.asked.length, 0)
  assert.equal(await hook(event({ id: 'sub_1', status: 'active' })), 200)
  assert.equal(await hook(event({ subscription: 'sub_1' }, 'invoice.paid')), 200)
  assert.equal(await hook(event({ parent: { subscription_details: { subscription: 'sub_1' } } }, 'invoice.paid')), 200)
  assert.deepEqual(w.wrote('stripe_subs').map(x => [x.uid, x.status, x.eur, x.per]), Array(3).fill([ANA.id, 'past_due', 4.99, 'month']))
  // Not ours, unknown, or no subscription at all: heard, and nothing kept.
  for (const e of [event({ id: 'sub_2' }), event({ id: 'sub_9' }), event({ id: 'ch_1' }, 'charge.succeeded'), event({ id: '../x' })]) assert.equal(await hook(e), 200)
  assert.equal(w.wrote('stripe_subs').length, 3)
  // The newer shape, where the period is on the item.
  assert.equal(rowOf(stripeSub({ current_period_end: undefined, items: { data: [{ current_period_end: T / 1000, price: {} }] } }), 'u').until, '2026-12-26T12:00:00.000Z')
})

test('a subscription that cannot be kept is said again, or ended when its account is gone', async () => {
  const run = async status => {
    const w = world({ tables: { 'POST stripe_subs': { status } }, stripe: { 'GET subscriptions/sub_1': stripeSub(), 'DELETE subscriptions/sub_1': stripeSub({ status: 'canceled' }) } }), raw = event({ id: 'sub_1' })
    const r = await w.pro.routes['POST /api/stripe/webhook'](new Request('https://gym.test/x', { method: 'POST', body: raw, headers: { 'stripe-signature': sig(raw) } }), {}, { json: (s, b) => new Response(JSON.stringify(b), { status: s }) })
    return [r.status, w.asked.map(a => a[0]).join()]
  }
  assert.deepEqual(await run(503), [500, 'GET'])
  assert.deepEqual(await run(409), [200, 'GET,DELETE'])
})

test('an account is not deleted while its card would go on being charged', async () => {
  const subs = { stripe_subs: [{ id: 'sub_1' }] }
  assert.equal(await world().pro.endAll(ANA.id), true)
  assert.equal(await world({ tables: { stripe_subs: { status: 404 } } }).pro.endAll(ANA.id), true)
  assert.equal(await world({ tables: { stripe_subs: { status: 503 } } }).pro.endAll(ANA.id), false)
  assert.equal(await world({ tables: subs, stripe: { 'DELETE subscriptions/sub_1': {} } }).pro.endAll(ANA.id), true)
  assert.equal(await world({ env: {}, tables: subs }).pro.endAll(ANA.id), false)
})

test('the goal is looked at once a day, after 10:00, and told once', async () => {
  let row = { ...SALE, open: false }, people = 99
  const w = world({ tables: { 'GET pro_settings': () => [row], 'PATCH pro_settings': b => { row = { ...row, ...b }; return [row] }, people_a_day: () => people } })
  w.clock.t = Date.parse('2026-12-26T08:00:00Z'); assert.equal(await w.pro.tick(), 0); assert.equal(row.goal_day, null)
  w.clock.t = T; assert.equal(await w.pro.tick(), 0); assert.equal(row.goal_day, '2026-12-26')
  people = 104; w.clock.t += 60e3; assert.equal(await w.pro.tick(), 0)
  w.clock.t += 864e5; assert.equal(await w.pro.tick(), 1); assert.equal(w.sent[0][0], BOSS.id); assert.match(w.sent[0][1], /104 personnes/)
  w.clock.t += 864e5; assert.equal(await w.pro.tick(), 0); assert.equal(w.sent.length, 1)
})

test('the panel sees access and what is waiting, and not the test cards', async () => {
  const until = new Date(T + 864e5).toISOString()
  const w = world({ tables: { pro_settings: [SALE], plans: [{ uid: ANA.id, kind: 'gift', until: null }, { uid: id(5), kind: 'hand', until: '2026-01-01T00:00:00Z' }], stripe_subs: [{ uid: ANA.id, status: 'trialing', per: 'month', eur: '4.99', until, ending: false }, { uid: id(6), status: 'canceled', ended_at: '2026-12-03T00:00:00Z' }], gymbro_invites: [{ code: 'A', name: 'Nassim', gift: 'life' }] } })
  const { offer, by } = await w.pro.forPanel(BOSS.id)
  assert.deepEqual([offer.stripe, offer.missing, offer.gone, offer.waiting.length, offer.month, by.size], ['live', [], 1, 1, 4.99, 1])
  assert.deepEqual(by.get(ANA.id), { plan: { kind: 'gift', until: null }, sub: { status: 'trialing', per: 'month', eur: 4.99, until, ending: false } })
  assert.ok(w.calls.find(c => c[1] === 'stripe_subs')[3].includes('live=is.true'))
  assert.equal(JSON.stringify(offer).includes('sk_live'), false)
})

test('the Coach says 402 to those whose free requests are used, never to the owner', async () => {
  const w = world({ tables: { coach_gate: b => (b.meal ? 'pro-meal' : 'pro') } })
  assert.deepEqual([await w.admin.coachGate(ANA), await w.admin.coachGate(ANA, true), await w.admin.coachGate(BOSS)], ['pro', 'pro-meal', ''])
  const seen = []
  const coach = makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl: async () => { throw new Error('asked Claude') }, gate: async (u, meal) => { seen.push(meal); return 'pro' } })
  const ask = headers => coach.routes['POST /api/coach/claude/v1/messages'](new Request('https://gym.test/x', { method: 'POST', headers, body: JSON.stringify({ model: 'claude-haiku-5-5', messages: [{ role: 'user', content: 'x' }] }) }), { user: ANA })
  const r = await ask({}); await ask({ 'x-gt-for': 'meal' })
  assert.equal(r.status, 402); assert.equal((await r.json()).error.message, 'gt-pro'); assert.deepEqual(seen, [false, true])
})

test('through the whole server: Stripe gets in without a session, a page of another site does not', async () => {
  const kept = [], env = { SUPABASE_URL: 'https://sb.test', SUPABASE_PUBLISHABLE_KEY: 'p', SUPABASE_SECRET_KEY: 's', ...LIVE_ENV }
  const h = makeHandler(env, async (url, init = {}) => {
    if (String(url).includes('api.stripe.com')) return new Response(JSON.stringify(stripeSub()))
    if (String(url).includes('stripe_subs')) kept.push(JSON.parse(init.body))
    return new Response('[]')
  })
  const raw = event({ id: 'sub_1' }), t = Math.floor(Date.now() / 1000)
  const post = headers => h(new Request('https://gym.test/api/stripe/webhook', { method: 'POST', body: raw, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } }))
  assert.equal((await post({ 'stripe-signature': sig(raw, t) })).status, 200); assert.equal(kept.length, 1)
  assert.equal((await post({})).status, 400)
  assert.equal((await post({ 'stripe-signature': sig(raw, t), origin: 'https://evil.example' })).status, 403)
  assert.equal((await h(new Request('https://gym.test/api/pro'))).status, 401)
  assert.equal(kept.length, 1)
})
