// Gymbros and sessions together (GymTrack). Two friends link their accounts; while one of them
// trains, the other sees their sets live on the same exercises. Stored in Supabase
// (supabase/migrations/0004_gymbros.sql), only ever touched by this function with the service key.
//
//   gymbro_invites  one-use codes a member hands a friend: signing up with one makes the account
//                   and links the two as gymbros.
//   gymbros         one row per pair, the smaller uid first; pending until the other accepts.
//   live_sessions   the session in progress of each member, as a small summary, replaced on every
//                   set and removed when the session ends. It also carries a session together
//                   being set up: `invite` (to one gymbro, before either has started) and `join`
//                   (the gymbro who said yes, so the one who asked starts too).
// Names are what the app shows (the sign-up name); an e-mail address is never sent to a friend.

const enc = encodeURIComponent
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const INVITE_LEN = 8
const MAX_OPEN_INVITES = 30
const MAX_GYMBROS = 20
const LIVE_MAX_BYTES = 24 * 1024
// A session not updated for this long is over, whatever its row says (a phone that died mid-set).
export const LIVE_STALE_MS = 3 * 60 * 60 * 1000

export const pairOf = (x, y) => (x < y ? [x, y] : [y, x])
export const nameOf = u => String(u?.user_metadata?.name || '').trim() || 'GymTrack'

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
export function makeDuo({ sbJson, now = () => Date.now(), notify = async () => 0, langOf = async () => '', onInvite = async () => '', isBlocked = async () => false, isMutual = async () => false }) {
  async function users() {
    const r = await sbJson('/auth/v1/admin/users?per_page=1000')
    return r.ok ? (r.body?.users || []) : []
  }
  // A friend by e-mail (exact) or by sign-up name (any case). Only the first match counts.
  async function findUser(who) {
    const q = String(who || '').trim().toLowerCase()
    if (!q) return null
    const all = await users()
    return all.find(u => (q.includes('@') ? String(u.email || '').toLowerCase() === q : nameOf(u).toLowerCase() === q)) || null
  }

  async function linksOf(uid) {
    const r = await sbJson(`/rest/v1/gymbros?or=(a.eq.${enc(uid)},b.eq.${enc(uid)})&select=a,b,status,requested_by,created_at`)
    return r.ok && Array.isArray(r.body) ? r.body : []
  }
  const otherOf = (row, uid) => (row.a === uid ? row.b : row.a)

  async function list(uid) {
    const rows = await linksOf(uid)
    if (!rows.length) return []
    const all = await users()
    const byId = new Map(all.map(u => [u.id, u]))
    return rows.map(row => {
      const id = otherOf(row, uid)
      const status = row.status === 'ok' ? 'ok' : row.requested_by === uid ? 'outgoing' : 'incoming'
      return { id, name: nameOf(byId.get(id)), status }
    }).filter(f => byId.has(f.id)).sort((x, y) => x.name.localeCompare(y.name))
  }

  // Link two accounts. `ok` links them at once (an invite both sides agreed to); otherwise a
  // request the other accepts, or an acceptance when they had already asked.
  async function link(uid, other, { ok = false } = {}) {
    const [a, b] = pairOf(uid, other)
    const cur = await sbJson(`/rest/v1/gymbros?a=eq.${enc(a)}&b=eq.${enc(b)}&select=status,requested_by`)
    const row = cur.ok && Array.isArray(cur.body) ? cur.body[0] : null
    if (row?.status === 'ok') return 'ok'
    if (row && (ok || row.requested_by !== uid)) {
      await sbJson(`/rest/v1/gymbros?a=eq.${enc(a)}&b=eq.${enc(b)}`, { method: 'PATCH', body: JSON.stringify({ status: 'ok' }) })
      return 'ok'
    }
    if (row) return 'outgoing'
    const status = ok ? 'ok' : 'pending'
    const r = await sbJson('/rest/v1/gymbros', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ a, b, status, requested_by: uid }) })
    if (!r.ok) throw new Error('gymbro link failed: ' + r.status)
    return ok ? 'ok' : 'outgoing'
  }

  async function unlink(x, y) {
    const [a, b] = pairOf(x, y)
    await sbJson(`/rest/v1/gymbros?a=eq.${enc(a)}&b=eq.${enc(b)}`, { method: 'DELETE' })
  }

  async function friendIds(uid) {
    return (await linksOf(uid)).filter(r => r.status === 'ok').map(r => otherOf(r, uid))
  }

  // A one-use invite still waiting, or null. Used only by sign-up.
  async function openInvite(code) {
    const c = cleanInviteCode(code)
    if (c.length !== INVITE_LEN) return null
    const r = await sbJson(`/rest/v1/gymbro_invites?code=eq.${enc(c)}&used_by=is.null&select=code,from_uid`)
    return r.ok && Array.isArray(r.body) && r.body[0] ? r.body[0] : null
  }
  // After the account exists: the invite is spent and the two are gymbros.
  async function useInvite(invite, newUid) {
    const r = await sbJson(`/rest/v1/gymbro_invites?code=eq.${enc(invite.code)}&used_by=is.null`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ used_by: newUid, used_at: new Date(now()).toISOString() })
    })
    if (!r.ok || !Array.isArray(r.body) || !r.body.length) return false
    if (invite.from_uid && invite.from_uid !== newUid) await link(invite.from_uid, newUid, { ok: true })
    return true
  }

  const routes = {
    'GET /api/gymbros': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      return json(200, { gymbros: await list(s.user.id) })
    },

    'POST /api/gymbros/add': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const who = typeof body.who === 'string' ? body.who.trim().slice(0, 120) : ''
      // From a social profile, by id: only between two people who follow each other, since a gymbro
      // sees the sign-up name.
      const id = typeof body.id === 'string' ? body.id : ''
      if (!who && !id) return json(400, { error: 'name or e-mail required', code: 'missing' })
      const other = id ? ((await isMutual(s.user.id, id)) && (await users()).find(u => u.id === id)) || null : await findUser(who)
      // Someone who blocked me, or whom I blocked, is nobody (social-core.mjs).
      if (!other || (other.id !== s.user.id && await isBlocked(s.user.id, other.id))) return json(404, { error: 'nobody by that name or e-mail', code: 'not-found' })
      if (other.id === s.user.id) return json(400, { error: 'that is you', code: 'self' })
      if ((await linksOf(s.user.id)).length >= MAX_GYMBROS) return json(400, { error: 'too many gymbros', code: 'full' })
      const status = await link(s.user.id, other.id)
      return json(200, { gymbro: { id: other.id, name: nameOf(other), status } })
    },

    'POST /api/gymbros/accept': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const id = typeof body.id === 'string' ? body.id : ''
      const row = (await linksOf(s.user.id)).find(r => otherOf(r, s.user.id) === id)
      if (!row || row.requested_by === s.user.id) return json(404, { error: 'no request from them', code: 'not-found' })
      await link(s.user.id, id)
      return json(200, { ok: true })
    },

    'POST /api/gymbros/remove': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const id = typeof body.id === 'string' ? body.id : ''
      if (!id) return json(400, { error: 'id required' })
      await unlink(s.user.id, id)
      return json(200, { ok: true })
    },

    // A one-use invite for a friend with no account, named after them ("Mehdi") so the list of
    // invites says who each one was for. Any number may be open, up to MAX_OPEN_INVITES.
    'POST /api/gymbros/invite': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const name = str((await readBody(req))?.name, 40).trim()
      const open = await sbJson(`/rest/v1/gymbro_invites?from_uid=eq.${enc(s.user.id)}&used_by=is.null&select=code`)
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
      const byId = rows.some(x => x.used_by) ? new Map((await users()).map(u => [u.id, u])) : new Map()
      const invites = rows
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map(x => ({
          code: x.code, name: x.name || '', at: Date.parse(x.created_at) || 0,
          ...(x.used_by ? { used: true, by: nameOf(byId.get(x.used_by)), usedAt: Date.parse(x.used_at) || 0 } : { used: false }),
        }))
      return json(200, { invites })
    },

    // Takes back an invite nobody used yet.
    'POST /api/gymbros/invite/cancel': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const code = cleanInviteCode((await readBody(req))?.code)
      if (!code) return json(400, { error: 'code required' })
      await sbJson(`/rest/v1/gymbro_invites?code=eq.${enc(code)}&from_uid=eq.${enc(s.user.id)}&used_by=is.null`, { method: 'DELETE' })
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
      const ids = await friendIds(s.user.id)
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

  return { routes, openInvite, useInvite, friendIds, users, unlink }
}
