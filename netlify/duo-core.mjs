// Gymbros and sessions together (GymTrack). Two people who follow each other are gymbros: they can
// write to each other, and while one trains the other sees their sets live on the same exercises.
// Stored in Supabase (supabase/migrations/0004_gymbros.sql, 0013_mutual_gymbros.sql), only ever
// touched by this function with the service key.
//
//   follows         who follows whom (social-core.mjs); gymbro_ids(uid) answers someone's gymbros.
//   gymbro_invites  one-use codes a member hands a friend: signing up with one makes the account,
//                   and the two follow each other from the start.
//   live_sessions   the session in progress of each member, as a small summary, replaced on every
//                   set and removed when the session ends. It also carries a session together
//                   being set up: `invite` (to one gymbro, before either has started) and `join`
//                   (the gymbro who said yes, so the one who asked starts too).
// Names are the handle someone chose, else the sign-up name; an e-mail address is never sent.

import { showHandle } from '../frontend/src/lib/handle.js'

const enc = encodeURIComponent
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const INVITE_LEN = 8
const MAX_OPEN_INVITES = 30
// How many people a query names at most: the ids travel in its address.
const MAX_LIVE = 200
const LIVE_MAX_BYTES = 24 * 1024
// A session not updated for this long is over, whatever its row says (a phone that died mid-set).
export const LIVE_STALE_MS = 3 * 60 * 60 * 1000

/** A name as it may be kept and shown: no control or direction-changing characters, 40 at most. */
export const plainName = v => (typeof v === 'string' ? v.replace(/[\p{Cc}\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu, '').trim().slice(0, 40).trim() : '')
// The handle they chose (`users()` below adds it), else the sign-up name. Someone who signed up with
// an e-mail address as their name: the others see what is before the @.
export const nameOf = u => u?.handle || plainName(u?.user_metadata?.name).replace(/@\S*$/, '') || 'GymTrack'
/** Accounts, the oldest first: two may have one name, and the first to have it is meant. */
export const oldestFirst = list => [...list].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))

export function newInviteCode(rand = n => crypto.getRandomValues(new Uint8Array(n))) {
  return [...rand(INVITE_LEN)].map(b => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('')
}
export const cleanInviteCode = v => (typeof v === 'string' ? v.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '')

const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 100) / 100 : null)
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')

// What a member's live session may hold: the session's name and when it started, then each
// exercise's id and its done work sets (weight, reps, seconds). Anything else is dropped.
export function cleanLive(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const ex = (Array.isArray(data.ex) ? data.ex : []).slice(0, 40).map(e => {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id) return null
    const sets = (Array.isArray(e.sets) ? e.sets : []).slice(0, 30).map(s => {
      if (!s || typeof s !== 'object') return null
      const row = { w: num(s.w, 2000), r: num(s.r, 1000), sec: num(s.sec, 36000) }
      return row.w == null && row.r == null && row.sec == null ? null : row
    }).filter(Boolean)
    return { id: str(e.id, 60), sets }
  }).filter(Boolean)
  const out = { name: str(data.name, 80), start: num(data.start, 1e14), unit: data.unit === 'lb' ? 'lb' : 'kg', cur: str(data.cur, 60), ex }
  const join = str(data.join, 60)
  if (join) out.join = join
  // An invitation sent while my session already runs rides along with it until it is answered.
  const inv = data.invite
  if (inv && typeof inv === 'object' && typeof inv.to === 'string' && inv.to) {
    const plan = cleanPlan(inv.plan)
    if (plan.length) out.invite = { to: str(inv.to, 60), title: str(inv.title, 80), plan, at: num(inv.at, 1e14) || 0, ...(isId(inv.pid) ? { pid: inv.pid } : {}) }
  }
  return JSON.stringify(out).length > LIVE_MAX_BYTES ? null : out
}

// The workout a session together starts with: each exercise's id and its planned sets, reps and
// rest, the way a routine lists them. The one invited starts it from their own numbers.
const isId = v => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

