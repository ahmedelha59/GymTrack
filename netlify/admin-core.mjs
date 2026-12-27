// GymTrack: the owner's admin panel (docs/dev/ADMIN.md), and the two measures behind it.
//   - POST /api/seen: an open app says so now and then, with the seconds it was on screen;
//   - coachUse: what each question to the Coach used of the Claude key (coach-proxy.mjs calls it);
//   - settings(): the switches of the whole app (sign-ups, invitations, Coach, maintenance);
//   - /api/admin/*: for one account only, the one whose e-mail is SUPPORT_EMAIL, and only for two
//     hours after its password was typed again. To anyone else these routes do not exist.
//
// What it does (write, limit, suspend, delete, announce...) is kept in admin_log.
//
// The panel gets numbers: workouts counted by day, time, tokens, who invited whom. Messages, weight,
// meals, the sets themselves and what was asked to the Coach are never read here. The one exception is
// what people wrote to support.
import crypto from 'node:crypto'
import { showHandle } from '../frontend/src/lib/handle.js'
import { plainName } from './duo-core.mjs'

export const PASS_COOKIE = 'gt_admin'
export const PASS_MS = 2 * 3600e3
export const DAYS = 30
const DAY = 86400e3
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** An open app speaks every 5 minutes (frontend/src/lib/use-time.ts): silent for longer, it is gone. */
const HERE_MS = 7 * 60e3

/** The day in Paris, 'YYYY-MM-DD', as the database counts them (0014_admin.sql). */
export const parisDay = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
const dayNo = d => Math.round(Date.parse(d + 'T00:00:00Z') / DAY)

/* ---------- what a question costs ---------- */
// Dollars per million tokens: [input, cache write (5 min), cache read, output]. From
// platform.claude.com/docs/en/about-claude/pricing, 2026-12-26. `over`: the prompt's size past
// which the second list applies. A model that is not here counts its tokens, at no price.
const PRICES = [
  [/^claude-haiku-5-5/, { p: [0.1, 0.125, 0.01, 0.5], over: 100_000, q: [0.5, 0.625, 0.05, 2.5] }],
  [/^claude-sonnet-5-[56]/, { p: [2, 2.5, 0.1, 10] }],
  [/^claude-opus-5-[56]/, { p: [4, 5, 0.2, 20] }]
]
const SEARCH = 0.01
const int = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0)

/** Anthropic's `usage` as { i, w, r, o, usd }. */
export function costOf(model, usage) {
  const u = usage || {}
  const i = int(u.input_tokens), w = int(u.cache_creation_input_tokens), r = int(u.cache_read_input_tokens), o = int(u.output_tokens)
  const price = PRICES.find(([re]) => re.test(String(model || '')))?.[1]
  const p = !price ? [0, 0, 0, 0] : price.over && i + w + r > price.over ? price.q : price.p
  return { i, w, r, o, usd: (i * p[0] + w * p[1] + r * p[2] + o * p[3]) / 1e6 + int(u.server_tool_use?.web_search_requests) * SEARCH }
}

/* ---------- the figures ---------- */
/** What each part of the score is out of, and the share of accounts that earns all of it. */
export const SCORE = [
  { k: 'start', max: 25, goal: 0.9 },    // did a first workout
  { k: 'steady', max: 30, goal: 0.7 },   // trained in the last 7 days
  { k: 'stay', max: 25, goal: 0.7 },     // more than 30 days old, and here in the last 7
  { k: 'bring', max: 20, goal: 0.4 }     // brought someone who made an account
]
/** Suspended accounts carry a date far away (Supabase's ban). */
export const suspended = (u, now = Date.now()) => Date.parse(u?.banned_until || '') > now
const sum = (a, n = a.length) => a.slice(-n).reduce((x, y) => x + y, 0)

/**
 * One line per account, from admin_data() (0014_admin.sql) and the accounts. Days are oldest first,
 * today last. `last`: days since they were last here, -1 when never.
 */
