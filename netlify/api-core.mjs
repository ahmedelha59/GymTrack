// GymTrack's stand-in for openGym's api/server.js, as one Netlify Function backed by Supabase.
// The app keeps talking to /api/* exactly as it did; this answers the routes a hosted, single-user
// setup needs (sign-in, the profile document, its revision) and stores the profile in the
// Supabase table `user_state` (supabase/migrations/0001_user_state.sql).
//
// Sign-in is Supabase Auth's email + password. The tokens never reach the page: they ride in an
// HttpOnly cookie, like openGym's own session cookie, so the frontend needs no Supabase code.
// The sync rules are openGym's own (api/sync-stamps.js), imported, not copied.
import crypto from 'node:crypto'
import { stampPut } from '../api/sync-stamps.js'
import { makePush, langOfState } from './push-core.mjs'
import { makeCoachProxy } from './coach-proxy.mjs'
import { makeDuo, cleanInviteCode, plainName, oldestFirst } from './duo-core.mjs'
import { makeChat } from './chat-core.mjs'
import { makeProfile } from './profile-core.mjs'
import { makeSocial } from './social-core.mjs'
import { makeAdmin, suspended } from './admin-core.mjs'
import { makePro } from './pro-core.mjs'
import { cleanHandle } from '../frontend/src/lib/handle.js'
import { CODE_WHO, FORGOT_IP, FORGOT_WHO, HANDLE_IP, LIMITS, LOGIN_IP, LOGIN_NAME, LOGIN_NAME_IP, REGISTER_IP, clientIp, harden, makeLimiter, passwordProblem, refuseCrossSite, sameSecret } from './security-core.mjs'

const COOKIE = 'gt_session'
const RESET_COOKIE = 'gt_reset', RESET_MS = 10 * 60 * 1000
const WID_KEEP = 50
const MAX_BODY = 5 * 1024 * 1024

const record = x => !!x && typeof x === 'object' && !Array.isArray(x)
const records = v => (Array.isArray(v) ? v.filter(record) : [])
const forClient = S => {
  if (!S || typeof S !== 'object' || !('_unstamped' in S || '_prior' in S)) return S
  const { _unstamped, _prior, ...rest } = S
  return rest
}
const randomHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('')

/**
 * @param {object} env  SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, SIGNUP_CODE
 * @param {typeof fetch} [fetchImpl]
 * @param {{ send?: Function, trusted?: (origin: string) => boolean }} [opts]  send: web-push's
 *   sendNotification (netlify/functions/api.mjs); trusted: other origins serving the app (dev-api.mjs);
 *   forgotMs: how long asking for a reset code takes at least
 * @returns {(req: Request) => Promise<Response>}
 */
