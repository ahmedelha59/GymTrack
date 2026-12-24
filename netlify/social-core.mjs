// GymTrack: social profiles (supabase/migrations/0010_social.sql, docs/dev/SOCIAL_PROFILES.md).
// Someone makes a profile (a handle of their own, never the sign-in name), private or public;
// others follow them, see what they publish, react and comment. Only this function touches the
// tables, with the service key, so who may see what is decided here and nowhere else:
//
//   - no profile made: that person cannot be found, opened or followed;
//   - a handle, picture, bio and counts show to anyone signed in to GymTrack;
//   - lifts, activity, records and posts show to the person, to everyone when the profile is
//     public, else to accepted followers and gymbros;
//   - a post for gymbros only shows to gymbros, whatever the profile is;
//   - someone who blocked, or was blocked, gets the same answer as for nobody.
//
// Body weight and measurements are never sent here: cleanStats drops anything not listed.

const enc = encodeURIComponent
const PAGE = 20
const MAX_BIO = 150
const MAX_POST = 280
const MAX_COMMENT = 500
const POSTS_PER_DAY = 20
const COMMENTS_PER_DAY = 200
const REPORTS_PER_DAY = 20
const FOLLOWS_PER_DAY = 100
export const POST_REACTIONS = ['💪', '🔥', '👏']
export const HANDLE_RE = /^[a-z0-9][a-z0-9._]{2,19}$/
export const REPORT_REASONS = ['spam', 'abuse', 'fake', 'other']
const LEVELS = ['beginner', 'novice', 'intermediate', 'advanced', 'elite']

const isId = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v, max) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.min(Math.round(x * 100) / 100, max) : 0 }
const rows = r => (r?.ok && Array.isArray(r.body) ? r.body : [])

export const cleanHandle = v => (typeof v === 'string' ? v.trim().toLowerCase().replace(/^@/, '') : '')

// One lift: the exercise (its id, and the name its owner gives it when it is their own), the set.
export function cleanLift(l) {
  if (!l || typeof l !== 'object' || typeof l.id !== 'string' || !l.id) return null
  const out = { id: str(l.id, 60), w: num(l.w, 2000), u: l.u === 'lb' ? 'lb' : 'kg' }
  if (num(l.r, 1000)) out.r = num(l.r, 1000)
  if (num(l.sec, 36000)) out.sec = num(l.sec, 36000)
  if (!out.r && !out.sec) return null
  if (str(l.n, 60)) out.n = str(l.n, 60)
  if (l.bw === true) out.bw = true
  if (isDay(l.d)) out.d = l.d
  return out
}
const lifts = (v, max) => (Array.isArray(v) ? v : []).slice(0, max).map(cleanLift).filter(Boolean)
const nums = (v, len, max) => Array.from({ length: len }, (_, i) => num(Array.isArray(v) ? v[i] : 0, max))

/** What a profile may show, as its owner's app computed it. Anything else is dropped. */
export function cleanStats(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return {}
  const act = s.act && typeof s.act === 'object' ? s.act : {}
  return {
    n: Math.round(num(s.n, 100000)), streak: Math.round(num(s.streak, 5000)),
    ...(LEVELS.includes(s.level) ? { level: s.level } : {}),
    unit: s.unit === 'lb' ? 'lb' : 'kg',
    best: lifts(s.best, 20), recs: lifts(s.recs, 20),
    act: { dur: nums(act.dur, 8, 1e5), vol: nums(act.vol, 8, 1e8), reps: nums(act.reps, 8, 1e6) },
    days: typeof s.days === 'string' && /^[0-3]{0,126}$/.test(s.days) ? s.days : '',
    ...(isDay(s.end) ? { end: s.end } : {}),
  }
}