export function cleanPlan(plan) {
  return (Array.isArray(plan) ? plan : []).slice(0, 30).map(c => {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !c.id) return null
    const out = { id: str(c.id, 60) }
    for (const [k, max] of [['sets', 20], ['reps', 1000], ['repsMin', 1000], ['rest', 3600], ['sec', 36000]]) {
      const v = num(c[k], max)
      if (v != null) out[k] = v
    }
    // Per side or not, and reps or a hold: without them a one-arm exercise lost its left and right.
    if (typeof c.side === 'boolean') out.side = c.side
    if (['reps', 'time', 'distance', 'cardio'].includes(c.mode)) out.mode = c.mode
    return out
  }).filter(Boolean)
}

// The notification for an invitation, in the invited one's language (French or English).
export function invitePush(lang, from, title) {
  const fr = String(lang || '').startsWith('fr')
  return {
    title: fr ? `${from} t'invite à t'entraîner` : `${from} wants to train with you`,
    body: fr ? `${title || 'Séance'} · ouvre GymTrack pour le rejoindre` : `${title || 'Workout'} · open GymTrack to join`,
    tag: 'gymtrack-duo'
  }
}

/**
 * @param {object} o
 * @param {Function} o.sbJson  Supabase call with the service key: (path, init) => {ok,status,body}
 * @param {Function} [o.now]
 */