export function peopleOf(data, users, now, limits = new Map()) {
  const today = data?.today || parisDay(now), T = dayNo(today)
  const days = [...Array(DAYS).keys()].map(i => new Date((T - DAYS + 1 + i) * DAY).toISOString().slice(0, 10))
  const measured = data?.since ? T - dayNo(data.since) + 1 : 0
  const by = new Map(), kids = new Map(), pend = new Map()
  for (const [from, to, used] of data?.invites || []) {
    if (to) { by.set(to, from); kids.set(from, (kids.get(from) || 0) + 1) } else if (!used) pend.set(from, (pend.get(from) || 0) + 1)
  }
  const push = new Set(data?.push || [])
  return users.map(u => {
    const w = data?.work?.[u.id], use = data?.use?.[u.id] || {}, ask = data?.coach?.[u.id] || {}, seen = data?.seen?.[u.id]
    const col = (o, i) => days.map(d => Number(o[d]?.[i]) || 0)
    const s = days.map(d => Number(w?.days?.[d]) || 0), secs = col(use, 0), o = col(use, 1)
    const made = u.created_at ? parisDay(Date.parse(u.created_at)) : today, joined = Math.max(0, T - dayNo(made))
    const here = [seen?.at, data?.saved?.[u.id]].filter(Boolean).map(x => parisDay(Date.parse(x))).concat(w?.last && w.last <= today ? [w.last] : []).sort().pop()
    const last = here ? Math.max(0, T - dayNo(here)) : -1
    const total = Number(w?.n) || 0, brought = kids.get(u.id) || 0
    // Days they came, out of those that could be seen: the measure and the account may be younger than 14 days.
    const span = Math.max(1, Math.min(14, Math.max(measured, 1), joined + 1))
    const came = days.slice(-span).filter((d, i) => (o.slice(-span)[i] || secs.slice(-span)[i] || s.slice(-span)[i])).length
    const sc = Math.round(Math.min(1, sum(s) / 12) * 50 + came / span * 30 + Math.min(1, brought / 2) * 20)
    const tk = [1, 2, 3, 4].map(i => sum(col(ask, i)))
    const on = seen && now - Date.parse(seen.at) < HERE_MS && seen.st !== 'off' ? seen.st : ''
    return {
      // Some signed up with their e-mail address as their name: what is before the @, as everywhere.
      id: u.id, name: plainName(u.user_metadata?.name).replace(/@\S*$/, ''), ...(u.handle ? { h: showHandle(u.handle) } : {}),
      joined, last, on, dev: seen?.dev || '', app: !!seen?.app, push: push.has(u.id),
      total, s, m: secs, o, q: col(ask, 0), usd: col(ask, 5), tk,
      ...(suspended(u, now) ? { off: true } : {}), ...(limits.has(u.id) ? { lim: limits.get(u.id) } : {}),
      by: by.get(u.id) || '', kids: brought, pend: pend.get(u.id) || 0,
      sc, st: !total ? 'never' : last < 0 || last > 10 ? 'risk' : sc >= 65 ? 'loyal' : 'reg'
    }
  })
}

/** The app's score out of 100. A part nobody can be counted in yet (`rate` null) is left out of it. */
export function scoreOf(people) {
  const share = (list, f) => (list.length ? list.filter(f).length / list.length : null)
  const rate = {
    start: share(people, p => p.total > 0),
    steady: share(people, p => sum(p.s, 7) > 0),
    stay: share(people.filter(p => p.joined > 30), p => p.last >= 0 && p.last < 7),
    bring: share(people, p => p.kids > 0)
  }
  const parts = SCORE.map(x => ({ ...x, rate: rate[x.k], pts: rate[x.k] == null ? null : Math.round(Math.min(1, rate[x.k] / x.goal) * x.max) }))
  const on = parts.filter(x => x.pts != null), out = on.reduce((a, x) => a + x.max, 0)
  return { total: out ? Math.round(on.reduce((a, x) => a + x.pts, 0) / out * 100) : 0, parts }
}

/** Who an announcement reaches: `to` is 'all' or a state (peopleOf), among those who take notifications. */
export const audience = (people, to) => people.filter(p => p.push && !p.off && (to === 'all' || p.st === to))
const TO = ['all', 'never', 'risk', 'reg', 'loyal']