/** A published workout: its numbers, the records ticked, and every exercise when chosen. */
export function cleanPost(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null
  const prs = (Array.isArray(d.prs) ? d.prs : []).slice(0, 12).map(p => {
    const l = cleanLift(p)
    if (!l) return null
    const up = num(p.up, 2000), upr = num(p.upr, 1000)
    return { ...l, ...(up ? { up } : upr ? { upr } : {}) }
  }).filter(Boolean)
  const ex = (Array.isArray(d.ex) ? d.ex : []).slice(0, 30).map(e => {
    const l = cleanLift(e)
    return l ? { ...l, sets: Math.round(num(e.sets, 100)) } : null
  }).filter(Boolean)
  const out = {
    title: str(d.title, 80), unit: d.unit === 'lb' ? 'lb' : 'kg',
    dur: Math.round(num(d.dur, 1440)), vol: Math.round(num(d.vol, 1e7)), sets: Math.round(num(d.sets, 500)), prs,
  }
  if (!isDay(d.d) || !out.sets) return null
  out.d = d.d
  if (ex.length) out.ex = ex
  return out
}

/** The words of a push, in the reader's language (French or English). */
export function socialPush(lang, kind, who, text = '') {
  const fr = String(lang || '').startsWith('fr')
  const W = {
    request: fr ? ['Demande d\'abonnement', `${who} veut te suivre`] : ['Follow request', `${who} wants to follow you`],
    follow: fr ? ['Nouvel abonné', `${who} te suit maintenant`] : ['New follower', `${who} follows you now`],
    accept: fr ? ['Demande acceptée', `Tu suis maintenant ${who}`] : ['Request accepted', `You now follow ${who}`],
    comment: fr ? [`${who} a commenté ta séance`, text] : [`${who} commented on your workout`, text],
  }[kind]
  return { title: W[0], body: String(W[1]).slice(0, 180), tag: 'gymtrack-social' }
}

/**
 * @param {object} o
 * @param {Function} o.sbJson      Supabase call with the service key
 * @param {Function} o.friendIds   uid => the uids of their accepted gymbros
 * @param {Function} o.avatarsOf   uids => Map(uid => picture)   (profile-core.mjs)
 * @param {Function} o.avOf        picture => what the app gets
 * @param {Function} [o.unfriend]  (a, b) => ends their gymbro link
 * @param {Function} [o.report]    ({ uid, text, info }) => hands a report to support
 */
