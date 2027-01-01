// GymTrack: what stands in front of every /api route (docs/dev/SECURITY.md).
//   - refuseCrossSite: a request that changes something must come from the app's own page, as JSON;
//   - LIMITS + makeLimiter: how often each sensitive route may be used, counted in Postgres
//     (supabase/migrations/0012_security.sql) since a function's own memory does not last;
//   - passwordProblem: the password rules for a new account, breached ones included;
//   - harden: the headers on every answer.
import crypto from 'node:crypto'
import { passwordProblem as weakPassword } from '../api/password.js'

const MIN = 60, HOUR = 3600, DAY = 86400

/** Per signed-in account: [how many, in how many seconds]. A route not listed has no limit here. */
export const LIMITS = {
  // Costs money: each one is a paid call to Claude.
  'POST /api/coach/claude/v1/messages': [[30, 10 * MIN], [120, DAY]],
  // Reaches someone else's phone.
  'POST /api/push/test': [[5, 10 * MIN]],
  'POST /api/chat/send': [[30, MIN], [1000, DAY]],
  'POST /api/chat/answer': [[60, HOUR]],
  'POST /api/chat/result': [[30, HOUR]],
  'POST /api/chat/react': [[60, MIN]],
  'POST /api/chat/group': [[20, DAY]],
  'POST /api/live/invite': [[20, HOUR]],
  'POST /api/social/follow': [[100, DAY]],
  'POST /api/social/post': [[60, DAY]],
  'POST /api/social/tag': [[60, HOUR]],
  'POST /api/social/react': [[60, MIN]],
  'POST /api/social/comment': [[15, MIN]],
  // Could be used to find out who has an account, or to fill the tables.
  'POST /api/gymbros/invite': [[60, DAY]],
  'GET /api/social/find': [[60, MIN]],
  'PUT /api/profile/avatar': [[30, HOUR]],
  'POST /api/push/subscribe': [[60, HOUR]],
  // An open app speaks every 5 minutes, and when it is left or comes back.
  'POST /api/seen': [[60, 10 * MIN]],
  // Checks the password.
  'POST /api/pro/checkout': [[10, 10 * MIN], [40, DAY]],
  'POST /api/pro/portal': [[10, 10 * MIN]],
  'POST /api/pro/stop': [[10, 10 * MIN]],
  'POST /api/admin/open': [[5, 15 * MIN], [20, DAY]],
  'POST /api/admin/announce': [[10, DAY]],
  'POST /api/account/delete': [[5, 15 * MIN]]
}
/**
 * Signing in. From one address: 30 tries in 15 minutes and 300 a day over all accounts (a gym's
 * wifi is one address for everyone on it), 10 in 30 minutes and 40 a day on one account. On one
 * account from anywhere: 30 an hour, 100 a day. One address can so never use up an account's own
 * count, which would keep its owner out too. Signing up: per address.
 */
export const LOGIN_IP = [[30, 15 * MIN], [300, DAY]]
export const LOGIN_NAME_IP = [[10, 30 * MIN], [40, DAY]]
export const LOGIN_NAME = [[30, HOUR], [100, DAY]]
export const REGISTER_IP = [15, HOUR]
/** Asking for a reset code by e-mail: per address, and per account so that nobody's mailbox is filled. */
export const FORGOT_IP = [10, 15 * MIN]
export const FORGOT_WHO = [[5, HOUR], [10, DAY]]
/** Trying the digits, per account: at 8 of them (6 at least), 20 tries a day find none. */
export const CODE_WHO = [[6, HOUR], [20, DAY]]
/** Asking whether a username is free, per address: typing one asks a few times. */
export const HANDLE_IP = [120, 10 * MIN]

/** The caller's address, as Netlify saw it. X-Forwarded-For is the caller's to write: never read. */
export const clientIp = req => String(req.headers.get('x-nf-client-connection-ip') || '').trim().slice(0, 64) || 'unknown'