export function makeHandler(env, fetchImpl = globalThis.fetch, { send, trusted, forgotMs = 1500 } = {}) {
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '')
  const pub = env.SUPABASE_PUBLISHABLE_KEY || ''
  const secret = env.SUPABASE_SECRET_KEY || ''
  // The shared sign-up code. Read loosely: a value pasted in Netlify with quotes, spaces or its own
  // `SIGNUP_CODE=` in front still means the code, and the code typed is read the same way.
  const signupCode = cleanInviteCode(String(env.SIGNUP_CODE || '').replace(/^\s*["']?\s*SIGNUP_CODE\s*=/i, ''))

  const sb = (path, init = {}, key = secret) => fetchImpl(base + path, {
    ...init, headers: { apikey: key, 'Content-Type': 'application/json', ...(init.headers || {}) }
  })
  const sbJson = async (path, init, key) => {
    const r = await sb(path, init, key)
    const body = await r.json().catch(() => null)
    return { ok: r.ok, status: r.status, body }
  }

  const limit = makeLimiter({ sbJson, secret })
  const wait = (seconds, cookie) => {
    const res = json(429, { error: 'too many attempts, try again later', code: 'locked', retryAfter: seconds }, cookie)
    res.headers.set('Retry-After', String(seconds))
    return res
  }

  /* ---------- session cookie ---------- */
  const secure = req => new URL(req.url).protocol === 'https:'
  const readCookie = req => {
    const raw = (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))
    if (!raw) return null
    try { const v = JSON.parse(atob(decodeURIComponent(raw.slice(COOKIE.length + 1)))); return v && v.a && v.r ? v : null }
    catch { return null }
  }
  const setCookie = (req, tok) => {
    const attrs = `Path=/api; HttpOnly; SameSite=Strict${secure(req) ? '; Secure' : ''}`
    if (!tok) return `${COOKIE}=; ${attrs}; Max-Age=0`
    const v = encodeURIComponent(btoa(JSON.stringify({ a: tok.access_token, r: tok.refresh_token })))
    return `${COOKIE}=${v}; ${attrs}; Max-Age=${60 * 60 * 24 * 365}`
  }

  const json = (status, body, cookie) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) }
  })

  // What the app is told about the signed-in account: its id and name, never the e-mail.
  // `owner`: the admin panel's one account (admin-core.mjs). Not `admin`, which is openGym's own dashboard.
  const publicUser = u => ({ id: u.id, name: plainName(u.user_metadata?.name) || 'me', admin: false, ...(admin.isOwner(u) ? { owner: true } : {}) })

  // Who is asking: the Supabase user behind the cookie, refreshing the access token when it has
  // run out. `cookie` is set when the tokens changed (refreshed) or must go (refused).
  async function session(req) {
    const tok = readCookie(req)
    if (!tok) return { user: null }
    const me = await sbJson('/auth/v1/user', { headers: { Authorization: 'Bearer ' + tok.a } }, pub)
    if (me.ok && me.body?.id) return suspended(me.body) ? { user: null, cookie: setCookie(req, null) } : { user: me.body, token: tok.a }
    const fresh = await sbJson('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: tok.r }) }, pub)
    // Supabase not answering, or asking to slow down, is no verdict on the session: it is kept.
    if (!fresh.ok && (fresh.status === 429 || fresh.status >= 500)) throw Object.assign(new Error('try again in a moment'), { status: 503 })
    if (!fresh.ok || !fresh.body?.user) return { user: null, cookie: setCookie(req, null) }
    return { user: fresh.body.user, token: fresh.body.access_token, cookie: setCookie(req, fresh.body) }
  }

  /* ---------- the profile document ---------- */
  async function readState(uid) {
    const r = await sbJson(`/rest/v1/user_state?uid=eq.${encodeURIComponent(uid)}&select=state,rev,wid`)
    if (!r.ok) throw new Error('state read failed: ' + r.status)
    const row = r.body?.[0]
    return row ? { ...row.state, _rev: Number(row.rev) || 0, ...(row.wid ? { _wid: row.wid } : {}) } : null
  }

  // Compare-and-write: the row moves only if it is still at the revision read, so two devices
  // pushing at once cannot both win (the second gets the 409 and merges, as with openGym).
  async function writeState(uid, curRev, state, exists) {
    const row = { state, rev: state._rev, wid: state._wid, updated_at: new Date().toISOString() }
    const r = exists
      ? await sbJson(`/rest/v1/user_state?uid=eq.${encodeURIComponent(uid)}&rev=eq.${curRev}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) })
      : await sbJson('/rest/v1/user_state', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ uid, ...row }) })
    if (r.status === 409) return false
    if (!r.ok) throw new Error('state write failed: ' + r.status)
    return Array.isArray(r.body) && r.body.length === 1
  }

  // openGym's commitState (api/server.js), minus the self-hosted extras (media, integrations).
  function commit(cur, state, { overRead, stamped }) {
    const curRev = cur?._rev || 0
    delete state.active
    const storedReset = Number(cur?.resetAt) || 0
    if (storedReset > (Number(state.resetAt) || 0)) {
      state.resetAt = cur.resetAt
      if (cur.resetIds && typeof cur.resetIds === 'object') state.resetIds = cur.resetIds
      else delete state.resetIds
    }
    const report = {}
    stampPut(cur, state, { overRead, stamped, report })
    state._rev = curRev + (report.changed ? 2 : 1)
    state._wids = [...(Array.isArray(cur?._wids) ? cur._wids : []), ...(cur?._wid ? [cur._wid] : [])]
      .filter(x => typeof x === 'string').slice(-WID_KEEP)
    state._wid = randomHex(8)
    JSON.stringify(state)   // a document nested too deep throws RangeError here, before any write
    return { ok: true, ts: state._ts || null, rev: curRev + 1, wid: state._wid }
  }

  async function readBody(req) {
    if (Number(req.headers.get('content-length')) > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 })
    const text = await req.text()
    if (text.length > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 })
    let body
    try { body = text ? JSON.parse(text) : {} } catch { body = null }
    if (!body || typeof body !== 'object') throw Object.assign(new Error('invalid JSON'), { status: 400 })
    return body
  }

  async function signIn(email, password) {
    // With the server's key: once Supabase asks a CAPTCHA of everyone else (SECURITY.md), only this
    // server can still try a password, and the limits below are the only way in.
    return sbJson('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) })
  }

  // What is typed in the sign-in field when it is no e-mail address: a username, or the name the
  // account was made with before there were usernames. The two may be two accounts, so both are
  // tried. Names are not unique: the oldest account has it, so a newcomer cannot take someone's.
  async function emailsFor(name) {
    if (name.indexOf('@') > 0) return [name.toLowerCase()]
    const handle = cleanHandle(name)
    const [r, uid] = await Promise.all([sbJson('/auth/v1/admin/users?per_page=1000'), /^[a-z0-9._]{3,20}$/.test(handle) ? social.ownerOf(handle).catch(() => '') : ''])
    const users = r.ok ? oldestFirst(r.body?.users || []) : []
    const two = [uid && users.find(x => x.id === uid), users.find(x => String(x.user_metadata?.name || '').toLowerCase() === name.toLowerCase())]
    return [...new Set(two.map(u => u?.email).filter(Boolean))]
  }

  // The accounts a name stands for, and the seconds to wait before one more try at them (0: go on).
  // Counted per account, whichever of its names is typed. A step that says no stops there, so tries
  // refused to one address are not held against the account itself.
  async function loginTry(req, name) {
    const ip = clientIp(req), rules = (k, list) => list.map(rule => [k, rule])
    let sec = await limit(rules('login:ip:' + ip, LOGIN_IP))
    if (sec) return { sec, emails: [] }
    const emails = await emailsFor(name)
    const who = emails.length ? emails.map(e => e.toLowerCase()) : [name.toLowerCase().slice(0, 254)]
    sec = await limit(who.flatMap(w => rules(`login:name-ip:${w}|${ip}`, LOGIN_NAME_IP)))
    return { sec: sec || await limit(who.flatMap(w => rules('login:name:' + w, LOGIN_NAME))), emails }
  }

  const DISABLED = { error: 'this account is suspended', code: 'disabled' }
  const banned = r => r.body?.error_code === 'user_banned' || /banned/i.test(r.body?.msg || '')
  const WRONG = { error: 'wrong name or password', code: 'bad-credentials' }
  // Sessions together send their invitation as a push (push-core's sender, made further down).
  const duo = makeDuo({
    sbJson,
    notify: (uid, payload) => push.sendPush(uid, payload),
    // `profile` and `chat` are made further down; these only run on a request, once all exist.
    avatarsOf: ids => profile.avatarsOf(ids), avOf: a => profile.avOf(a),
    onInvite: (from, to, title, at, lang) => chat.postLive(from, to, title, at, lang),
    langOf: async uid => { try { return langOfState(await readState(uid)) } catch { return '' } }
  })

  // The new password in place, this device signed in with it, and everyone who was with the old one out.
  async function changePassword(req, u, next) {
    const r = await sbJson('/auth/v1/admin/users/' + encodeURIComponent(u.id), { method: 'PUT', body: JSON.stringify({ password: next }) })
    if (!r.ok) return json(502, { error: 'the password could not be changed, ask for another code', code: 'busy' })
    const got = await signIn(u.email, next)
    if (banned(got)) return json(403, DISABLED)
    if (!got.ok || !got.body?.user) return json(502, { error: 'password changed, but signing in failed' })
    await sb('/auth/v1/logout?scope=others', { method: 'POST', headers: { Authorization: 'Bearer ' + got.body.access_token } }, pub).catch(() => {})
    return json(200, { user: publicUser(got.body.user) }, setCookie(req, got.body))
  }

  // Between the code and the new password: who proved it and until when, signed, for this browser
  // only and for that one route. A username and an e-mail of one account count as one.
  const whoOf = (emails, name) => emails.length ? [...emails].map(e => e.toLowerCase()).sort().join('|') : name.toLowerCase().slice(0, 254)
  const signReset = text => crypto.createHmac('sha256', 'gt-reset|' + secret).update(text).digest('base64url')
  const resetCookie = (req, uid) => {
    const text = uid && uid + '.' + (Date.now() + RESET_MS)
    return `${RESET_COOKIE}=${text ? text + '.' + signReset(text) : ''}; Path=/api/login/forgot; HttpOnly; SameSite=Strict${secure(req) ? '; Secure' : ''}; Max-Age=${uid ? RESET_MS / 1000 : 0}`
  }
  const resetPass = req => {
    const raw = (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(RESET_COOKIE + '='))
    const [uid, until, sig] = (raw || '').slice(RESET_COOKIE.length + 1).split('.')
    return uid && sig && Number(until) > Date.now() && sameSecret(sig, signReset(uid + '.' + until)) ? uid : null
  }

  const routes = {
    'GET /api/health': async () => json(200, { ok: true }),

    'GET /api/config': async (req, s, set) => json(200, {
      // GymTrack: what is for subscribers and closed to this account; nothing while all is free.
      ...await pro.configFor(s.user),
      // GymTrack: anyone may sign up; a gymbro's code is welcome, never asked for.
      invite_only: false, referral: true, allow_guest: true, password_login: true, passkeys: false,
      // GymTrack: a forgotten password is set anew with a code sent by e-mail.
      reset_mail: true,
      signed_in: !!s.user,
      // As openGym's server answers a session: a `coach` key (null: no server Coach here).
      ...(s.user ? { coach: null } : {}),
      // GymTrack: the Coach runs in the page through coach-proxy.mjs, when a Claude key is set.
      gymtrack_coach: coach.enabled && set.coach,
      // GymTrack: closed for a while by its owner, with a word of theirs (admin-core.mjs settings).
      ...(set.maintenance && !admin.isOwner(s.user) ? { maintenance: { note: set.note } } : {}),
      // GymTrack BFF: the app may send its reads together (POST /api/batch).
      batch: true
    }, s.cookie),

    'GET /api/me': async (req, s) => (s.user ? json(200, { user: publicUser(s.user) }, s.cookie) : json(401, { error: 'not signed in' }, s.cookie)),

    // Is this username free? Asked while it is typed, before there is an account too.
    'GET /api/handle': async (req, s) => {
      const sec = await limit([['handle:ip:' + clientIp(req), HANDLE_IP]])
      if (sec) return wait(sec, s.cookie)
      const no = await social.refuseHandle(cleanHandle((new URL(req.url).searchParams.get('h') || '').trim()), s.user?.id)
      return json(200, no || { ok: true }, s.cookie)
    },

    'POST /api/login/password': async req => {
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const pw = typeof body.password === 'string' ? body.password : ''
      if (!name || !pw) return json(400, { error: 'name and password required', code: 'missing' })
      const { sec, emails } = await loginTry(req, name)
      if (sec) return wait(sec)
      // A name nobody has goes through the same steps, so the time taken does not tell it apart.
      let r
      for (const email of emails.length ? emails : ['nobody@gymtrack.invalid']) {
        r = await signIn(email, pw.slice(0, 256))
        if (r.ok || r.status === 429 || r.status >= 500) break
      }
      if (r.status === 429) return wait(60)
      if (r.status >= 500) return json(503, { error: 'try again in a moment', code: 'busy' })
      if (banned(r)) return json(403, DISABLED)
      if (!r.ok || !r.body?.user) return json(401, WRONG)
      return json(200, { user: publicUser(r.body.user) }, setCookie(req, r.body))
    },

    // A new password with a code from the owner's panel (admin-core.mjs). Whoever is asked for, the
    // answer to a wrong code is the same, and a code dies after 5 tries.
    'POST /api/login/password-reset': async req => {
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const next = typeof body.next === 'string' ? body.next : ''
      const WRONG_CODE = { error: 'this code is wrong or has expired', code: 'reset-invalid' }
      if (!name || !body.code) return json(400, WRONG_CODE)
      const { sec, emails } = await loginTry(req, name)
      if (sec) return wait(sec)
      const weak = await passwordProblem(next, name, fetchImpl)
      if (weak) return json(400, { error: 'choose another password', code: weak })
      const all = await duo.users()
      for (const u of emails.map(e => all.find(x => String(x.email || '').toLowerCase() === e.toLowerCase())).filter(Boolean)) {
        if (!await admin.takeCode(u.id, body.code)) continue
        return changePassword(req, u, next)
      }
      return json(400, WRONG_CODE)
    },

    /* Forgotten password, by e-mail: ask for a code, type it, choose a new password. Supabase makes
       the digits and sends them (its "Reset password" template, docs/dev/SECURITY.md). */

    // Says the same whether or not there is an account, and takes about as long.
    'POST /api/login/forgot': async req => {
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name) return json(400, { error: 'name required', code: 'missing' })
      const slow = new Promise(r => setTimeout(r, forgotMs))
      const emails = await emailsFor(name)
      const who = whoOf(emails, name)
      const wt = await limit([['forgot:ip:' + clientIp(req), FORGOT_IP], ...FORGOT_WHO.map(rule => ['forgot:who:' + who, rule])])
      if (wt) return wait(wt)
      const sent = await Promise.all(emails.map(email => sbJson('/auth/v1/recover', { method: 'POST', body: JSON.stringify({ email }) }).catch(() => ({ ok: false, status: 503 }))))
      await slow
      // "Only after N seconds" means a code left less than a minute ago: it is still good. Anything
      // else is the mail itself not leaving, and saying nothing would have them wait for it.
      const lost = sent.find(r => !r.ok && !(r.status === 429 && /only request this/i.test(r.body?.msg || r.body?.message || '')))
      if (lost) {
        console.error('reset mail not sent', lost.status, lost.body?.error_code || '')
        return json(503, { error: 'the e-mail could not be sent', code: 'mail' })
      }
      return json(200, { ok: true })
    },

    // The right digits are used up here and open the last step for 10 minutes, in this browser.
    'POST /api/login/forgot/code': async req => {
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const code = String(body.code ?? '').replace(/\s/g, '')
      const WRONG_CODE = { error: 'this code is wrong or has expired', code: 'code-invalid' }
      if (!name || !/^\d{6,10}$/.test(code)) return json(400, WRONG_CODE)
      const emails = await emailsFor(name)
      const who = whoOf(emails, name)
      const wt = await limit([...LOGIN_IP.map(rule => ['login:ip:' + clientIp(req), rule]), ...CODE_WHO.map(rule => ['code:who:' + who, rule])])
      if (wt) return wait(wt)
      for (const email of emails.length ? emails : ['nobody@gymtrack.invalid']) {
        const r = await sbJson('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: 'recovery', email, token: code }) }, pub)
        if (r.status === 429) return wait(60)
        if (r.status >= 500) return json(503, { error: 'try again in a moment', code: 'busy' })
        if (banned(r)) return json(403, DISABLED)
        if (!r.ok || !r.body?.user?.id) continue
        // The session Supabase opens with it is not kept: a code alone signs nobody in.
        if (r.body.access_token) await sb('/auth/v1/logout?scope=local', { method: 'POST', headers: { Authorization: 'Bearer ' + r.body.access_token } }, pub).catch(() => {})
        return json(200, { ok: true }, resetCookie(req, r.body.user.id))
      }
      return json(400, WRONG_CODE)
    },

    'POST /api/login/forgot/password': async req => {
      const body = await readBody(req)
      const next = typeof body.next === 'string' ? body.next : ''
      const wt = await limit(LOGIN_IP.map(rule => ['login:ip:' + clientIp(req), rule]))
      if (wt) return wait(wt)
      const uid = resetPass(req)
      const r = uid && await sbJson('/auth/v1/admin/users/' + encodeURIComponent(uid))
      if (uid && r.status >= 500) return json(503, { error: 'try again in a moment', code: 'busy' })
      if (!uid || !r.ok || !r.body?.id) return json(400, { error: 'this code is wrong or has expired', code: 'code-invalid' })
      const weak = await passwordProblem(next, plainName(r.body.user_metadata?.name) || r.body.email, fetchImpl)
      if (weak) return json(400, { error: 'choose another password', code: weak })
      const res = await changePassword(req, r.body, next)
      if (res.ok) res.headers.append('Set-Cookie', resetCookie(req, null))
      return res
    },

    'POST /api/register/password': async (req, s0, set) => {
      if (!set.signups) return json(403, { error: 'new accounts are closed for now', code: 'closed' })
      const body = await readBody(req)
      // The username is the name too, unless the app sends one of its own.
      const handle = cleanHandle(String(body.handle || '').trim())
      const name = plainName(body.name) || handle
      const s = await limit([['register:ip:' + clientIp(req), REGISTER_IP]])
      if (s) return wait(s)
      const code = cleanInviteCode(body.code)
      // No code is needed. One that is given is a one-use invite a gymbro made (duo-core.mjs), or the
      // shared code links were sent with before sign-ups opened. A wrong one is said, not swallowed:
      // whoever invited them would otherwise never be linked. The app then offers to go on without.
      const invite = !code || (signupCode && code === signupCode) ? null : await duo.openInvite(code)
      if (code && code !== signupCode && !invite) return json(403, { error: 'this invite code is not valid', code: 'invite' })
      const email = (typeof body.email === 'string' && body.email.trim() ? body.email.trim() : name.includes('@') ? name : '').toLowerCase()
      if (!email) return json(400, { error: 'an e-mail address is required to create an account', code: 'email-invalid' })
      const pw = typeof body.password === 'string' ? body.password : ''
      const no = await social.refuseHandle(handle)
      if (no) return json(no.code === 'taken' ? 409 : 400, { error: 'this username cannot be used', ...no })
      const weak = await passwordProblem(pw, name, fetchImpl)
      if (weak) return json(400, { error: 'choose another password', code: weak })
      // Taken before the account exists, so one code cannot open two at the same moment.
      if (invite && !await duo.claimInvite(invite)) return json(403, { error: 'this invite code is not valid', code: 'invite' })
      const made = await sbJson('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email, password: pw, email_confirm: true, user_metadata: { name } }) })
      if (!made.ok) {
        if (invite) await duo.releaseInvite(invite).catch(e => console.error('invite', e))
        const taken = made.status === 422 || /already/i.test(made.body?.msg || made.body?.message || '')
        return taken ? json(409, { error: 'this e-mail address is already in use', code: 'email-taken' }) : json(502, { error: 'could not create the account' })
      }
      // Someone else had it a moment before: the account stands, and the app asks for another.
      if (made.body?.id) await social.firstProfile(made.body.id, handle).catch(e => console.error('username', e?.message))
      if (invite && made.body?.id) await duo.useInvite(invite, made.body.id).catch(e => console.error('invite', e))
      if (invite?.gift && made.body?.id) await pro.give(made.body.id, invite.gift).catch(e => console.error('gift', e?.message))
      const r = await signIn(email, pw)
      if (!r.ok || !r.body?.user) return json(502, { error: 'account created, but signing in failed' })
      return json(200, { user: publicUser(r.body.user) }, setCookie(req, r.body))
    },

    // `s.token` is the live one (the cookie's may have run out and been renewed on the way in), so
    // the session really ends at Supabase too.
    'POST /api/logout': async (req, s) => {
      if (s.token) await sb('/auth/v1/logout?scope=local', { method: 'POST', headers: { Authorization: 'Bearer ' + s.token } }, pub).catch(() => {})
      return json(200, { ok: true }, setCookie(req, null))
    },

    'POST /api/logout/all': async (req, s) => {
      if (s.token) await sb('/auth/v1/logout?scope=global', { method: 'POST', headers: { Authorization: 'Bearer ' + s.token } }, pub).catch(() => {})
      return json(200, { ok: true }, setCookie(req, null))
    },

    // What can prove it is them, for "Delete my account": here always the password. No `passkeys`
    // list: Settings then shows no passkey rows, which this server could not serve.
    'GET /api/account/passkeys': async (req, s) => (s.user ? json(200, { password: true }, s.cookie) : json(401, { error: 'not signed in' }, s.cookie)),

    // The account and everything of it: every table's row goes with it (on delete cascade). The
    // name typed back and the current password, checked by signing in with it.
    'POST /api/account/delete': async (req, s) => {
      if (!s.user) return json(401, { error: 'not signed in' }, s.cookie)
      const body = await readBody(req)
      if (typeof body.name !== 'string' || body.name.trim() !== publicUser(s.user).name) return json(400, { error: 'type your account name', code: 'confirm-name' }, s.cookie)
      const pw = typeof body.current === 'string' ? body.current : ''
      const proof = pw ? await signIn(s.user.email, pw) : null
      if (proof?.status === 429) return json(429, { error: 'too many attempts', code: 'locked', retryAfter: 60 }, s.cookie)
      if (!proof?.ok || proof.body?.user?.id !== s.user.id) return json(403, { error: 'wrong password', code: 'current-wrong' }, s.cookie)
      // GymTrack: a card that could not be stopped would go on being charged for an account that is gone.
      if (!await pro.endAll(s.user.id).catch(() => false)) return json(502, { error: 'their card would go on being charged', code: 'card' }, s.cookie)
      const r = await sbJson(`/auth/v1/admin/users/${encodeURIComponent(s.user.id)}`, { method: 'DELETE' })
      if (!r.ok) throw new Error('account delete failed: ' + r.status)
      return json(200, { ok: true }, setCookie(req, null))
    },

    'GET /api/data': async (req, s) => {
      if (!s.user) return json(401, { error: 'not signed in' }, s.cookie)
      const state = await readState(s.user.id)
      return json(200, { state: forClient(state), rev: state?._rev || 0 }, s.cookie)
    },

    'GET /api/data/rev': async (req, s) => {
      if (!s.user) return json(401, { error: 'not signed in' }, s.cookie)
      const doc = await readState(s.user.id)
      return json(200, { rev: doc?._rev || 0, ...(doc?._wid ? { wid: doc._wid } : {}) }, s.cookie)
    },

    'PUT /api/data': async (req, s) => {
      if (!s.user) return json(401, { error: 'not signed in' }, s.cookie)
      const body = await readBody(req)
      if (!body.state || typeof body.state !== 'object') return json(400, { error: 'state required' }, s.cookie)
      if (!Array.isArray(body.state) && !Object.keys(body.state).some(k => k !== '_rev' && k !== '_ts')) return json(400, { error: 'state required' }, s.cookie)
      const list = v => v == null || Array.isArray(v)
      if (Array.isArray(body.state) || !list(body.state.workouts) || !list(body.state.routines)) return json(400, { error: 'invalid state' }, s.cookie)
      for (const k of ['workouts', 'routines']) if (Array.isArray(body.state[k])) body.state[k] = records(body.state[k])
      const cur = await readState(s.user.id)
      const curRev = cur?._rev || 0
      if ((body.baseRev != null && body.baseRev !== curRev) ||
          (body.baseRev != null && typeof body.baseWid === 'string' && cur?._wid && body.baseWid !== cur._wid)) {
        return json(409, { error: 'conflict', rev: curRev, state: forClient(cur) }, s.cookie)
      }
      let done
      try { done = commit(cur, body.state, { overRead: body.baseRev != null && body.baseRev === curRev, stamped: body.stamped === true }) }
      catch (e) { if (e instanceof RangeError) return json(400, { error: 'invalid state' }, s.cookie); throw e }
      if (!(await writeState(s.user.id, curRev, body.state, !!cur))) {
        // Another device wrote between the read and the write: the same 409, with what it wrote.
        const now = await readState(s.user.id)
        return json(409, { error: 'conflict', rev: now?._rev || 0, state: forClient(now) }, s.cookie)
      }
      return json(200, done, s.cookie)
    }
  }

  // GymTrack: the chat between gymbros (chat-core.mjs); its reminders run on the push tick.
  // GymTrack: profile pictures in the chat (profile-core.mjs, 0008_profiles.sql).
  const profile = makeProfile({ sbJson, friendIds: duo.friendIds, alsoView: (me, them) => social.mayViewFace(me, them) })
  for (const [k, fn] of Object.entries(profile.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })
  const chat = makeChat({
    sbJson, friendIds: duo.friendIds, users: duo.users,
    avatarsOf: profile.avatarsOf, avOf: profile.avOf,
    // The account that receives "Contact support" (its e-mail; set in Netlify).
    supportEmail: env.SUPPORT_EMAIL || '',
    notify: (uid, payload) => push.sendPush(uid, payload),
    langOf: async uid => { try { return langOfState(await readState(uid)) } catch { return '' } }
  })
  // The browser listens to its conversations over Supabase Realtime with its own access token
  // (the select policies of 0006_chat.sql keep it to its own rows). Short-lived; asked again.
  routes['GET /api/realtime/token'] = async (req, s) => {
    if (!s.user || !s.token) return json(401, { error: 'not signed in' }, s.cookie)
    return json(200, { url: base, key: pub, token: s.token, uid: s.user.id }, s.cookie)
  }
  for (const [k, fn] of Object.entries(chat.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })

  // GymTrack: social profiles, followers and posts (social-core.mjs, 0010_social.sql).
  const social = makeSocial({
    sbJson, friendIds: duo.friendIds, users: duo.users, avatarsOf: profile.avatarsOf, avOf: profile.avOf,
    report: chat.postReport,
    isOwner: async uid => !!env.SUPPORT_EMAIL && (await duo.users()).some(u => u.id === uid && String(u.email || '').toLowerCase() === env.SUPPORT_EMAIL.trim().toLowerCase()),
    notify: (uid, payload) => push.sendPush(uid, payload),
    langOf: async uid => { try { return langOfState(await readState(uid)) } catch { return '' } }
  })
  for (const [k, fn] of Object.entries(social.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })

  // Push routes (netlify/push-core.mjs). Their answers carry a refreshed session cookie like the rest.
  const push = makePush({ env, sbJson, readState, send: send || (async () => { throw new Error('push not configured') }), onTick: async () => { await pro.tick().catch(e => console.error('goal', e?.message)); return chat.tick() } })
  for (const [k, fn] of Object.entries(push.routes)) {
    routes[k] = async (req, s) => {
      const res = await fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })
      return res
    }
  }
  // GymTrack: gymbros and sessions together (duo-core.mjs).
  for (const [k, fn] of Object.entries(duo.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })
  const invite = routes['POST /api/gymbros/invite']
  routes['POST /api/gymbros/invite'] = (req, s, set) => (set.invites || !s.user || admin.isOwner(s.user) ? invite(req, s) : json(403, { error: 'invitations are closed for now', code: 'closed' }, s.cookie))
  // GymTrack: subscriptions (pro-core.mjs, 0016_pro.sql).
  const pro = makePro({ env, sbJson, fetchImpl, users: duo.users, isOwner: u => admin.isOwner(u), notify: (uid, payload) => push.sendPush(uid, payload), trusted })
  for (const [k, fn] of Object.entries(pro.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })
  // GymTrack: the owner's admin panel, and the measures behind it (admin-core.mjs).
  const admin = makeAdmin({
    write: chat.writeAsSupport, notify: (uid, payload) => push.sendPush(uid, payload),
    sbJson, users: duo.users, ownerEmail: env.SUPPORT_EMAIL || '', secret, pro,
    checkPassword: async (user, pw) => {
      const r = await signIn(user.email, pw.slice(0, 256))
      if (r.status === 429 || r.status >= 500) return 'busy'
      if (!r.ok || r.body?.user?.id !== user.id) return 'wrong'
      // Signing in was only the proof: the session it opened is ended at once.
      await sb('/auth/v1/logout?scope=local', { method: 'POST', headers: { Authorization: 'Bearer ' + r.body.access_token } }, pub).catch(() => {})
      return 'ok'
    }
  })
  for (const [k, fn] of Object.entries(admin.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })
  // GymTrack: the Coach's relay to Claude (coach-proxy.mjs). Its answers stream, so they go
  // back as they are, not through json().
  const coach = makeCoachProxy({ env, fetchImpl, onUse: admin.coachUse, gate: admin.coachGate })
  Object.assign(routes, coach.routes)
  const noSession = new Set(['GET /api/health', 'POST /api/stripe/webhook', ...push.noSession])
  // Closed for maintenance, only these still answer the members: knowing it, and signing in or out.
  const ALWAYS = new Set([...noSession, 'GET /api/config', 'GET /api/me', 'POST /api/login/password', 'POST /api/login/password-reset', 'POST /api/login/forgot', 'POST /api/login/forgot/code', 'POST /api/login/forgot/password', 'POST /api/logout', 'POST /api/logout/all'])

  // GymTrack BFF: the reads a screen fires at the same moment, answered in one request. The
  // session is checked once for all of them (one Supabase call, not one per read), and each read
  // runs through its own route, so it answers exactly what it would alone. Reads only (GET), a
  // few at a time; the app (frontend/src/lib/api.js) sends them here on its own.
  const BATCH_MAX = 12
  // The seconds this account must wait before using a route again, 0 when it may (LIMITS).
  const overLimit = (key, s) => (LIMITS[key] && s.user ? limit(LIMITS[key].map(rule => [`user:${s.user.id}|${key}`, rule])) : 0)
  async function batch(req, s, set) {
    let body
    try { body = await readBody(req) } catch { body = null }
    const list = Array.isArray(body?.r) ? body.r : null
    if (!list || !list.length || list.length > BATCH_MAX || !list.every(p => typeof p === 'string' && p.startsWith('/api/'))) {
      return json(400, { error: 'invalid batch' }, s.cookie)
    }
    const origin = new URL(req.url).origin
    const out = await Promise.all(list.map(async p => {
      const u = new URL(p, origin)
      const k = 'GET ' + u.pathname.replace(/\/+$/, '')
      const route = routes[k]
      if (!route || k === 'GET /api/batch') return { s: 404, b: { error: 'not available in GymTrack', code: 'not-available' } }
      try {
        const sec = await overLimit(k, s)
        if (sec) return { s: 429, b: { error: 'too many attempts, try again later', code: 'locked', retryAfter: sec } }
        const res = await route(new Request(u, { method: 'GET', headers: req.headers }), s, set)
        let b = null
        try { b = await res.json() } catch {}
        return { s: res.status, b }
      } catch (e) {
        if (e?.status) return { s: e.status, b: { error: e.message } }
        console.error(k, e)
        return { s: 500, b: { error: 'server error' } }
      }
    }))
    return json(200, { r: out }, s.cookie)
  }

  return async function handle(req) { return harden(await answer(req)) }

  async function answer(req) {
    const url = new URL(req.url)
    const key = req.method + ' ' + url.pathname.replace(/\/+$/, '')
    const no = refuseCrossSite(req, trusted)
    if (no) return json(no.status, { error: no.error, code: no.code })
    const route = key === 'POST /api/batch' ? batch : Object.hasOwn(routes, key) ? routes[key] : null
    if (!route) return json(404, { error: 'not available in GymTrack', code: 'not-available' })
    if (!base || !pub || !secret) return json(503, { error: 'server not configured' })
    let s = { user: null }, res
    try {
      let set = null
      if (!noSession.has(key)) [s, set] = await Promise.all([session(req), admin.settings()])
      const closed = set?.maintenance && !ALWAYS.has(key) && !admin.isOwner(s.user)
      const sec = closed ? 0 : await overLimit(key, s)
      if (closed) res = key.startsWith('POST /api/coach/') ? coach.refuse(503, 'GymTrack is closed for maintenance') : json(503, { error: 'closed for maintenance', code: 'maintenance' }, s.cookie)
      else if (sec) res = key.startsWith('POST /api/coach/') ? coach.refuse(429, 'too many questions for now, try again later') : wait(sec, s.cookie)
      else res = await route(req, s, set)
    } catch (e) {
      if (e?.status) res = json(e.status, { error: e.message })
      else {
        console.error(key, e)
        res = json(500, { error: 'server error' })
      }
    }
    // A renewed session goes back with whatever the answer is, a refusal, a picture or the Coach's
    // stream included: the old one no longer works.
    if (s.cookie && !res.headers.has('Set-Cookie')) res.headers.set('Set-Cookie', s.cookie)
    return res
  }
}