export function makeSocial({ sbJson, friendIds, avatarsOf, avOf, now = () => Date.now(), notify = async () => 0, langOf = async () => '', unfriend = async () => {}, report = async () => {} }) {
  const get = async path => {
    const r = await sbJson('/rest/v1/' + path)
    if (!r.ok) throw new Error('social read failed: ' + r.status)
    return rows(r)
  }
  const must = async (path, init) => {
    const r = await sbJson('/rest/v1/' + path, init)
    if (!r.ok) throw Object.assign(new Error('social write failed: ' + r.status), { db: r.status })
    return rows(r)
  }
  const iso = t => new Date(t).toISOString()
  const dayAgo = () => enc(iso(now() - 24 * 3600 * 1000))
  const inList = ids => `in.(${ids.map(enc).join(',')})`

  const CARD = 'uid,handle,bio,visibility'
  const profileOf = async uid => (await get(`social_profiles?uid=eq.${enc(uid)}&select=*`))[0] || null

  /** The uids this person blocked, or was blocked by. */
  async function blockedOf(uid) {
    const all = await get(`user_blocks?or=(uid.eq.${enc(uid)},other.eq.${enc(uid)})&select=uid,other`)
    return new Set(all.map(b => (b.uid === uid ? b.other : b.uid)))
  }
  async function isBlocked(a, b) { return (await blockedOf(a)).has(b) }

  // What I am to them: 'me', 'ok' (I follow them), 'pending' (asked), or ''.
  async function relation(me, them) {
    if (me === them) return 'me'
    return (await get(`follows?follower=eq.${enc(me)}&followee=eq.${enc(them)}&select=status`))[0]?.status || ''
  }

  /** Someone's profile as `me` may see it: null when there is none, or a block stands between. */
  async function open(me, uid) {
    if (!isId(uid)) return null
    const p = await profileOf(uid)
    if (!p) return null
    if (me !== uid && await isBlocked(me, uid)) return null
    const rel = await relation(me, uid)
    const gymbro = me !== uid && (await friendIds(me)).includes(uid)
    return { p, rel, gymbro, full: rel === 'me' || rel === 'ok' || gymbro || p.visibility === 'public' }
  }
  const mayRead = (a, post) => a.rel === 'me' || (a.full && (post.audience === 'all' || a.gymbro))

  async function cards(list) {
    const avs = await avatarsOf(list.map(p => p.uid)).catch(() => new Map())
    return list.map(p => {
      const av = avOf(avs.get(p.uid))
      return { id: p.uid, handle: p.handle, bio: p.bio, ...(p.visibility === 'private' ? { priv: true } : {}), ...(av !== undefined ? { av } : {}) }
    })
  }
  async function cardsOf(uids, hidden = new Set()) {
    const ids = [...new Set(uids)].filter(u => isId(u) && !hidden.has(u))
    return ids.length ? cards(await get(`social_profiles?uid=${inList(ids)}&select=${CARD}`)) : []
  }

  // Posts with their reactions, the number of comments, and which reactions are mine.
  async function dress(me, posts, hidden) {
    if (!posts.length) return []
    const ids = inList(posts.map(p => p.id))
    const [re, com] = await Promise.all([
      get(`post_reactions?post_id=${ids}&select=post_id,uid,emoji`),
      get(`post_comments?post_id=${ids}&select=post_id,uid`),
    ])
    return posts.map(p => {
      const mine = re.filter(r => r.post_id === p.id && !hidden.has(r.uid))
      const count = {}
      for (const r of mine) count[r.emoji] = (count[r.emoji] || 0) + 1
      return {
        id: p.id, uid: p.uid, body: p.body, data: p.data, audience: p.audience, at: Date.parse(p.created_at) || 0,
        re: count, my: mine.filter(r => r.uid === me).map(r => r.emoji),
        com: com.filter(c => c.post_id === p.id && !hidden.has(c.uid)).length,
      }
    })
  }
  async function postsOf(me, a, before) {
    const only = a.rel === 'me' || a.gymbro ? '' : '&audience=eq.all'
    const until = before ? `&created_at=lt.${enc(iso(before))}` : ''
    const list = await get(`posts?uid=eq.${enc(a.p.uid)}${only}${until}&select=*&order=created_at.desc&limit=${PAGE}`)
    return dress(me, list, await blockedOf(me))
  }

  // A post this person may read, with its author's access. Null hides it.
  async function openPost(me, id) {
    if (!isId(id)) return null
    const post = (await get(`posts?id=eq.${enc(id)}&select=*`))[0]
    if (!post) return null
    const a = await open(me, post.uid)
    return a && mayRead(a, post) ? { post, a } : null
  }

  async function tell(to, from, kind, text) {
    try {
      const who = (await profileOf(from))?.handle
      if (who) await notify(to, { ...socialPush(await langOf(to), kind, who, text), url: kind === 'request' ? '#/people' : kind === 'comment' ? '#/profile' : `#/u/${from}` })
    } catch (e) { console.error('social push failed', e?.message) }
  }

  const signed = fn => async (req, s, h) => (s.user ? fn(req, s.user.id, h) : h.json(401, { error: 'not signed in' }))
  const gone = json => json(404, { error: 'not found', code: 'not-found' })
  const tooMany = json => json(429, { error: 'too many today', code: 'too-many' })
  const mineView = p => ({ handle: p.handle, bio: p.bio, visibility: p.visibility, lifts: Array.isArray(p.lifts) ? p.lifts : [] })

  const routes = {
    // Mine: the profile (null until made), how many follow, how many ask.
    'GET /api/social/me': signed(async (req, me, { json }) => {
      const p = await profileOf(me)
      if (!p) return json(200, { profile: null })
      const f = await get(`follows?or=(follower.eq.${enc(me)},followee.eq.${enc(me)})&select=follower,status`)
      const posts = await postsOf(me, { p, rel: 'me' })
      return json(200, {
        profile: mineView(p), posts,
        followers: f.filter(x => x.follower !== me && x.status === 'ok').length,
        following: f.filter(x => x.follower === me && x.status === 'ok').length,
        requests: f.filter(x => x.follower !== me && x.status === 'pending').length,
      })
    }),

    // Makes or changes it. Going public lets in whoever was waiting.
    'PUT /api/social/me': signed(async (req, me, { json, readBody }) => {
      const b = await readBody(req)
      const handle = cleanHandle(b.handle)
      if (!HANDLE_RE.test(handle)) return json(400, { error: 'invalid handle', code: 'handle' })
      if (b.visibility !== 'private' && b.visibility !== 'public') return json(400, { error: 'choose private or public', code: 'visibility' })
      const picks = (Array.isArray(b.lifts) ? b.lifts : []).map(x => str(x, 60)).filter(Boolean).slice(0, 3)
      const row = { handle, bio: str(b.bio, MAX_BIO), visibility: b.visibility, lifts: [...new Set(picks)], updated_at: iso(now()) }
      const had = await profileOf(me)
      const r = had
        ? await sbJson(`/rest/v1/social_profiles?uid=eq.${enc(me)}`, { method: 'PATCH', body: JSON.stringify(row) })
        : await sbJson('/rest/v1/social_profiles', { method: 'POST', body: JSON.stringify({ uid: me, ...row, stats: cleanStats(b.stats) }) })
      if (r.status === 409) return json(409, { error: 'this handle is taken', code: 'taken' })
      if (!r.ok) throw new Error('profile write failed: ' + r.status)
      if (row.visibility === 'public') await must(`follows?followee=eq.${enc(me)}&status=eq.pending`, { method: 'PATCH', body: JSON.stringify({ status: 'ok' }) })
      return json(200, { profile: mineView(row) })
    }),

    // Takes the profile down: posts, followers and all. The workouts are not touched.
    'DELETE /api/social/me': signed(async (req, me, { json }) => {
      await must(`posts?uid=eq.${enc(me)}`, { method: 'DELETE' })
      await must(`follows?or=(follower.eq.${enc(me)},followee.eq.${enc(me)})`, { method: 'DELETE' })
      await must(`post_comments?uid=eq.${enc(me)}`, { method: 'DELETE' })
      await must(`post_reactions?uid=eq.${enc(me)}`, { method: 'DELETE' })
      await must(`social_profiles?uid=eq.${enc(me)}`, { method: 'DELETE' })
      return json(200, { ok: true })
    }),

    'PUT /api/social/stats': signed(async (req, me, { json, readBody }) => {
      const stats = cleanStats((await readBody(req)).stats)
      await must(`social_profiles?uid=eq.${enc(me)}`, { method: 'PATCH', body: JSON.stringify({ stats, updated_at: iso(now()) }) })
      return json(200, { ok: true })
    }),

    'GET /api/social/profile': signed(async (req, me, { json }) => {
      const u = new URL(req.url).searchParams.get('u') || ''
      const a = await open(me, u)
      if (!a) return gone(json)
      const [card] = await cards([a.p])
      const f = await get(`follows?or=(follower.eq.${enc(u)},followee.eq.${enc(u)})&status=eq.ok&select=follower,followee`)
      const stats = cleanStats(a.p.stats)
      return json(200, {
        ...card, rel: a.rel, gymbro: a.gymbro, full: a.full, n: stats.n,
        // Each follows the other: they may be asked to be gymbros from here.
        ...(a.rel === 'ok' && f.some(x => x.follower === u && x.followee === me) ? { mutual: true } : {}),
        followers: f.filter(x => x.follower !== u).length, following: f.filter(x => x.follower === u).length,
        ...(a.full ? { stats, lifts: Array.isArray(a.p.lifts) ? a.p.lifts : [], posts: await postsOf(me, a) } : {}),
      })
    }),

    'GET /api/social/posts': signed(async (req, me, { json }) => {
      const q = new URL(req.url).searchParams
      const a = await open(me, q.get('u') || '')
      if (!a?.full) return gone(json)
      const before = Number(q.get('before'))
      return json(200, { posts: await postsOf(me, a, Number.isFinite(before) && before > 0 && before < 8e15 ? before : 0) })
    }),

    // Who follows someone, or whom they follow. Only of a profile I may read.
    'GET /api/social/people': signed(async (req, me, { json }) => {
      const q = new URL(req.url).searchParams
      const u = q.get('u') || me
      const a = await open(me, u)
      if (!a?.full) return gone(json)
      const mine = q.get('kind') === 'following'
      const list = await get(`follows?${mine ? 'follower' : 'followee'}=eq.${enc(u)}&status=eq.ok&select=follower,followee&order=created_at.desc&limit=200`)
      return json(200, { people: await cardsOf(list.map(f => (mine ? f.followee : f.follower)), await blockedOf(me)) })
    }),

    // The Find screen: who asks to follow me, a search by handle, and people I may know (my
    // gymbros who made a profile, then whom the people I follow follow).
    'GET /api/social/find': signed(async (req, me, { json }) => {
      const q = cleanHandle(new URL(req.url).searchParams.get('q') || '').replace(/[^a-z0-9._]/g, '')
      const hidden = await blockedOf(me)
      hidden.add(me)
      const mine = await get(`follows?or=(follower.eq.${enc(me)},followee.eq.${enc(me)})&select=follower,followee,status`)
      const rel = new Map(mine.filter(f => f.follower === me).map(f => [f.followee, f.status]))
      const withRel = list => list.map(c => ({ ...c, rel: rel.get(c.id) || '' }))
      if (q) {
        const found = q.length < 2 ? [] : await get(`social_profiles?handle=like.${enc(q.replace(/_/g, '\\_') + '*')}&select=${CARD}&order=handle&limit=30`)
        return json(200, { people: withRel(await cards(found.filter(p => !hidden.has(p.uid)))) })
      }
      const asks = mine.filter(f => f.followee === me && f.status === 'pending').map(f => f.follower)
      const following = [...rel].filter(([, s]) => s === 'ok').map(([id]) => id)
      const near = await friendIds(me)
      if (following.length) near.push(...(await get(`follows?follower=${inList(following.slice(0, 50))}&status=eq.ok&select=followee&limit=100`)).map(f => f.followee))
      return json(200, {
        requests: await cardsOf(asks, hidden),
        people: withRel(await cardsOf(near.filter(id => !rel.has(id)).slice(0, 60), hidden)).slice(0, 20),
      })
    }),

    'POST /api/social/follow': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      const a = await open(me, id)
      if (!a || a.rel === 'me') return gone(json)
      if (!await profileOf(me)) return json(400, { error: 'make your profile first', code: 'no-profile' })
      if (a.rel) return json(200, { rel: a.rel })
      const today = await get(`follows?follower=eq.${enc(me)}&created_at=gt.${dayAgo()}&select=followee&limit=${FOLLOWS_PER_DAY}`)
      if (today.length >= FOLLOWS_PER_DAY) return tooMany(json)
      const status = a.p.visibility === 'public' ? 'ok' : 'pending'
      await must('follows', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ follower: me, followee: id, status, created_at: iso(now()) }) })
      await tell(id, me, status === 'ok' ? 'follow' : 'request')
      return json(200, { rel: status })
    }),
    // Stops following, or takes the request back.
    'POST /api/social/unfollow': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id)) return gone(json)
      await must(`follows?follower=eq.${enc(me)}&followee=eq.${enc(id)}`, { method: 'DELETE' })
      return json(200, { rel: '' })
    }),
    'POST /api/social/accept': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id)) return gone(json)
      const hit = await must(`follows?follower=eq.${enc(id)}&followee=eq.${enc(me)}&status=eq.pending`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'ok' }) })
      if (!hit.length) return gone(json)
      await tell(id, me, 'accept')
      return json(200, { ok: true })
    }),
    // Refuses a request, or drops a follower.
    'POST /api/social/refuse': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id)) return gone(json)
      await must(`follows?follower=eq.${enc(id)}&followee=eq.${enc(me)}`, { method: 'DELETE' })
      return json(200, { ok: true })
    }),

    'POST /api/social/post': signed(async (req, me, { json, readBody }) => {
      const b = await readBody(req)
      const p = await profileOf(me)
      if (!p) return json(400, { error: 'make your profile first', code: 'no-profile' })
      const data = cleanPost(b.data)
      const wid = str(b.wid, 60)
      if (!data || !wid) return json(400, { error: 'invalid workout', code: 'invalid' })
      const today = await get(`posts?uid=eq.${enc(me)}&created_at=gt.${dayAgo()}&select=id&limit=${POSTS_PER_DAY}`)
      if (today.length >= POSTS_PER_DAY) return tooMany(json)
      const r = await sbJson('/rest/v1/posts', {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ uid: me, wid, body: str(b.body, MAX_POST), data, audience: b.audience === 'gymbros' ? 'gymbros' : 'all', created_at: iso(now()) })
      })
      if (r.status === 409) return json(409, { error: 'already published', code: 'already' })
      if (!r.ok) throw new Error('post write failed: ' + r.status)
      return json(200, { post: (await dress(me, rows(r), new Set()))[0] })
    }),
    'POST /api/social/post/delete': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id)) return gone(json)
      await must(`posts?id=eq.${enc(id)}&uid=eq.${enc(me)}`, { method: 'DELETE' })
      return json(200, { ok: true })
    }),

    // One of the three, on or off.
    'POST /api/social/react': signed(async (req, me, { json, readBody }) => {
      const b = await readBody(req)
      if (!POST_REACTIONS.includes(b.emoji)) return json(400, { error: 'invalid reaction', code: 'invalid' })
      const o = await openPost(me, b.id)
      if (!o) return gone(json)
      const at = `post_reactions?post_id=eq.${enc(b.id)}&uid=eq.${enc(me)}&emoji=eq.${enc(b.emoji)}`
      if (b.on === false) await must(at, { method: 'DELETE' })
      else await must('post_reactions', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ post_id: b.id, uid: me, emoji: b.emoji }) })
      return json(200, { ok: true })
    }),

    'GET /api/social/comments': signed(async (req, me, { json }) => {
      const o = await openPost(me, new URL(req.url).searchParams.get('id') || '')
      if (!o) return gone(json)
      const hidden = await blockedOf(me)
      const list = (await get(`post_comments?post_id=eq.${enc(o.post.id)}&select=id,uid,body,created_at&order=created_at.asc&limit=200`)).filter(c => !hidden.has(c.uid))
      const who = new Map((await cardsOf(list.map(c => c.uid))).map(c => [c.id, c]))
      return json(200, { comments: list.filter(c => who.has(c.uid)).map(c => ({
        id: c.id, body: c.body, at: Date.parse(c.created_at) || 0, by: { id: c.uid, handle: who.get(c.uid).handle, av: who.get(c.uid).av },
        // Its writer and the post's owner can take it away.
        ...(c.uid === me || o.post.uid === me ? { del: true } : {}),
      })) })
    }),
    'POST /api/social/comment': signed(async (req, me, { json, readBody }) => {
      const b = await readBody(req)
      const text = str(b.text, MAX_COMMENT)
      if (!text) return json(400, { error: 'empty', code: 'missing' })
      const o = await openPost(me, b.id)
      if (!o) return gone(json)
      if (!await profileOf(me)) return json(400, { error: 'make your profile first', code: 'no-profile' })
      const today = await get(`post_comments?uid=eq.${enc(me)}&created_at=gt.${dayAgo()}&select=id&limit=${COMMENTS_PER_DAY}`)
      if (today.length >= COMMENTS_PER_DAY) return tooMany(json)
      const c = (await must('post_comments', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ post_id: b.id, uid: me, body: text, created_at: iso(now()) }) }))[0]
      if (o.post.uid !== me) await tell(o.post.uid, me, 'comment', text)
      return json(200, { id: c?.id || '' })
    }),
    'POST /api/social/comment/delete': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id)) return gone(json)
      const c = (await get(`post_comments?id=eq.${enc(id)}&select=uid,post_id`))[0]
      if (!c) return json(200, { ok: true })
      const owner = (await get(`posts?id=eq.${enc(c.post_id)}&select=uid`))[0]?.uid
      if (c.uid !== me && owner !== me) return gone(json)
      await must(`post_comments?id=eq.${enc(id)}`, { method: 'DELETE' })
      return json(200, { ok: true })
    }),

    // Neither sees the other any more: follows both ways and the gymbro link end.
    'POST /api/social/block': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id) || id === me) return gone(json)
      await must('user_blocks', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ uid: me, other: id }) })
      await must(`follows?follower=eq.${enc(me)}&followee=eq.${enc(id)}`, { method: 'DELETE' })
      await must(`follows?follower=eq.${enc(id)}&followee=eq.${enc(me)}`, { method: 'DELETE' })
      await unfriend(me, id)
      return json(200, { ok: true })
    }),
    'POST /api/social/unblock': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id)) return gone(json)
      await must(`user_blocks?uid=eq.${enc(me)}&other=eq.${enc(id)}`, { method: 'DELETE' })
      return json(200, { ok: true })
    }),
    'GET /api/social/blocked': signed(async (req, me, { json }) => {
      const list = await get(`user_blocks?uid=eq.${enc(me)}&select=other&order=created_at.desc&limit=200`)
      return json(200, { people: (await cardsOf(list.map(b => b.other))).map(({ id, handle, av }) => ({ id, handle, av })) })
    }),

    // A profile, a post or a comment, to the support account.
    'POST /api/social/report': signed(async (req, me, { json, readBody }) => {
      const b = await readBody(req)
      const reason = REPORT_REASONS.includes(b.reason) ? b.reason : 'other'
      const a = await open(me, b.uid)
      if (!a || a.rel === 'me') return gone(json)
      const today = await get(`support_requests?uid=eq.${enc(me)}&topic=eq.report&created_at=gt.${dayAgo()}&select=id&limit=${REPORTS_PER_DAY}`)
      if (today.length >= REPORTS_PER_DAY) return tooMany(json)
      // What is reported is copied as it stands, so it can be judged even if it is deleted since.
      let quote = ''
      if (b.comment && isId(b.comment)) {
        const c = (await get(`post_comments?id=eq.${enc(b.comment)}&uid=eq.${enc(b.uid)}&select=body,post_id`))[0]
        if (c && await openPost(me, c.post_id)) quote = c.body
      } else if (b.post) {
        const o = await openPost(me, b.post)
        if (o && o.post.uid === b.uid) quote = o.post.body
      }
      await report({ uid: me, text: `Report (${reason}): @${a.p.handle}${quote ? `\n« ${quote} »` : ''}`, info: { reason, target: b.uid, handle: a.p.handle, ...(isId(b.post) ? { post: b.post } : {}), ...(isId(b.comment) ? { comment: b.comment } : {}) } })
      return json(200, { ok: true })
    }),
  }

  /** Whether `me` may load this person's picture: they made a profile and no block stands. */
  async function mayViewFace(me, them) {
    try { return !!(await profileOf(them)) && !(await isBlocked(me, them)) } catch { return false }
  }

  /** Each follows the other. */
  async function mutual(a, b) {
    return isId(a) && isId(b) && (await relation(a, b)) === 'ok' && (await relation(b, a)) === 'ok'
  }

  return { routes, isBlocked, mayViewFace, mutual }
}
