// GymTrack: subscriptions (docs/dev/ADMIN.md, step 3; supabase/migrations/0016_pro.sql).
//
// Everything is free until the owner opens the sale in the panel. Once open, what is in `feats` is
// for those who have access: given by the owner (for life or until a day), paid by hand, or paid by
// card. Cards never come near this server: Stripe's own page takes them, then tells us through a
// signed webhook. What it tells is not trusted as is either: the subscription is asked again from
// Stripe, so events that come late, twice or out of order all end in the same state.
//
// Settings that cannot be read (0016 not run, database down) mean: closed, everything free.
import crypto from 'node:crypto'
import { newInviteCode } from './duo-core.mjs'

export const FEATS = ['coach', 'stats', 'nutrition', 'ads']
/** How long access is given for, in months; null for life. */
export const SPANS = { life: null, '1m': 1, '3m': 3, '1y': 12 }
const TOLD = { life: 'à vie', '1m': 'pendant 1 mois', '3m': 'pendant 3 mois', '1y': 'pendant 1 an' }
const STRIPE = 'https://api.stripe.com/v1/'
// Pinned, so that a newer default in the dashboard changes nothing here.
const STRIPE_VERSION = '2024-06-20'
const LIVE = ['trialing', 'active', 'past_due']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const SUB = /^sub_[A-Za-z0-9]+$/
const CLOSED = { open: false, month: null, year: null, trial: 7, free: 10, feats: FEATS, licence: false, status: false, goal: 100, told: false, goal_day: null }

/** An object as Stripe reads it: a[b][0]=c. Empty values are left out. */
export function formOf(o, at = '') {
  return Object.entries(o).flatMap(([k, v]) => {
    const key = at ? `${at}[${k}]` : k
    return v == null ? [] : typeof v === 'object' ? formOf(v, key) : [encodeURIComponent(key) + '=' + encodeURIComponent(String(v))]
  }).flat()
}

/** Whether Stripe really signed this body, less than 5 minutes ago. */
export function signedByStripe(raw, header, secret, now = Date.now()) {
  const parts = String(header || '').split(',').map(x => x.trim().split('='))
  const t = Number(parts.find(([k]) => k === 't')?.[1])
  if (!secret || !t || Math.abs(now / 1000 - t) > 300) return false
  const want = crypto.createHmac('sha256', secret).update(t + '.' + raw).digest()
  return parts.some(([k, v]) => {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v || '')) return false
    return crypto.timingSafeEqual(Buffer.from(v, 'hex'), want)
  })
}

/** A day so many months later; the 31st becomes the last day of a shorter month. */
export function addMonths(t, n) {
  const d = new Date(t), day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + n)
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()))
  return d.toISOString()
}

const price = v => (v === null ? null : Number.isFinite(v) && v >= 1 && v <= 999 ? Math.round(v * 100) / 100 : undefined)
const whole = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : undefined)
/** The offer's settings sent by the panel, checked; null when one of them is wrong or none is there. */
export function cleanPro(b) {
  const read = {
    open: v => (typeof v === 'boolean' ? v : undefined), licence: v => (typeof v === 'boolean' ? v : undefined), status: v => (typeof v === 'boolean' ? v : undefined),
    month: price, year: price, trial: v => whole(v, 0, 90), free: v => whole(v, 0, 1000), goal: v => whole(v, 1, 1e6),
    feats: v => (Array.isArray(v) && v.every(f => FEATS.includes(f)) ? FEATS.filter(f => v.includes(f)) : undefined)
  }
  const out = {}
  for (const [k, fn] of Object.entries(read)) if (b && Object.hasOwn(b, k)) { const v = fn(b[k]); if (v === undefined) return null; out[k] = v }
  return Object.keys(out).length ? out : null
}

/** A subscription of Stripe's as a row of stripe_subs. */
export function rowOf(sub, uid) {
  const item = sub.items?.data?.[0], p = item?.price
  const at = v => (v ? new Date(v * 1000).toISOString() : null)
  return {
    id: sub.id, uid, customer: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || '',
    status: sub.status, per: p?.recurring?.interval === 'year' ? 'year' : 'month', eur: (Number(p?.unit_amount) || 0) / 100,
    until: at(sub.current_period_end || item?.current_period_end), ending: !!(sub.cancel_at_period_end || sub.cancel_at), live: sub.livemode === true,
    ...(sub.created ? { since: at(sub.created) } : {}), ended_at: at(sub.ended_at)
  }
}