export function makeDuo({ sbJson, now = () => Date.now(), notify = async () => 0, langOf = async () => '', onInvite = async () => '', avatarsOf = async () => new Map(), avOf = () => undefined }) {
  const rowsOf = r => (r.ok && Array.isArray(r.body) ? r.body : [])
  // Every account, with the handle of those who made a profile.
  async function users() {
    const [r, p] = await Promise.all([sbJson('/auth/v1/admin/users?per_page=1000'), sbJson('/rest/v1/social_profiles?select=uid,handle')])
    const handles = new Map(rowsOf(p).map(x => [x.uid, showHandle(x.handle)]))
    return (r.ok ? r.body?.users || [] : []).map(u => (handles.has(u.id) ? { ...u, handle: handles.get(u.id) } : u))
  }

  /** The people this one follows and who follow them back, nobody blocked (0013_mutual_gymbros.sql). */
  async function friendIds(uid) {
    return rowsOf(await sbJson('/rest/v1/rpc/gymbro_ids', { method: 'POST', body: JSON.stringify({ u: uid }) }))
  }

  async function list(uid) {
    const ids = new Set(await friendIds(uid))
    if (!ids.size) return []
    const [all, avs] = await Promise.all([users(), avatarsOf([...ids].slice(0, MAX_LIVE)).catch(() => new Map())])
    return all.filter(u => ids.has(u.id)).map(u => {
      const av = avOf(avs.get(u.id))
      return { id: u.id, name: nameOf(u), ...(u.handle ? { handle: u.handle } : {}), ...(av !== undefined ? { av } : {}) }
    }).sort((x, y) => x.name.localeCompare(y.name))
  }

  // An invitation both agreed to: each follows the other at once, whatever their profiles are.
  async function befriend(a, b) {
    const at = new Date(now()).toISOString()
    for (const [follower, followee] of [[a, b], [b, a]]) {
      const r = await sbJson('/rest/v1/follows', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ follower, followee, status: 'ok', created_at: at }) })
      if (!r.ok) throw new Error('gymbro link failed: ' + r.status)
    }
  }

  // A one-use invite still waiting, or null. Used only by sign-up.
  async function openInvite(code) {
    const c = cleanInviteCode(code)
    if (c.length !== INVITE_LEN) return null
    const q = `/rest/v1/gymbro_invites?code=eq.${enc(c)}&used_by=is.null&used_at=is.null&select=code,from_uid`
    // `gift`: access the owner put in it (pro-core.mjs). A database without the column yet has none.
    let r = await sbJson(q + ',gift')
    if (!r.ok) r = await sbJson(q)
    return r.ok && Array.isArray(r.body) && r.body[0] ? r.body[0] : null
  }
  // Spent before the account is made (`used_at`), given back if it could not be. `used_by` alone
  // would not do: it empties when that account is deleted, and the code would open again.
  async function claimInvite(invite) {
    const r = await sbJson(`/rest/v1/gymbro_invites?code=eq.${enc(invite.code)}&used_at=is.null`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ used_at: new Date(now()).toISOString() })
    })
    return r.ok && Array.isArray(r.body) && r.body.length === 1
  }
  async function releaseInvite(invite) {
    await sbJson(`/rest/v1/gymbro_invites?code=eq.${enc(invite.code)}&used_by=is.null`, { method: 'PATCH', body: JSON.stringify({ used_at: null }) })
  }
  // After the account exists: the two are gymbros.
  async function useInvite(invite, newUid) {
    const r = await sbJson(`/rest/v1/gymbro_invites?code=eq.${enc(invite.code)}&used_by=is.null`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ used_by: newUid, used_at: new Date(now()).toISOString() })
    })
    if (!r.ok || !Array.isArray(r.body) || !r.body.length) return false
    if (invite.from_uid && invite.from_uid !== newUid) await befriend(invite.from_uid, newUid)
    return true
  }

  const routes = {
    'GET /api/gymbros': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      return json(200, { gymbros: await list(s.user.id) })
    },

    // A one-use invite for a friend with no account, named after them ("Mehdi") so the list of
    // invites says who each one was for. Any number may be open, up to MAX_OPEN_INVITES.
    'POST /api/gymbros/invite': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const name = str((await readBody(req))?.name, 40).trim()
      const open = await sbJson(`/rest/v1/gymbro_invites?from_uid=eq.${enc(s.user.id)}&used_by=is.null&used_at=is.null&select=code`)
      if ((open.ok && Array.isArray(open.body) ? open.body : []).length >= MAX_OPEN_INVITES) return json(429, { error: 'too many open invites', code: 'too-many' })
      for (let i = 0; i < 3; i++) {
        const code = newInviteCode()
        const row = { code, from_uid: s.user.id, created_at: new Date(now()).toISOString() }
        let r = await sbJson('/rest/v1/gymbro_invites', { method: 'POST', body: JSON.stringify(name ? { ...row, name } : row) })
        // A database without the name column yet (supabase/migrations/0005): the invite still works.
        if (!r.ok && name && r.status === 400) r = await sbJson('/rest/v1/gymbro_invites', { method: 'POST', body: JSON.stringify(row) })
        if (r.ok) return json(200, { code, name })
        if (r.status !== 409) break
      }
      return json(502, { error: 'could not make an invite' })
    },

    // My invites, newest first: who each was for, and whether it was used and by whom.
    'GET /api/gymbros/invites': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const q = `/rest/v1/gymbro_invites?from_uid=eq.${enc(s.user.id)}&order=created_at.desc&limit=100`
      let r = await sbJson(q + '&select=code,name,created_at,used_by,used_at')
      if (!r.ok) r = await sbJson(q + '&select=code,created_at,used_by,used_at')
      const rows = r.ok && Array.isArray(r.body) ? r.body : []
      const some = rows.some(x => x.used_by)
      const [all, friends] = some ? await Promise.all([users(), friendIds(s.user.id)]) : [[], []]
      const byId = new Map(all.map(u => [u.id, u]))
      // Who signed up with it: their name, and their id while they are my gymbro.
      const who = uid => (byId.has(uid) ? { by: nameOf(byId.get(uid)), ...(friends.includes(uid) ? { uid } : {}) } : {})
      const invites = rows
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map(x => ({
          code: x.code, name: x.name || '', at: Date.parse(x.created_at) || 0,
          ...(x.used_by || x.used_at ? { used: true, ...who(x.used_by) } : {}),
        }))
      return json(200, { invites })
    },

    // Takes back an invite nobody used yet.
    'POST /api/gymbros/invite/cancel': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const code = cleanInviteCode((await readBody(req))?.code)
      if (!code) return json(400, { error: 'code required' })
      await sbJson(`/rest/v1/gymbro_invites?code=eq.${enc(code)}&from_uid=eq.${enc(s.user.id)}&used_by=is.null&used_at=is.null`, { method: 'DELETE' })
      return json(200, { ok: true })
    },

    'PUT /api/live': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const data = cleanLive((await readBody(req)).data)
      if (!data) return json(400, { error: 'invalid session' })
      const r = await sbJson('/rest/v1/live_sessions', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ uid: s.user.id, data, updated_at: new Date(now()).toISOString() })
      })
      if (!r.ok) throw new Error('live write failed: ' + r.status)
      return json(200, { ok: true })
    },

    'DELETE /api/live': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      await sbJson(`/rest/v1/live_sessions?uid=eq.${enc(s.user.id)}`, { method: 'DELETE' })
      return json(200, { ok: true })
    },

    // A session together: asks one gymbro to start a workout now. Kept on my live row (nothing
    // running yet) so their app sees it, and sent to their phone as a notification.
    'POST /api/live/invite': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const to = typeof body.to === 'string' ? body.to : ''
      if (!to || !(await friendIds(s.user.id)).includes(to)) return json(404, { error: 'not a gymbro', code: 'not-found' })
      const plan = cleanPlan(body.plan)
      if (!plan.length) return json(400, { error: 'no exercises', code: 'missing' })
      const title = str(body.title, 80)
      // Mine already running (body.session, its live summary): the invitation joins it.
      const at = now()
      const base = cleanLive(body.session) || { name: title, start: null, unit: body.unit === 'lb' ? 'lb' : 'kg', cur: '', ex: [] }
      delete base.invite
      // `pid`: the planned session (a chat proposal) this one is, so both results land on it.
      const data = { ...base, invite: { to, title, plan, at, ...(isId(body.pid) ? { pid: body.pid } : {}) } }
      const r = await sbJson('/rest/v1/live_sessions', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ uid: s.user.id, data, updated_at: new Date(now()).toISOString() })
      })
      if (!r.ok) throw new Error('invite write failed: ' + r.status)
      const me = nameOf((await users()).find(u => u.id === s.user.id))
      const lang = await langOf(to)
      // Also a message in our private conversation, so it can be found there, and the
      // notification opens that conversation (Home, where the card is, when there is none).
      let conv = ''
      try { conv = await onInvite(s.user.id, to, title, at, lang) || '' } catch (e) { console.error('duo chat failed', e?.message) }
      try { await notify(to, { ...invitePush(lang, me, title), url: conv ? `#/chat/${conv}` : '#/home' }) } catch (e) { console.error('duo push failed', e?.message) }
      // Only what the app uses: when it was sent and the conversation it landed in.
      return json(200, { ok: true, at, conv })
    },

    // The sessions in progress of my gymbros, nobody else's.
    'GET /api/live/gymbros': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const ids = (await friendIds(s.user.id)).slice(0, MAX_LIVE)
      if (!ids.length) return json(200, { live: [] })
      const since = new Date(now() - LIVE_STALE_MS).toISOString()
      const r = await sbJson(`/rest/v1/live_sessions?uid=in.(${ids.map(enc).join(',')})&updated_at=gte.${enc(since)}&select=uid,data,updated_at`)
      const rows = r.ok && Array.isArray(r.body) ? r.body : []
      if (!rows.length) return json(200, { live: [] })
      const byId = new Map((await users()).map(u => [u.id, u]))
      // An invitation shows only to the one it is for; `join` only says whether it is me.
      const me = s.user.id
      return json(200, { live: rows.map(row => {
        const { invite, join, ...data } = row.data || {}
        const out = { id: row.uid, name: nameOf(byId.get(row.uid)), at: Date.parse(row.updated_at) || 0, data }
        if (invite && invite.to === me) out.invite = { title: invite.title || '', plan: cleanPlan(invite.plan), at: invite.at || 0, ...(isId(invite.pid) ? { pid: invite.pid } : {}) }
        if (join === me) out.joined = true
        return out
      }) })
    }
  }

  return { routes, openInvite, claimInvite, releaseInvite, useInvite, friendIds, users }
}