const SETTINGS = { signups: true, invites: true, coach: true, maintenance: false, note: '', coach_budget: null }
/** The switches sent, checked; null when there is nothing usable. */
export function cleanSettings(b) {
  const out = {}
  for (const k of ['signups', 'invites', 'coach', 'maintenance']) if (typeof b?.[k] === 'boolean') out[k] = b[k]
  if (typeof b?.note === 'string') out.note = b.note.trim().slice(0, 200)
  if (b?.coach_budget === null) out.coach_budget = null
  else if (Number.isFinite(b?.coach_budget) && b.coach_budget >= 0) out.coach_budget = Math.min(100000, Math.round(b.coach_budget * 100) / 100)
  return Object.keys(out).length ? out : null
}

/* A code to choose a new password with (views: "Have a reset code from your admin?"). No 0/O, 1/I/L. */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: 10 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('')
export const cleanCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20)
const CODE_MS = 24 * 3600e3

/* ---------- the routes ---------- */
/**
 * @param {object} o
 * @param {Function} o.sbJson      Supabase call with the service key
 * @param {Function} o.users       () => every account, with its username
 * @param {Function} o.checkPassword (user, password) => 'ok' | 'wrong' | 'busy'
 * @param {string} o.ownerEmail
 * @param {Function} o.write       (from, to, text) => conversation id: a message from support
 * @param {Function} o.notify      (uid, payload) => how many devices got it
 * @param {string} o.secret        signs the pass
 * @param {object} [o.pro]          subscriptions (pro-core.mjs)
 */
