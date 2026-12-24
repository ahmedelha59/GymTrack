// GymTrack's stand-in for openGym's api/server.js, as one Netlify Function backed by Supabase.
// The app keeps talking to /api/* exactly as it did; this answers the routes a hosted, single-user
// setup needs (sign-in, the profile document, its revision) and stores the profile in the
// Supabase table `user_state` (supabase/migrations/0001_user_state.sql).
//
// Sign-in is Supabase Auth's email + password. The tokens never reach the page: they ride in an
// HttpOnly cookie, like openGym's own session cookie, so the frontend needs no Supabase code.
// The sync rules are openGym's own (api/sync-stamps.js), imported, not copied.
import { stampPut } from '../api/sync-stamps.js'
import { makePush, langOfState } from './push-core.mjs'
import { makeCoachProxy } from './coach-proxy.mjs'
import { makeDuo, cleanInviteCode } from './duo-core.mjs'
import { makeChat } from './chat-core.mjs'
import { makeProfile } from './profile-core.mjs'
import { makeSocial } from './social-core.mjs'

const COOKIE = 'gt_session'
const WID_KEEP = 50
const MAX_BODY = 8 * 1024 * 1024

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
 * @param {{ send?: Function }} [opts]  send: web-push's sendNotification (netlify/functions/api.mjs)
 * @returns {(req: Request) => Promise<Response>}
 */