/**
 * Counts uses. `hit([[name, [max, seconds]], ...])` answers the seconds to wait, 0 when allowed.
 * What identifies someone is hashed with the server's key before it is stored. Without the table
 * (0012 not run yet, or the database not answering) this instance counts in its own memory.
 */
export function makeLimiter({ sbJson, secret, now = () => Date.now() }) {
  const mem = new Map()
  const keyOf = name => crypto.createHmac('sha256', secret || 'gymtrack').update(name).digest('base64url').slice(0, 32)
  function local(rules) {
    const t = now()
    if (mem.size > 5000) for (const [k, v] of mem) if (v.until <= t) mem.delete(k)
    let wait = 0
    for (const { k, n, s } of rules) {
      let e = mem.get(k)
      if (!e || e.until <= t) mem.set(k, e = { hits: 0, until: t + s * 1000 })
      if (++e.hits > n) wait = Math.max(wait, Math.ceil((e.until - t) / 1000), 1)
    }
    return wait
  }
  return async function hit(list) {
    // The window is part of the key: one route may have a limit by the minute and one by the day.
    const rules = list.map(([name, [n, s]]) => ({ k: keyOf(name + '|' + s), n, s }))
    if (!rules.length) return 0
    try {
      const r = await sbJson('/rest/v1/rpc/rate_hit', { method: 'POST', body: JSON.stringify({ rules }) })
      if (r?.ok && Number.isFinite(Number(r.body)) && r.body !== null) return Number(r.body)
    } catch { /* counted here instead */ }
    return local(rules)
  }
}

/**
 * Why a request may not go through, or null: { status, error, code }. Only what changes something is
 * looked at. A browser always sends Origin (or at least Sec-Fetch-Site) with it; a caller that sends
 * neither is no browser, and so carries nobody's cookie by accident.
 * @param {(origin: string) => boolean} [trusted]  other origins that serve the app (local dev)
 */
export function refuseCrossSite(req, trusted = () => false) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return null
  const origin = req.headers.get('origin')
  const site = req.headers.get('sec-fetch-site')
  const mine = !!origin && (origin === new URL(req.url).origin || trusted(origin))
  if (origin ? !mine : !!site && site !== 'same-origin' && site !== 'none') return { status: 403, error: 'cross-site request refused', code: 'cross-site' }
  const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (type ? type !== 'application/json' : req.body != null) return { status: 415, error: 'send application/json', code: 'content-type' }
  return null
}

export const MIN_PASSWORD = 12
/**
 * What is wrong with a new account's password: 'too-short', 'too-long', 'too-common', or null.
 * Known leaked ones are looked up at Have I Been Pwned by the first 5 characters of the SHA-1, so
 * neither the password nor its hash leaves this server; no answer in 2 s lets it through.
 */
export async function passwordProblem(password, name, fetchImpl = globalThis.fetch) {
  const pw = String(password || '')
  if ([...pw].length < MIN_PASSWORD) return 'too-short'
  const weak = weakPassword(pw, name)
  if (weak) return weak
  const sha = crypto.createHash('sha1').update(pw).digest('hex').toUpperCase()
  try {
    const r = await fetchImpl('https://api.pwnedpasswords.com/range/' + sha.slice(0, 5), { headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(2000) })
    if (!r.ok) return null
    const hit = (await r.text()).split(/\r?\n/).find(l => l.startsWith(sha.slice(5) + ':'))
    return hit && Number(hit.split(':')[1]) > 0 ? 'too-common' : null
  } catch { return null }
}

/** Two secrets compared in the same time whether or not they start alike. */
export function sameSecret(a, b) {
  const h = v => crypto.createHash('sha256').update(String(v || '')).digest()
  return !!a && !!b && crypto.timingSafeEqual(h(a), h(b))
}

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin'
}
export function harden(res) {
  for (const [k, v] of Object.entries(HEADERS)) res.headers.set(k, v)
  return res
}