export function makeAdmin({ sbJson, users, checkPassword, ownerEmail = '', secret = '', now = () => Date.now(), write = async () => '', notify = async () => 0, pro = null }) {
  const want = String(ownerEmail || '').trim().toLowerCase()
  const isOwner = u => !!want && !!u?.id && String(u.email || '').trim().toLowerCase() === want
  const rpc = (name, body) => sbJson('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) })
  const log = (uid, action, detail = {}) => sbJson('/rest/v1/admin_log', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ uid, action, detail }) }).catch(() => {})

  const rows = r => (r?.ok && Array.isArray(r.body) ? r.body : [])
  const enc = encodeURIComponent

  /* The app's switches, read at most every 30 s by each instance. Not readable (0015 not run, the
     database not answering): the last ones known, else everything open. */
  let known = SETTINGS, readAt = -Infinity, reading = null
  function settings() {
    if (now() - readAt < 30e3) return Promise.resolve(known)
    reading ||= sbJson('/rest/v1/app_settings?id=eq.1&select=signups,invites,coach,maintenance,note,coach_budget').then(r => {
      const row = rows(r)[0]
      if (row) known = { ...SETTINGS, ...row, coach_budget: row.coach_budget == null ? null : Number(row.coach_budget) }
    }).catch(() => {}).then(() => { readAt = now(); reading = null; return known })
    return reading
  }

  /**
   * Why the Coach may not answer this person now: 'off', 'pro' (free requests used), 'pro-meal',
   * 'limit', 'budget', or '' (coach_gate). The owner needs no subscription.
   */
  async function coachGate(user, meal = false) {
    try {
      const r = await rpc('coach_gate', { u: user.id, ...(meal ? { meal } : {}) }), no = r?.ok && typeof r.body === 'string' ? r.body : ''
      return no.startsWith('pro') && isOwner(user) ? '' : no
    } catch { return '' }
  }

  const hashOf = (uid, code) => crypto.createHmac('sha256', 'gt-reset|' + secret).update(uid + '|' + cleanCode(code)).digest('base64url')
  /** Uses up a reset code: true when it was the right one (5 tries, one day). */
  async function takeCode(uid, code) {
    if (cleanCode(code).length !== 10) return false
    const r = await rpc('reset_take', { u: uid, h: hashOf(uid, code) }).catch(() => null)
    return r?.ok === true && r.body === true
  }

  /* The pass: who and until when, signed. It is worth nothing without the session it was given to. */
  const sign = text => crypto.createHmac('sha256', 'gt-admin|' + secret).update(text).digest('base64url')
  const passFor = uid => { const text = uid + '.' + (now() + PASS_MS); return text + '.' + sign(text) }
  const cookie = (req, v) => `${PASS_COOKIE}=${v}; Path=/api; HttpOnly; SameSite=Strict${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}; Max-Age=${v ? PASS_MS / 1000 : 0}`
  function hasPass(req, uid) {
    const raw = (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(PASS_COOKIE + '='))
    const [who, until, mac] = (raw || '').slice(PASS_COOKIE.length + 1).split('.')
    if (!secret || who !== uid || !(Number(until) > now()) || !mac) return false
    const a = Buffer.from(mac), b = Buffer.from(sign(who + '.' + until))
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }

  const none = json => json(404, { error: 'not available in GymTrack', code: 'not-available' })
  const owned = fn => (req, s, ctx) => (isOwner(s.user) ? fn(req, s, ctx) : none(ctx.json))
  const locked = fn => owned((req, s, ctx) => (hasPass(req, s.user.id) ? fn(req, s, ctx) : ctx.json(403, { error: 'type your password', code: 'admin-locked' })))

  async function figures() {
    const [r, all, lim] = await Promise.all([rpc('admin_data', { span: DAYS }), users(), sbJson('/rest/v1/admin_users?coach_day=not.is.null&select=uid,coach_day')])
    if (!r.ok || !r.body) return null
    return { data: r.body, people: peopleOf(r.body, all, now(), new Map(rows(lim).map(x => [x.uid, x.coach_day]))) }
  }
  const whoOf = u => (u?.handle ? showHandle(u.handle) : plainName(u?.user_metadata?.name).replace(/@\S*$/, '')) || 'Sans nom'
  const note = async (s, action, u, more = {}) => {
    const who = typeof u === 'string' ? (await users()).find(x => x.id === u) : u
    return log(s.user.id, action, { who: whoOf(who), id: who?.id || u, ...more })
  }
  // An action on one account, found by its id. Never on the owner's own, unless `self`.
  const on = (fn, self = false) => async (req, s, ctx) => {
    const b = await ctx.readBody(req)
    const u = UUID.test(b.uid) ? (await users()).find(x => x.id === b.uid) : null
    if (!u) return ctx.json(404, { error: 'no such account', code: 'gone' })
    if (!self && isOwner(u)) return ctx.json(400, { error: 'not on your own account', code: 'self' })
    return fn(req, s, ctx, u, b)
  }

  const routes = {
    // An app on screen. The database trusts no more seconds than really went by (use_add).
    'POST /api/seen': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const b = await readBody(req)
      const st = b.st === 'train' || b.st === 'off' ? b.st : 'on'
      const r = await rpc('use_add', {
        u: s.user.id, secs: Math.min(900, int(b.s)), st, dev: ['iphone', 'android', 'pc'].includes(b.dev) ? b.dev : '', inst: b.app === true, fresh: b.fresh === true
      }).catch(() => null)
      return json(200, { ok: !!r?.ok })
    },

    'GET /api/admin/session': owned(async (req, s, { json }) => json(200, { open: hasPass(req, s.user.id) })),

    'POST /api/admin/open': owned(async (req, s, { json, readBody }) => {
      const b = await readBody(req)
      const how = typeof b.password === 'string' && b.password ? await checkPassword(s.user, b.password) : 'wrong'
      if (how === 'busy') return json(503, { error: 'try again in a moment', code: 'busy' })
      if (how !== 'ok') { await log(s.user.id, 'refused'); return json(403, { error: 'wrong password', code: 'current-wrong' }) }
      await log(s.user.id, 'open')
      const res = json(200, { open: true })
      res.headers.append('Set-Cookie', cookie(req, passFor(s.user.id)))
      return res
    }),

    'POST /api/admin/close': owned(async (req, s, { json }) => {
      const res = json(200, { open: false })
      res.headers.append('Set-Cookie', cookie(req, ''))
      return res
    }),

    'GET /api/admin/data': locked(async (req, s, { json }) => {
      const got = await figures()
      if (!got) return json(503, { error: 'the figures are not ready', code: 'no-figures' })
      readAt = -Infinity
      const [set, open, sale] = await Promise.all([settings(), sbJson('/rest/v1/support_requests?status=eq.open&select=id&limit=1000'), pro ? pro.forPanel(s.user.id) : null])
      if (sale) for (const p of got.people) Object.assign(p, sale.by.get(p.id))
      const inv = got.data.invites || []
      return json(200, {
        today: got.data.today, since: got.data.since || '', at: now(), me: s.user.id, score: scoreOf(got.people), people: got.people, settings: set, ...(sale ? { pro: sale.offer } : {}),
        support: rows(open).length, invites: { made: inv.length, used: inv.filter(x => x[2]).length }
      })
    }),

    // What people wrote to support, the open ones first.
    'GET /api/admin/support': locked(async (req, s, { json }) => {
      const pick = q => sbJson('/rest/v1/support_requests?' + q + '&select=id,uid,topic,body,info,status,created_at,conv_id&order=created_at.desc')
      const [open, done] = await Promise.all([pick('status=eq.open&limit=100'), pick('status=eq.done&limit=30')])
      if (!open.ok) return json(503, { error: 'try again in a moment', code: 'busy' })
      return json(200, { list: [...rows(open), ...rows(done)].map(x => ({ id: x.id, uid: x.uid, topic: x.topic, body: x.body, info: x.info || {}, done: x.status === 'done', at: x.created_at, c: x.conv_id || '' })) })
    }),

    // Answer it (in the person's messages), close it, or open it again.
    'POST /api/admin/support': locked(async (req, s, { json, readBody }) => {
      const b = await readBody(req)
      const x = UUID.test(b.id) ? rows(await sbJson(`/rest/v1/support_requests?id=eq.${enc(b.id)}&select=id,uid,topic`))[0] : null
      if (!x) return json(404, { error: 'no such request', code: 'gone' })
      const text = typeof b.text === 'string' ? b.text.trim() : ''
      if (text && !await write(s.user.id, x.uid, text)) return json(502, { error: 'message not sent', code: 'not-sent' })
      const r = await sbJson(`/rest/v1/support_requests?id=eq.${enc(x.id)}`, { method: 'PATCH', body: JSON.stringify({ status: b.done === false ? 'open' : 'done' }) })
      await note(s, b.done === false ? 'support-open' : text ? 'support-answer' : 'support-done', x.uid, { topic: x.topic })
      return r.ok ? json(200, { ok: true }) : json(502, { error: 'not closed', code: 'not-closed' })
    }),

    'POST /api/admin/write': locked(on(async (req, s, { json }, u, b) => {
      const c = await write(s.user.id, u.id, typeof b.text === 'string' ? b.text : '')
      if (!c) return json(400, { error: 'message not sent', code: 'not-sent' })
      await note(s, 'write', u)
      return json(200, { c })
    })),

    // Coach requests a day for one person: a number, 0 for none, null for the usual limit.
    'POST /api/admin/limit': locked(on(async (req, s, { json }, u, b) => {
      const day = b.day === null ? null : Number.isInteger(b.day) && b.day >= 0 && b.day <= 1000 ? b.day : undefined
      if (day === undefined) return json(400, { error: 'a number from 0 to 1000', code: 'number' })
      const r = await sbJson('/rest/v1/admin_users', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ uid: u.id, coach_day: day }) })
      if (!r.ok) return json(503, { error: 'not saved', code: 'not-saved' })
      await note(s, 'limit', u, { day })
      return json(200, { ok: true })
    }, true)),

    // Suspended: signed out at the next request and cannot sign in, everything kept.
    'POST /api/admin/suspend': locked(on(async (req, s, { json }, u, b) => {
      const off = b.off === true
      const r = await sbJson('/auth/v1/admin/users/' + enc(u.id), { method: 'PUT', body: JSON.stringify({ ban_duration: off ? '876000h' : 'none' }) })
      if (!r.ok) return json(502, { error: 'not saved', code: 'not-saved' })
      // Locked out, they are not charged again either. Restored, starting again is theirs to choose.
      if (off && pro) await pro.stop(u.id, true).catch(e => console.error('stop', e?.message))
      await note(s, off ? 'suspend' : 'restore', u)
      return json(200, { ok: true })
    })),

    // A code the owner hands over; the person types it on the sign-in page with a new password.
    'POST /api/admin/reset': locked(on(async (req, s, { json }, u) => {
      const code = newCode()
      const r = await sbJson('/rest/v1/reset_codes', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ uid: u.id, hash: hashOf(u.id, code), expires_at: new Date(now() + CODE_MS).toISOString(), tries: 0 }) })
      if (!r.ok) return json(503, { error: 'not saved', code: 'not-saved' })
      await note(s, 'reset', u)
      return json(200, { code: code.slice(0, 5) + '-' + code.slice(5) })
    })),

    // For good, with everything of theirs (on delete cascade). The name is typed back.
    'POST /api/admin/delete': locked(on(async (req, s, { json }, u, b) => {
      if (typeof b.name !== 'string' || b.name.trim().toLowerCase() !== whoOf(u).toLowerCase()) return json(400, { error: 'type the name', code: 'confirm-name' })
      if (pro && !await pro.endAll(u.id).catch(() => false)) return json(502, { error: 'their card would go on being charged', code: 'card' })
      const r = await sbJson('/auth/v1/admin/users/' + enc(u.id), { method: 'DELETE' })
      if (!r.ok) return json(502, { error: 'not deleted', code: 'not-deleted' })
      await note(s, 'delete', u)
      return json(200, { ok: true })
    })),

    'POST /api/admin/settings': locked(async (req, s, { json, readBody }) => {
      const set = cleanSettings(await readBody(req))
      if (!set) return json(400, { error: 'nothing to change', code: 'missing' })
      const r = await sbJson('/rest/v1/app_settings', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ id: 1, ...set }) })
      if (!r.ok) return json(503, { error: 'not saved', code: 'not-saved' })
      readAt = -Infinity
      await log(s.user.id, 'settings', set)
      return json(200, { settings: await settings() })
    }),

    // A notification to everyone who takes them, or to one state of accounts.
    'POST /api/admin/announce': locked(async (req, s, { json, readBody }) => {
      const b = await readBody(req)
      const text = typeof b.text === 'string' ? b.text.trim().slice(0, 180) : ''
      if (!text || !TO.includes(b.to)) return json(400, { error: 'text and audience required', code: 'missing' })
      const got = await figures()
      if (!got) return json(503, { error: 'the figures are not ready', code: 'no-figures' })
      const list = audience(got.people, b.to)
      let sent = 0
      for (let i = 0; i < list.length; i += 20) {
        const n = await Promise.all(list.slice(i, i + 20).map(p => notify(p.id, { title: 'GymTrack', body: text, tag: 'gt-announce', url: '#/home' }).catch(() => 0)))
        sent += n.filter(x => x > 0).length
      }
      await log(s.user.id, 'announce', { to: b.to, text, sent })
      return json(200, { sent, of: list.length })
    }),

    'GET /api/admin/log': locked(async (req, s, { json }) => {
      const r = await sbJson(`/rest/v1/admin_log?uid=eq.${enc(s.user.id)}&select=id,at,action,detail&order=id.desc&limit=60`)
      return r.ok ? json(200, { list: rows(r) }) : json(503, { error: 'try again in a moment', code: 'busy' })
    })
  }

  if (pro) Object.assign(routes, pro.adminRoutes({ locked, on, note, log, write }))

  /** One question answered by Claude. Quiet: a count that fails must not break the answer. */
  async function coachUse(uid, model, usage) {
    const c = costOf(model, usage)
    if (!uid || !(c.i + c.w + c.r + c.o)) return
    try {
      const r = await rpc('coach_add', { u: uid, i: c.i, r: c.r, w: c.w, o: c.o, cost: Number(c.usd.toFixed(8)) })
      if (!r?.ok) console.error('coach use not counted', r?.status)
    } catch (e) { console.error('coach use not counted', e?.message) }
  }

  return { routes, isOwner, coachUse, coachGate, settings, takeCode }
}