export function makeHandler(env, fetchImpl = globalThis.fetch, { send } = {}) {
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

  /* ---------- session cookie ---------- */
  const secure = req => new URL(req.url).protocol === 'https:'
  const readCookie = req => {
    const raw = (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))
    if (!raw) return null
    try { const v = JSON.parse(atob(decodeURIComponent(raw.slice(COOKIE.length + 1)))); return v && v.a && v.r ? v : null }
    catch { return null }
  }
  const setCookie = (req, tok) => {
    const attrs = `Path=/api; HttpOnly; SameSite=Lax${secure(req) ? '; Secure' : ''}`
    if (!tok) return `${COOKIE}=; ${attrs}; Max-Age=0`
    const v = encodeURIComponent(btoa(JSON.stringify({ a: tok.access_token, r: tok.refresh_token })))
    return `${COOKIE}=${v}; ${attrs}; Max-Age=${60 * 60 * 24 * 365}`
  }

  const json = (status, body, cookie) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) }
  })

  // What the app is told about the signed-in account: its id and name, never the e-mail.
  const publicUser = u => ({ id: u.id, name: String(u.user_metadata?.name || '').trim() || 'me', admin: false })

  // Who is asking: the Supabase user behind the cookie, refreshing the access token when it has
  // run out. `cookie` is set when the tokens changed (refreshed) or must go (refused).
  async function session(req) {
    const tok = readCookie(req)
    if (!tok) return { user: null }
    const me = await sbJson('/auth/v1/user', { headers: { Authorization: 'Bearer ' + tok.a } }, pub)
    if (me.ok && me.body?.id) return { user: me.body, token: tok.a }
    const fresh = await sbJson('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: tok.r }) }, pub)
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
    const text = await req.text()
    if (text.length > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 })
    try { return text ? JSON.parse(text) : {} } catch { throw Object.assign(new Error('invalid JSON'), { status: 400 }) }
  }

  async function signIn(email, password) {
    return sbJson('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }, pub)
  }

  // A name typed in the sign-in field (openGym signs in by name) is looked up among the accounts.
  async function emailForName(name) {
    if (name.includes('@')) return name.toLowerCase()
    const r = await sbJson('/auth/v1/admin/users?per_page=1000')
    const users = r.ok ? (r.body?.users || []) : []
    const u = users.find(x => String(x.user_metadata?.name || '').toLowerCase() === name.toLowerCase())
    return u?.email || null
  }

  const WRONG = { error: 'wrong name or password', code: 'wrong' }
  // Whether one of the two blocked the other. No answer (0010_social.sql not run yet) blocks nobody.
  const blocked = (a, b) => social.isBlocked(a, b).catch(() => false)
  // Sessions together send their invitation as a push (push-core's sender, made further down).
  const duo = makeDuo({
    sbJson,
    notify: (uid, payload) => push.sendPush(uid, payload),
    isBlocked: (a, b) => blocked(a, b),
    isMutual: (a, b) => social.mutual(a, b),
    // `chat` is made further down; this only runs on a request, once both exist.
    onInvite: (from, to, title, at, lang) => chat.postLive(from, to, title, at, lang),
    langOf: async uid => { try { return langOfState(await readState(uid)) } catch { return '' } }
  })

  const routes = {
    'GET /api/health': async () => json(200, { ok: true }),

    'GET /api/config': async (req, s) => json(200, {
      invite_only: true, allow_guest: true, password_login: true, passkeys: false,
      signed_in: !!s.user,
      // As openGym's server answers a session: a `coach` key (null: no server Coach here).
      ...(s.user ? { coach: null } : {}),
      // GymTrack: the Coach runs in the page through coach-proxy.mjs, when a Claude key is set.
      gymtrack_coach: coach.enabled,
      // GymTrack BFF: the app may send its reads together (POST /api/batch).
      batch: true
    }, s.cookie),

    'GET /api/me': async (req, s) => (s.user ? json(200, { user: publicUser(s.user) }, s.cookie) : json(401, { error: 'not signed in' }, s.cookie)),

    'POST /api/login/password': async req => {
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const pw = typeof body.password === 'string' ? body.password : ''
      if (!name || !pw) return json(400, { error: 'name and password required', code: 'missing' })
      const email = await emailForName(name)
      if (!email) return json(401, WRONG)
      const r = await signIn(email, pw)
      if (!r.ok || !r.body?.user) return json(401, WRONG)
      return json(200, { user: publicUser(r.body.user) }, setCookie(req, r.body))
    },

    'POST /api/register/password': async req => {
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : ''
      if (!name) return json(400, { error: 'name required', code: 'missing' })
      const code = cleanInviteCode(body.code)
      // The shared code from the environment, or a one-use invite a gymbro made (duo-core.mjs).
      const invite = signupCode && code === signupCode ? null : await duo.openInvite(code)
      if (!(signupCode && code === signupCode) && !invite) return json(403, { error: 'a valid invite code is required', code: 'invite' })
      const email = (typeof body.email === 'string' && body.email.trim() ? body.email.trim() : name.includes('@') ? name : '').toLowerCase()
      if (!email) return json(400, { error: 'an e-mail address is required to create an account', code: 'email-invalid' })
      const pw = typeof body.password === 'string' ? body.password : ''
      if (pw.length < 8) return json(400, { error: 'the password needs at least 8 characters', code: 'too-short' })
      const made = await sbJson('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email, password: pw, email_confirm: true, user_metadata: { name } }) })
      if (!made.ok) {
        const taken = made.status === 422 || /already/i.test(made.body?.msg || made.body?.message || '')
        return taken ? json(409, { error: 'this e-mail address is already in use', code: 'email-taken' }) : json(502, { error: 'could not create the account' })
      }
      if (invite && made.body?.id) await duo.useInvite(invite, made.body.id).catch(e => console.error('invite', e))
      const r = await signIn(email, pw)
      if (!r.ok || !r.body?.user) return json(502, { error: 'account created, but signing in failed' })
      return json(200, { user: publicUser(r.body.user) }, setCookie(req, r.body))
    },

    'POST /api/logout': async (req, s) => {
      const tok = readCookie(req)
      if (tok) await sb('/auth/v1/logout?scope=local', { method: 'POST', headers: { Authorization: 'Bearer ' + tok.a } }, pub).catch(() => {})
      return json(200, { ok: true }, setCookie(req, null))
    },

    'POST /api/logout/all': async req => {
      const tok = readCookie(req)
      if (tok) await sb('/auth/v1/logout?scope=global', { method: 'POST', headers: { Authorization: 'Bearer ' + tok.a } }, pub).catch(() => {})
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
    avatarsOf: profile.avatarsOf, avOf: profile.avOf, isBlocked: blocked,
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
    sbJson, friendIds: duo.friendIds, avatarsOf: profile.avatarsOf, avOf: profile.avOf,
    unfriend: duo.unlink, report: chat.postReport,
    notify: (uid, payload) => push.sendPush(uid, payload),
    langOf: async uid => { try { return langOfState(await readState(uid)) } catch { return '' } }
  })
  for (const [k, fn] of Object.entries(social.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })

  // Push routes (netlify/push-core.mjs). Their answers carry a refreshed session cookie like the rest.
  const push = makePush({ env, sbJson, readState, send: send || (async () => { throw new Error('push not configured') }), onTick: () => chat.tick() })
  for (const [k, fn] of Object.entries(push.routes)) {
    routes[k] = async (req, s) => {
      const res = await fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })
      return res
    }
  }
  // GymTrack: gymbros and sessions together (duo-core.mjs).
  for (const [k, fn] of Object.entries(duo.routes)) routes[k] = (req, s) => fn(req, s, { json: (st, b) => json(st, b, s.cookie), readBody })
  // GymTrack: the Coach's relay to Claude (coach-proxy.mjs). Its answers stream, so they go
  // back as they are, not through json().
  const coach = makeCoachProxy({ env, fetchImpl })
  Object.assign(routes, coach.routes)
  const noSession = new Set(['GET /api/health', ...push.noSession])

  // GymTrack BFF: the reads a screen fires at the same moment, answered in one request. The
  // session is checked once for all of them (one Supabase call, not one per read), and each read
  // runs through its own route, so it answers exactly what it would alone. Reads only (GET), a
  // few at a time; the app (frontend/src/lib/api.js) sends them here on its own.
  const BATCH_MAX = 12
  async function batch(req, s) {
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
        const res = await route(new Request(u, { method: 'GET', headers: req.headers }), s)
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

  return async function handle(req) {
    const url = new URL(req.url)
    const key = req.method + ' ' + url.pathname.replace(/\/+$/, '')
    if (key === 'POST /api/batch') {
      if (!base || !pub || !secret) return json(503, { error: 'server not configured' })
      try { return await batch(req, await session(req)) } catch (e) { console.error(key, e); return json(500, { error: 'server error' }) }
    }
    const route = routes[key]
    if (!route) return json(404, { error: 'not available in GymTrack', code: 'not-available' })
    if (!base || !pub || !secret) return json(503, { error: 'server not configured' })
    try {
      const s = noSession.has(key) ? { user: null } : await session(req)
      return await route(req, s)
    } catch (e) {
      if (e?.status) return json(e.status, { error: e.message })
      console.error(key, e)
      return json(500, { error: 'server error' })
    }
  }
}