/**
 * @param {object} o
 * @param {Function} o.sbJson   Supabase call with the service key
 * @param {Function} o.users    () => every account
 * @param {Function} o.isOwner  user => the owner's account, who has everything
 * @param {Function} o.notify   (uid, payload) => notification
 * @param {Function} o.trusted  origin => it serves the app too (local dev)
 */
export function makePro({ env = {}, sbJson, fetchImpl = globalThis.fetch, users = async () => [], isOwner = () => false, notify = async () => 0, trusted = () => false, now = () => Date.now() }) {
  const key = String(env.STRIPE_SECRET_KEY || '').trim(), hook = String(env.STRIPE_WEBHOOK_SECRET || '').trim()
  // 'live': cards are really charged. 'test': Stripe's test mode, for the owner alone.
  const mode = !key || !hook ? '' : /^(sk|rk)_live_/.test(key) ? 'live' : /^(sk|rk)_test_/.test(key) ? 'test' : ''
  const rows = r => (r?.ok && Array.isArray(r.body) ? r.body : [])
  const enc = encodeURIComponent
  const upsert = (table, row) => sbJson('/rest/v1/' + table, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(row) })

  async function stripe(path, body, method = body ? 'POST' : 'GET') {
    const r = await fetchImpl(STRIPE + path, {
      method, signal: AbortSignal.timeout(10e3),
      headers: { Authorization: 'Bearer ' + key, 'Stripe-Version': STRIPE_VERSION, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      ...(body ? { body: formOf(body).join('&') } : {})
    })
    const data = await r.json().catch(() => null)
    if (!r.ok) console.error('stripe', method, path.split('/')[0], r.status, data?.error?.code || data?.error?.type || '')
    return { ok: r.ok, status: r.status, body: data }
  }

  /* The offer, read at most every 30 s by each instance. */
  let known = CLOSED, readAt = -Infinity, reading = null
  function settings() {
    if (now() - readAt < 30e3) return Promise.resolve(known)
    reading ||= sbJson('/rest/v1/pro_settings?id=eq.1&select=' + Object.keys(CLOSED).join()).then(r => {
      const x = rows(r)[0]
      if (x) known = { ...CLOSED, ...x, month: x.month == null ? null : Number(x.month), year: x.year == null ? null : Number(x.year) }
    }).catch(() => {}).then(() => { readAt = now(); reading = null; return known })
    return reading
  }
  const fresh = () => { readAt = -Infinity; return settings() }
  /** What is missing before the sale may open. */
  const missing = set => [set.month ? '' : 'price', mode === 'live' ? '' : 'stripe', set.licence ? '' : 'licence', set.status ? '' : 'status'].filter(Boolean)

  const NOBODY = { pro: false, plan: null, sub: null, had: false, used: 0 }
  async function accessOf(uid) {
    const r = await sbJson('/rest/v1/rpc/pro_of', { method: 'POST', body: JSON.stringify({ u: uid }) }).catch(() => null)
    return r?.ok && r.body ? { ...NOBODY, ...r.body } : null
  }
  /** What this account may not use. Its access could not be read: nothing is taken from anyone. */
  const lockedFor = (user, set, mine) => (!set.open || !mine || mine.pro || isOwner(user) ? [] : set.feats)
  /** What /api/config says: nothing at all while everything is free (and nothing is read without Stripe). */
  async function configFor(user) {
    if (!user) return {}
    const set = await settings()
    if (!set.open && !mode) return {}
    const mine = await accessOf(user.id)
    // Closed again after having been open: whoever pays by card must still find where to stop.
    return set.open || mine?.sub ? { pro: { locked: lockedFor(user, set, mine) } } : {}
  }

  /** Access for so long, from today or from the end of what they already have. */
  async function give(uid, span, kind = 'gift') {
    if (!Object.hasOwn(SPANS, span)) return false
    const had = kind === 'hand' ? rows(await sbJson(`/rest/v1/plans?uid=eq.${enc(uid)}&select=until`))[0] : null
    const from = Math.max(now(), Date.parse(had?.until || '') || 0)
    const r = await upsert('plans', { uid, kind, until: SPANS[span] === null ? null : addMonths(from, SPANS[span]) })
    // Everything given for life: the card stops being charged.
    if (r.ok && span === 'life') await stop(uid, true).catch(() => {})
    return r.ok
  }

  /** The subscriptions still running; null when it cannot be told. */
  const subsOf = async uid => {
    const r = await sbJson(`/rest/v1/stripe_subs?uid=eq.${enc(uid)}&status=in.(${LIVE.join()})&select=id`)
    return r.ok ? rows(r) : r.status === 404 ? [] : null   // 404: no such table, 0016 was not run
  }
  /** The subscription as Stripe has it now, kept here. False: try again. */
  async function sync(id) {
    if (!SUB.test(id || '')) return true
    const r = await stripe('subscriptions/' + id)
    if (!r.ok) return r.status === 404
    const uid = r.body?.metadata?.uid
    if (!UUID.test(uid || '')) return true   // sold by something else of the same Stripe account
    const saved = await upsert('stripe_subs', rowOf(r.body, uid))
    if (saved.ok) return true
    // The account is gone: nobody is left to use it, so nobody pays.
    if (saved.status === 409) return !LIVE.includes(r.body.status) || (await stripe('subscriptions/' + id, null, 'DELETE')).ok
    return false
  }
  /** No further payment after the period already paid (or the other way round). */
  async function stop(uid, on) {
    const list = await subsOf(uid)
    let ok = !!list
    for (const s of list || []) {
      const r = await stripe('subscriptions/' + s.id, { cancel_at_period_end: on })
      ok = r.ok && await sync(s.id) && ok
    }
    return ok
  }
  /** Before an account is deleted: its cards are no longer charged. False: do not delete yet. */
  async function endAll(uid) {
    const list = await subsOf(uid)
    if (list && !list.length) return true
    if (!list || !key) return false
    for (const s of list) { const r = await stripe('subscriptions/' + s.id, null, 'DELETE'); if (!r.ok && r.status !== 404) return false }
    return true
  }

  /* The page Stripe comes back to: the site the app is open on, if it is one of ours. */
  const home = (req, from) => (typeof from === 'string' && trusted(from) ? from : new URL(req.url).origin) + '/#/pro'
  const signedIn = fn => (req, s, h) => (s.user ? fn(req, s, h) : h.json(401, { error: 'not signed in' }))
  const pub = x => (x ? { status: x.status, per: x.per, eur: Number(x.eur), until: x.until, ending: !!x.ending } : null)

  const routes = {
    'GET /api/pro': signedIn(async (req, s, { json }) => {
      const [set, mine] = await Promise.all([settings(), accessOf(s.user.id)])
      const m = mine || NOBODY, boss = isOwner(s.user), sale = set.open || boss
      return json(200, {
        open: set.open, feats: set.feats, locked: lockedFor(s.user, set, mine), used: Number(m.used) || 0, free: set.free,
        plan: m.plan, sub: pub(m.sub),
        ...(sale ? { month: set.month, year: set.year, trial: m.had ? 0 : set.trial, buy: set.open ? mode === 'live' : mode === 'test' } : {}),
        ...(boss ? { owner: true } : {})
      })
    }),

    // Stripe's page for one of the two prices. The price is read here, never taken from the page.
    'POST /api/pro/checkout': signedIn(async (req, s, { json, readBody }) => {
      const b = await readBody(req), per = b.per === 'year' ? 'year' : 'month'
      const set = await fresh(), eur = set[per]
      if (!(set.open ? mode === 'live' : mode === 'test' && isOwner(s.user)) || !eur) return json(403, { error: 'not for sale', code: 'closed' })
      const mine = await accessOf(s.user.id)
      if (!mine) return json(503, { error: 'try again in a moment', code: 'busy' })
      if (mine.sub || (mine.plan && !mine.plan.until)) return json(409, { error: 'already have it', code: 'already' })
      const r = await stripe('checkout/sessions', {
        mode: 'subscription', client_reference_id: s.user.id, customer_email: s.user.email,
        line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(eur * 100), recurring: { interval: per }, product_data: { name: 'GymTrack Pro' } } }],
        subscription_data: { metadata: { uid: s.user.id }, trial_period_days: mine.had || !set.trial ? null : set.trial },
        success_url: home(req, b.from) + '?paid=1', cancel_url: home(req, b.from)
      })
      return r.ok && /^https:\/\/checkout\.stripe\.com\//.test(r.body?.url || '') ? json(200, { url: r.body.url }) : json(502, { error: 'no payment page', code: 'stripe' })
    }),

    // Stripe's page to change the card and get the invoices.
    'POST /api/pro/portal': signedIn(async (req, s, { json, readBody }) => {
      const [b, mine] = await Promise.all([readBody(req), accessOf(s.user.id)])
      if (!mine?.sub) return json(404, { error: 'no subscription', code: 'gone' })
      const r = await stripe('billing_portal/sessions', { customer: mine.sub.customer, return_url: home(req, b.from) })
      return r.ok && /^https:\/\/billing\.stripe\.com\//.test(r.body?.url || '') ? json(200, { url: r.body.url }) : json(502, { error: 'no page', code: 'stripe' })
    }),

    // Stop at the end of what is paid, or change one's mind before that.
    'POST /api/pro/stop': signedIn(async (req, s, { json, readBody }) => {
      const b = await readBody(req)
      if (!(await subsOf(s.user.id))?.length) return json(404, { error: 'no subscription', code: 'gone' })
      return await stop(s.user.id, b.stop !== false) ? json(200, { ok: true }) : json(502, { error: 'not changed', code: 'stripe' })
    }),

    // Stripe says something changed. An answer other than 2xx makes it say so again later.
    'POST /api/stripe/webhook': async (req, s, { json }) => {
      const raw = await req.text()
      if (raw.length > 1e6 || !signedByStripe(raw, req.headers.get('stripe-signature'), hook, now())) return json(400, { error: 'bad signature' })
      let ev = null
      try { ev = JSON.parse(raw) } catch { return json(400, { error: 'bad JSON' }) }
      const o = ev?.data?.object || {}, type = String(ev?.type || '')
      const ref = type.startsWith('customer.subscription.') ? o.id : type.startsWith('checkout.session.') || type.startsWith('invoice.') ? o.subscription || o.parent?.subscription_details?.subscription : ''
      const id = typeof ref === 'string' ? ref : ref?.id
      return !id || await sync(id) ? json(200, { ok: true }) : json(500, { error: 'not kept, send it again' })
    }
  }

  /** What the panel shows: the offer, who has access, and what is waiting. */
  async function forPanel(ownerId) {
    const [set, plans, subs, waiting] = await Promise.all([
      fresh(), sbJson('/rest/v1/plans?select=uid,kind,until,since&limit=5000'), sbJson('/rest/v1/stripe_subs?live=is.true&select=uid,status,per,eur,until,ending,ended_at&order=since&limit=5000'),
      sbJson(`/rest/v1/gymbro_invites?from_uid=eq.${enc(ownerId)}&gift=not.is.null&used_at=is.null&select=code,name,gift&order=created_at.desc`)
    ])
    const by = new Map(), of = uid => by.get(uid) || by.set(uid, {}).get(uid)
    for (const p of rows(plans)) if (!p.until || Date.parse(p.until) > now()) of(p.uid).plan = { kind: p.kind, until: p.until }
    const month = new Date(now()).toISOString().slice(0, 7)
    let gone = 0
    for (const x of rows(subs)) {
      if (LIVE.includes(x.status)) of(x.uid).sub = pub(x)
      else if (String(x.ended_at || '').startsWith(month)) gone++
    }
    const { goal_day, told, ...offer } = set
    return { offer: { ...offer, ready: plans.ok, stripe: mode, missing: missing(set), gone, waiting: rows(waiting) }, by }
  }

  /** The panel's own routes. `locked`, `on`, `note`, `log`, `write`: admin-core.mjs. */
  const adminRoutes = ({ locked, on, note, log, write }) => ({
    'POST /api/admin/pro': locked(async (req, s, { json, readBody }) => {
      const set = cleanPro(await readBody(req))
      if (!set) return json(400, { error: 'check the numbers', code: 'number' })
      const next = { ...await fresh(), ...set }
      // Cards must be able to pay, and the owner to have said yes to the rest.
      if (next.open && missing(next).length) return json(400, { error: 'not ready to open', code: 'not-ready', missing: missing(next) })
      const r = await upsert('pro_settings', { id: 1, ...set })
      if (!r.ok) return json(503, { error: 'not saved', code: 'not-saved' })
      await log(s.user.id, 'pro', set)
      await fresh()
      return json(200, { ok: true })
    }),

    'POST /api/admin/pro/gift': locked(on(async (req, s, { json }, u, b) => {
      if (!Object.hasOwn(SPANS, b.span)) return json(400, { error: 'for how long?', code: 'missing' })
      if (!await give(u.id, b.span)) return json(503, { error: 'not saved', code: 'not-saved' })
      if (b.tell === true && u.id !== s.user.id) await write(s.user.id, u.id, `Ton accès complet à GymTrack est offert ${TOLD[b.span]}. Tu n’as rien à faire ni à payer.`).catch(e => console.error('gift message', e?.message))
      await note(s, 'pro-gift', u, { span: b.span })
      return json(200, { ok: true })
    })),

    'POST /api/admin/pro/take': locked(on(async (req, s, { json }, u) => {
      const r = await sbJson('/rest/v1/plans?uid=eq.' + enc(u.id), { method: 'DELETE' })
      if (!r.ok) return json(503, { error: 'not saved', code: 'not-saved' })
      await note(s, 'pro-take', u)
      return json(200, { ok: true })
    })),

    // Paid outside the app: noted, and access goes on from the end of what they had.
    'POST /api/admin/pro/paid': locked(on(async (req, s, { json }, u, b) => {
      const eur = Number.isFinite(b.eur) && b.eur >= 0 && b.eur <= 9999 ? Math.round(b.eur * 100) / 100 : null
      const how = typeof b.how === 'string' ? b.how.trim().slice(0, 40) : ''
      if (eur === null || !how || !SPANS[b.span]) return json(400, { error: 'check the payment', code: 'number' })
      const had = rows(await sbJson(`/rest/v1/plans?uid=eq.${enc(u.id)}&select=until`))[0]
      if (had && !had.until) return json(409, { error: 'has it for life', code: 'already' })
      const paid = await sbJson('/rest/v1/pro_payments', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ uid: u.id, eur, how, months: SPANS[b.span] }) })
      if (!paid.ok || !await give(u.id, b.span, 'hand')) return json(503, { error: 'not saved', code: 'not-saved' })
      await note(s, 'pro-paid', u, { eur, how, span: b.span })
      return json(200, { ok: true })
    })),

    // For a friend with no account yet: an invitation that gives access when it is used.
    'POST /api/admin/pro/invite': locked(async (req, s, { json, readBody }) => {
      const b = await readBody(req), name = typeof b.name === 'string' ? b.name.trim().slice(0, 40) : ''
      if (!name || !Object.hasOwn(SPANS, b.span)) return json(400, { error: 'name and length required', code: 'missing' })
      const code = await invite(s.user.id, name, b.span)
      if (!code) return json(503, { error: 'not saved', code: 'not-saved' })
      await log(s.user.id, 'pro-invite', { who: name, span: b.span })
      return json(200, { code })
    })
  })
  async function invite(from, name, gift) {
    for (let i = 0; i < 3; i++) {
      const code = newInviteCode()
      const r = await sbJson('/rest/v1/gymbro_invites', { method: 'POST', body: JSON.stringify({ code, from_uid: from, name, gift, created_at: new Date(now()).toISOString() }) })
      if (r.ok) return code
      if (r.status !== 409) break
    }
    return ''
  }

  /** Once a day after 10:00 in Paris: tells the owner when enough people come every day. */
  async function tick() {
    const set = await settings()
    const [day, hour] = new Date(now()).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ')
    if (set.open || set.told || set.goal_day === day || Number(hour.slice(0, 2)) < 10) return 0
    const mine = await sbJson(`/rest/v1/pro_settings?id=eq.1&told=is.false&or=(goal_day.is.null,goal_day.lt.${day})`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ goal_day: day }) })
    known = { ...known, goal_day: day }
    if (!rows(mine).length) return 0
    const r = await sbJson('/rest/v1/rpc/people_a_day', { method: 'POST', body: '{}' })
    if (!r.ok || !(Number(r.body) >= set.goal)) return 0
    const boss = (await users()).find(isOwner)
    if (!boss) return 0
    await sbJson('/rest/v1/pro_settings?id=eq.1', { method: 'PATCH', body: JSON.stringify({ told: true }) })
    await notify(boss.id, { title: 'GymTrack', body: `Objectif atteint : ${Math.round(Number(r.body))} personnes par jour. Tu peux préparer la vente.`, tag: 'gt-goal', url: '#/admin' })
    return 1
  }

  return { routes, adminRoutes, settings, configFor, forPanel, give, stop, endAll, tick, mode }
}
