// GymTrack: profile pictures gymbros see in the chat (supabase/migrations/0008_profiles.sql).
// The app sends its own picture when it changes (frontend/src/lib/avatar-sync.js); the chat lists
// carry each person's `av` (a preset's id, or the photo's version) and the photo itself comes from
// GET /api/avatar, for the account, its gymbros, the people it shares a conversation with, and
// anyone signed in once the person made a social profile (social-core.mjs mayViewFace).

// Same ids as AVATAR_PRESETS in frontend/src/lib/avatar.js.
export const AVATAR_PRESETS = ['lifter', 'arm', 'kettlebell', 'runner', 'flame', 'bolt', 'rocket', 'crown', 'heart', 'moon', 'smile', 'trophy']
export const PHOTO_MAX_BYTES = 48 * 1024
const PHOTO_RE = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/

/** A photo the app may store: { mime, b64 } or null. */
export function cleanPhoto(s) {
  if (typeof s !== 'string' || s.length > PHOTO_MAX_BYTES * 1.4 + 64) return null
  const m = PHOTO_RE.exec(s)
  if (!m) return null
  const bytes = Math.floor(m[2].length * 3 / 4) - (m[2].endsWith('==') ? 2 : m[2].endsWith('=') ? 1 : 0)
  return bytes > 0 && bytes <= PHOTO_MAX_BYTES ? { mime: m[1], b64: m[2] } : null
}

const enc = encodeURIComponent
const rows = r => (r?.ok && Array.isArray(r.body) ? r.body : [])
const isId = v => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

/**
 * @param {object} o
 * @param {Function} o.sbJson     Supabase call with the service key
 * @param {Function} o.friendIds  uid => the uids of their accepted gymbros
 * @param {Function} [o.now]
 */
export function makeProfile({ sbJson, friendIds, alsoView = async () => false, now = () => Date.now() }) {
  /** uid => { preset } | { v }, for the uids that have a picture. */
  async function avatarsOf(uids) {
    const ids = [...new Set(uids)].filter(isId)
    const out = new Map()
    if (!ids.length) return out
    for (const r of rows(await sbJson(`/rest/v1/profiles?uid=in.(${ids.map(enc).join(',')})&select=uid,preset,v`))) {
      if (r.preset) out.set(r.uid, { preset: r.preset })
      else if (r.v) out.set(r.uid, { v: r.v })
    }
    return out
  }
  // What a member object carries: av = the preset's id, or the photo's version (a number).
  const avOf = a => (a?.preset ? a.preset : a?.v ? a.v : undefined)

  async function mayView(me, them) {
    if (me === them) return true
    if ((await friendIds(me)).includes(them)) return true
    const mine = new Set(rows(await sbJson(`/rest/v1/chat_members?uid=eq.${enc(me)}&select=conv_id`)).map(m => m.conv_id))
    return rows(await sbJson(`/rest/v1/chat_members?uid=eq.${enc(them)}&select=conv_id`)).some(m => mine.has(m.conv_id)) || alsoView(me, them)
  }

  const routes = {
    // Mine: { photo: data URL } | { preset: id } | {} (none).
    'PUT /api/profile/avatar': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      let row
      if (body?.photo != null) {
        const p = cleanPhoto(body.photo)
        if (!p) return json(400, { error: 'invalid photo', code: 'invalid' })
        row = { preset: null, photo: body.photo, v: now() }
      } else if (body?.preset != null) {
        if (!AVATAR_PRESETS.includes(body.preset)) return json(400, { error: 'invalid preset', code: 'invalid' })
        row = { preset: body.preset, photo: null, v: now() }
      } else row = { preset: null, photo: null, v: 0 }
      const r = await sbJson('/rest/v1/profiles', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ uid: s.user.id, ...row, updated_at: new Date(now()).toISOString() })
      })
      if (!r.ok) throw new Error('profile write failed: ' + r.status)
      return json(200, { ok: true, av: avOf(row.preset ? { preset: row.preset } : row.v ? { v: row.v } : null) ?? null })
    },

    // Someone's photo, for an <img>: the account, its gymbros and its conversations only.
    'GET /api/avatar': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const u = new URL(req.url).searchParams.get('u') || ''
      if (!isId(u) || !(await mayView(s.user.id, u))) return json(404, { error: 'not found' })
      const row = rows(await sbJson(`/rest/v1/profiles?uid=eq.${enc(u)}&select=photo`))[0]
      const p = cleanPhoto(row?.photo)
      if (!p) return json(404, { error: 'not found' })
      // The address carries the version (?v=), so the browser may keep it as long as it likes.
      return new Response(Buffer.from(p.b64, 'base64'), { status: 200, headers: { 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=31536000, immutable' } })
    }
  }

  return { routes, avatarsOf, avOf }
}
