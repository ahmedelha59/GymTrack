// GymTrack: social profiles (supabase/migrations/0010_social.sql, docs/dev/SOCIAL_PROFILES.md).
// Everyone has a profile: a username of their own (../frontend/src/lib/handle.js), private or public;
// others follow them, see what they publish, react and comment. Only this function touches the
// tables, with the service key, so who may see what is decided here and nowhere else:
//
//   - no username chosen yet: that person cannot be found, opened or followed;
//   - a handle, picture, bio and counts show to anyone signed in to GymTrack;
//   - lifts, activity, records and posts show to the person, to everyone when the profile is
//     public, else to accepted followers;
//   - two people who follow each other are gymbros: they can write and train together (duo-core.mjs,
//     chat-core.mjs), and a post for gymbros shows to them only, whatever the profile is;
//   - someone who blocked, or was blocked, gets the same answer as for nobody.
//
// The feed (docs/dev/FEED.md) is what the people I follow, my gymbros and I published, newest
// first, under the same rules, checked again at every read. Activity is worked out from the rows
// themselves (followers, comments, reactions), so there is no second copy to keep right.
//
// A session done together is published with both names (docs/dev/BATTLES.md): the other person is
// asked first, and until they say yes the post carries their name and numbers for nobody but its
// author. The numbers come from what each of them finished (chat-core.mjs), never from the app
// that publishes. Tagged, a post also stands on their profile, for those who may read its author.
//
// Body weight and measurements are never sent here: cleanStats drops anything not listed.

import { nameOf } from './duo-core.mjs'
import { battleOf } from '../frontend/src/lib/battle.js'
import { cleanResult } from './chat-core.mjs'
import { cleanHandle, handleProblem, otherHandles, showHandle, FOUNDER } from '../frontend/src/lib/handle.js'

const enc = encodeURIComponent
const PAGE = 20
const MAX_BIO = 150
const MAX_POST = 280
const MAX_COMMENT = 500
const POSTS_PER_DAY = 20
const COMMENTS_PER_DAY = 200
const REPORTS_PER_DAY = 20
const FOLLOWS_PER_DAY = 100
const DAY = 24 * 3600 * 1000
const ACTIVITY_DAYS = 30
const PASSED_DAYS = 14
const REACT_PUSH_EVERY = 3600 * 1000
// How many people a query names at most: the ids travel in its address.
const MAX_AUTHORS = 300
export const POST_REACTIONS = ['💪', '🔥', '👏']
export const REPORT_REASONS = ['spam', 'abuse', 'fake', 'other']
const LEVELS = ['beginner', 'novice', 'intermediate', 'advanced', 'elite']

const isId = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v, max) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.min(Math.round(x * 100) / 100, max) : 0 }
const rows = r => (r?.ok && Array.isArray(r.body) ? r.body : [])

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

/** Battles between two people, from the sessions both finished: [won by `a`, won by `b`]. */
export function headToHead(list, a, b) {
  const h = [0, 0]
  for (const m of list) {
    const d = m.data || {}
    if (!d.battle || !d.results?.[a] || !d.results?.[b]) continue
    const w = battleOf(d.results[a], d.results[b], d.battle.rule).winner
    if (w === 'me') h[0]++
    else if (w === 'them') h[1]++
  }
  return h
}
/** The names the publisher gives the exercises that are their own: an id means nothing to others. */
const exNames = v => Object.fromEntries(Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}).slice(0, 30).map(([k, n]) => [str(k, 60), str(n, 60)]).filter(([k, n]) => k && n))

const kg = (w, u) => (u === 'lb' ? w * 0.45359237 : w)
/** The records of `prs` that went past one of my lifts: under it (or level) before, over it now. */
export function passedBy(prs, best) {
  const mine = new Map((best || []).map(l => [l.id, l]))
  return (prs || []).filter(l => {
    const m = mine.get(l.id)
    return !!m && !!l.up && m.w > 0 && !!m.bw === !!l.bw && kg(l.w, l.u) > kg(m.w, m.u) + 0.05 && kg(l.w - l.up, l.u) <= kg(m.w, m.u) + 0.05
  })
}

/** The words of a push, in the reader's language (French or English). */
export function socialPush(lang, kind, who, text = '', more = 0) {
  const fr = String(lang || '').startsWith('fr')
  const all = !more ? who : fr ? `${who} et ${more} ${more > 1 ? 'autres' : 'autre'}` : `${who} and ${more} ${more > 1 ? 'others' : 'other'}`
  const W = {
    request: fr ? ['Demande d\'abonnement', `${who} veut te suivre`] : ['Follow request', `${who} wants to follow you`],
    follow: fr ? ['Nouvel abonné', `${who} te suit maintenant`] : ['New follower', `${who} follows you now`],
    accept: fr ? ['Demande acceptée', `Tu suis maintenant ${who}`] : ['Request accepted', `You now follow ${who}`],
    gymbro: fr ? ['Vous êtes gymbros', `${who} et toi, vous vous suivez. Écris-lui ou entraînez-vous ensemble`] : ['You are gymbros', `You and ${who} follow each other. Write or train together`],
    comment: fr ? [`${who} a commenté ta séance`, text] : [`${who} commented on your workout`, text],
    tag: fr ? [`${who} t'a identifié`, text ? `Dans votre séance : ${text}. Accepte pour afficher ton nom` : 'Accepte pour afficher ton nom'] : [`${who} tagged you`, text ? `In your workout: ${text}. Accept to show your name` : 'Accept to show your name'],
    battle: fr ? [`${who} t'a identifié sur un battle`, `${text ? text + '. ' : ''}Accepte pour afficher vos deux scores`] : [`${who} tagged you in a battle`, `${text ? text + '. ' : ''}Accept to show both your scores`],
    tagok: fr ? [`${who} a accepté`, 'Vos deux scores sont dans la publication'] : [`${who} accepted`, 'Both your scores are in the post'],
    react: fr ? [`${all} ${more ? 'ont' : 'a'} réagi à ta séance`, text] : [`${all} reacted to your workout`, text],
  }[kind]
  return { title: W[0], body: String(W[1]).slice(0, 180), tag: 'gymtrack-social' }
}

/**
 * @param {object} o
 * @param {Function} o.sbJson      Supabase call with the service key
 * @param {Function} o.friendIds   uid => the uids of their gymbros
 * @param {Function} [o.users]     () => every account (for gymbros who made no profile)
 * @param {Function} o.avatarsOf   uids => Map(uid => picture)   (profile-core.mjs)
 * @param {Function} o.avOf        picture => what the app gets
 * @param {Function} [o.isOwner]   uid => whether it is the account support writes to (its username may be FOUNDER)
 * @param {Function} [o.report]    ({ uid, text, info }) => hands a report to support
 */
export function makeSocial({ sbJson, friendIds, avatarsOf, avOf, now = () => Date.now(), notify = async () => 0, langOf = async () => '', users = async () => [], report = async () => {}, isOwner = async () => false }) {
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
  const dayAgo = () => enc(iso(now() - DAY))
  const ms = v => Date.parse(v) || 0
  const inList = ids => `in.(${ids.map(enc).join(',')})`

  const CARD = 'uid,handle,bio,visibility'
  const profileOf = async uid => {
    const p = (await get(`social_profiles?uid=eq.${enc(uid)}&select=*`))[0]
    return p ? { ...p, handle: showHandle(p.handle) } : null
  }
  const ownerOf = async handle => (await get(`social_profiles?handle=eq.${enc(handle)}&select=uid`))[0]?.uid || ''

  /** Whether `me` ('' when signing up) may have this username: null, or why not with others that are free. */
  async function refuseHandle(handle, me = '') {
    // The founder's: the account that has it, or the one support writes to.
    const why = handle === FOUNDER && me ? '' : handleProblem(handle)
    if (why) return { code: why === 'reserved' ? 'reserved' : 'handle' }
    const owner = await ownerOf(handle)
    if (owner && owner !== me) {
      const others = otherHandles(handle)
      const gone = others.length ? (await get(`social_profiles?handle=${inList(others)}&select=handle`)).map(x => x.handle) : []
      return { code: 'taken', free: others.filter(x => !gone.includes(x)).slice(0, 3) }
    }
    return handle === FOUNDER && !owner && !await isOwner(me) ? { code: 'handle' } : null
  }
  /** A new account's first profile: the username only, private until its owner says otherwise. */
  const firstProfile = (uid, handle) => must('social_profiles', { method: 'POST', body: JSON.stringify({ uid, handle, bio: '', visibility: 'private', lifts: [], stats: {}, updated_at: iso(now()) }) })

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
    // All asked at once: the database is an ocean away from the function (docs/dev/FEED.md, Speed).
    const [p, hidden, rel, theirs] = await Promise.all([profileOf(uid), blockedOf(me), relation(me, uid), relation(uid, me)])
    if (!p || hidden.has(uid)) return null
    const back = theirs === 'ok'
    return { p, hidden, rel, back, gymbro: rel === 'ok' && back, full: rel === 'me' || rel === 'ok' || p.visibility === 'public', me }
  }
  // Whoever is in the session reads it, whatever the author's profile is.
  const mayRead = (a, post) => a.rel === 'me' || (!!post.with_uid && post.with_uid === a.me) || (a.full && (post.audience === 'all' || a.gymbro))

  async function cards(list) {
    const avs = await avatarsOf(list.map(p => p.uid)).catch(() => new Map())
    return list.map(p => {
      const av = avOf(avs.get(p.uid))
      return { id: p.uid, handle: showHandle(p.handle), bio: p.bio, ...(p.visibility === 'private' ? { priv: true } : {}), ...(av !== undefined ? { av } : {}) }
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
    // Whom the reader may hear of: the person tagged once they said yes, and before that the author and them.
    const tagged = posts.filter(p => p.with_uid && (p.with_status === 'ok' || p.uid === me || p.with_uid === me))
    const [re, com, mates] = await Promise.all([
      get(`post_reactions?post_id=${ids}&select=post_id,uid,emoji`),
      get(`post_comments?post_id=${ids}&select=post_id,uid`),
      tagged.length ? cardsOf(tagged.map(p => p.with_uid), hidden) : [],
    ])
    return posts.map(p => {
      const mate = tagged.includes(p) ? mates.find(c => c.id === p.with_uid) : null
      const mine = re.filter(r => r.post_id === p.id && !hidden.has(r.uid))
      const count = {}
      for (const r of mine) count[r.emoji] = (count[r.emoji] || 0) + 1
      return {
        id: p.id, uid: p.uid, ...(p.uid === me ? { wid: p.wid } : {}), body: p.body, data: p.data, audience: p.audience, at: Date.parse(p.created_at) || 0,
        re: count, my: mine.filter(r => r.uid === me).map(r => r.emoji),
        com: com.filter(c => c.post_id === p.id && !hidden.has(c.uid)).length,
        ...(mate ? p.with_status === 'ok' ? { with: author(mate), ...(p.duo ? { duo: p.duo } : {}) } : { ask: author(mate) } : {}),
      }
    })
  }
  /** Of posts that came by the person tagged in them, those whose author lets `me` read. */
  async function readable(me, posts, hidden) {
    const list = posts.filter(p => !hidden.has(p.uid))
    const ids = [...new Set(list.map(p => p.uid))].filter(u => u !== me)
    if (!ids.length) return list
    const [pros, fl] = await Promise.all([get(`social_profiles?uid=${inList(ids)}&select=uid,visibility`), followsOf(me)])
    const on = (a, b) => fl.some(f => f.follower === a && f.followee === b && f.status === 'ok')
    return list.filter(p => {
      const pro = pros.find(x => x.uid === p.uid)
      if (!pro) return p.uid === me
      if (p.uid === me || p.with_uid === me) return true
      return p.audience === 'all' ? pro.visibility === 'public' || on(me, p.uid) : on(me, p.uid) && on(p.uid, me)
    })
  }
  const newest = (a, b) => ms(b.created_at) - ms(a.created_at)
  async function postsOf(me, a, before) {
    const only = a.rel === 'me' || a.gymbro ? '' : '&audience=eq.all'
    const tail = `${before ? `&created_at=lt.${enc(iso(before))}` : ''}&select=*&order=created_at.desc&limit=${PAGE}`
    const [own, tagged, hidden] = await Promise.all([
      get(`posts?uid=eq.${enc(a.p.uid)}${only}${tail}`), get(`posts?with_uid=eq.${enc(a.p.uid)}&with_status=eq.ok${tail}`), a.hidden || blockedOf(me),
    ])
    const list = [...own, ...(tagged.length ? await readable(me, tagged, hidden) : [])].sort(newest).slice(0, PAGE)
    return withAuthors(a.p.uid, await dress(me, list, hidden))
  }
  /** On someone's profile, a post by another says by whom. */
  async function withAuthors(uid, posts) {
    const other = posts.filter(p => p.uid !== uid)
    if (!other.length) return posts
    const by = await cardsOf(other.map(p => p.uid))
    return posts.map(p => { const c = p.uid !== uid && by.find(x => x.id === p.uid); return c ? { ...p, by: author(c) } : p })
  }

  // Everyone I follow or asked to, and everyone who follows me or asks to.
  const followsOf = me => get(`follows?or=(follower.eq.${enc(me)},followee.eq.${enc(me)})&select=follower,followee,status,created_at`)
  // The people I put aside: 'feed' (their posts), 'suggest' (never propose them again).
  async function asideOf(me) {
    const all = await get(`social_hidden?uid=eq.${enc(me)}&select=other,kind`)
    const of = kind => new Set(all.filter(x => x.kind === kind).map(x => x.other))
    return { feed: of('feed'), suggest: of('suggest') }
  }

  // What I am to each of these people (`rel`), and whether they follow me (`back`): with 'ok' and
  // `back` they are my gymbro.
  function withRel(list, me, fl) {
    const rel = new Map(fl.filter(f => f.follower === me).map(f => [f.followee, f.status]))
    const back = new Set(fl.filter(f => f.followee === me && f.status === 'ok').map(f => f.follower))
    return list.map(c => ({ ...c, rel: rel.get(c.id) || '', ...(back.has(c.id) ? { back: true } : {}) }))
  }

  /** People I may know and do not follow, each with why: they follow me, people I follow follow them, or, while that makes fewer than `few`, their profile is public. */
  async function suggest(me, { fl, hidden, aside, max = 20, few = 6 }) {
    const rel = new Map(fl.filter(f => f.follower === me).map(f => [f.followee, f.status]))
    const no = id => id === me || rel.has(id) || hidden.has(id) || aside.suggest.has(id)
    const why = new Map()
    const add = (id, w) => { if (!no(id) && !why.has(id)) why.set(id, w) }
    for (const f of fl) if (f.followee === me && f.status === 'ok') add(f.follower, { k: 'follows' })
    const following = [...rel].filter(([id, s]) => s === 'ok' && !hidden.has(id)).map(([id]) => id).slice(0, 50)
    const via = new Map()
    if (following.length) {
      for (const f of await get(`follows?follower=${inList(following)}&status=eq.ok&select=follower,followee&limit=500`)) {
        if (!no(f.followee)) via.set(f.followee, [...(via.get(f.followee) || []), f.follower])
      }
    }
    // Known by most of the people I follow first.
    for (const [id, by] of [...via].sort((a, b) => b[1].length - a[1].length)) add(id, { k: 'via', by: by.slice(0, 2), n: by.length })
    let people = await cardsOf([...why.keys()].slice(0, max * 2))
    if (people.length < few) {
      const pub = (await get(`social_profiles?visibility=eq.public&select=${CARD}&order=updated_at.desc&limit=60`)).filter(p => !no(p.uid) && !why.has(p.uid)).slice(0, few - people.length)
      for (const p of pub) why.set(p.uid, { k: 'public' })
      people = [...people, ...await cards(pub)]
    }
    const order = [...why.keys()]
    people = people.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).slice(0, max)
    const names = new Map((await cardsOf(people.flatMap(p => why.get(p.id).by || []))).map(c => [c.id, c.handle]))
    return people.map(p => {
      const w = why.get(p.id)
      return { ...p, rel: '', ...(w.k === 'follows' ? { back: true } : {}), why: w.by ? { k: 'via', n: w.n, by: w.by.map(id => names.get(id)).filter(Boolean) } : w }
    })
  }

  // Whose posts I may read: everything of mine and my gymbros', what is for all from the others I
  // follow. A post exists only while its author has a profile.
  function authors(me, { fl, friends, hidden, aside }) {
    const ok = id => !hidden.has(id) && !aside.feed.has(id)
    const near = [me, ...friends.filter(ok)]
    const far = fl.filter(f => f.follower === me && f.status === 'ok' && ok(f.followee) && !near.includes(f.followee)).map(f => f.followee)
    return { near: near.slice(0, MAX_AUTHORS), far: far.slice(0, MAX_AUTHORS) }
  }
  async function postsBy({ near, far }, more, limit) {
    const tail = `${more}&select=*&order=created_at.desc&limit=${limit}`
    const [a, b] = await Promise.all([
      near.length ? get(`posts?uid=${inList(near)}${tail}`) : [],
      far.length ? get(`posts?uid=${inList(far)}&audience=eq.all${tail}`) : [],
    ])
    return [...a, ...b].sort(newest).slice(0, limit)
  }
  /** Home's posts: theirs, and those they are tagged in when I may read the author. */
  async function feedPosts(me, ctx, more, limit) {
    const who = authors(me, ctx), ids = [...who.near, ...who.far].slice(0, MAX_AUTHORS)
    const [own, tagged] = await Promise.all([
      postsBy(who, more, limit), get(`posts?with_uid=${inList(ids)}&with_status=eq.ok${more}&select=*&order=created_at.desc&limit=${limit}`),
    ])
    const extra = tagged.filter(p => !own.some(x => x.id === p.id) && !ctx.aside.feed.has(p.uid))
    return [...own, ...(extra.length ? await readable(me, extra, ctx.hidden) : [])].sort(newest).slice(0, limit)
  }

  // The accepted sessions planned in the conversations someone is in, newest first.
  async function planned(uid) {
    const convs = (await get(`chat_members?uid=eq.${enc(uid)}&select=conv_id`)).map(m => m.conv_id)
    return convs.length ? get(`chat_messages?conv_id=${inList(convs)}&kind=eq.proposal&data->>status=eq.accepted&select=id,conv_id,uid,at,data&order=at.desc&limit=300`) : []
  }
  const inIt = (m, uid) => m.uid === uid || (m.data?.yes || []).includes(uid)
  /** What a post shows of the two of them: both results, the battle, and where they stood after it. */
  function duoOf(list, m, a, b, names) {
    const x = cleanResult(m.data.results?.[a]), y = cleanResult(m.data.results?.[b])
    if (!x || !y) return null
    const upTo = list.filter(o => inIt(o, a) && inIt(o, b) && ms(o.at) <= ms(m.at))
    return { a: x, b: y, ...(m.data.battle ? { battle: { rule: m.data.battle.rule }, h: headToHead(upTo, a, b) } : {}), ...(Object.keys(names).length ? { names } : {}) }
  }

  /** What happened to me lately, newest first: { k, at, uids, post?, ... }. Reactions to one post
   *  are one entry; a request stays until it is answered. */
  async function events(me, p, ctx) {
    const since = now() - ACTIVITY_DAYS * DAY
    const out = []
    for (const f of ctx.fl) {
      if (f.followee !== me || ctx.hidden.has(f.follower)) continue
      if (f.status === 'pending') out.push({ k: 'request', at: ms(f.created_at), uids: [f.follower] })
      else if (ms(f.created_at) > since) out.push({ k: 'follow', at: ms(f.created_at), uids: [f.follower], ...(ctx.friends.includes(f.follower) ? { gymbro: true } : {}) })
    }
    const others = authors(me, ctx)
    others.near = others.near.filter(id => id !== me)
    const [asks, mine, theirs] = await Promise.all([
      get(`posts?with_uid=eq.${enc(me)}&with_status=eq.pending&select=id,uid,data,created_at&order=created_at.desc&limit=20`),
      get(`posts?uid=eq.${enc(me)}&select=id,data&order=created_at.desc&limit=50`),
      postsBy(others, `&created_at=gt.${enc(iso(now() - PASSED_DAYS * DAY))}`, 50),
    ])
    // Someone put my name in their post: it waits for my answer.
    for (const x of asks) if (!ctx.hidden.has(x.uid)) out.push({ k: 'tag', at: ms(x.created_at), uids: [x.uid], post: { id: x.id, title: x.data?.title || '' } })
    const byId = new Map(mine.map(x => [x.id, x]))
    if (mine.length) {
      const ids = inList(mine.map(x => x.id)), from = enc(iso(since))
      const [re, com] = await Promise.all([
        get(`post_reactions?post_id=${ids}&created_at=gt.${from}&select=post_id,uid,emoji,created_at&order=created_at.desc&limit=300`),
        get(`post_comments?post_id=${ids}&created_at=gt.${from}&select=post_id,uid,body,created_at&order=created_at.desc&limit=100`),
      ])
      const seen = u => u !== me && !ctx.hidden.has(u)
      const what = id => ({ id, title: byId.get(id).data?.title || '', ...(byId.get(id).data?.prs?.[0] ? { lift: byId.get(id).data.prs[0] } : {}) })
      const groups = new Map()
      for (const r of re) if (seen(r.uid)) {
        const g = groups.get(r.post_id) || { k: 'react', at: ms(r.created_at), uids: [], emoji: r.emoji, post: what(r.post_id) }
        if (!g.uids.includes(r.uid)) g.uids.push(r.uid)
        groups.set(r.post_id, g)
      }
      out.push(...groups.values())
      for (const c of com) if (seen(c.uid)) out.push({ k: 'comment', at: ms(c.created_at), uids: [c.uid], text: c.body.slice(0, 140), post: what(c.post_id) })
    }
    for (const x of theirs) for (const lift of passedBy(x.data?.prs, p.stats?.best)) {
      out.push({ k: 'passed', at: ms(x.created_at), uids: [x.uid], lift, post: { id: x.id }, ...(ctx.friends.includes(x.uid) ? { gymbro: true } : {}) })
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 60)
  }
  async function context(me) {
    const [fl, friends, hidden, aside, p] = await Promise.all([followsOf(me), friendIds(me), blockedOf(me), asideOf(me), profileOf(me)])
    return { fl, friends, hidden, aside, p }
  }

  // The people who left a word under a post, and what they wrote.
  async function commentsOf(me, post, hidden) {
    const list = (await get(`post_comments?post_id=eq.${enc(post.id)}&select=id,uid,body,created_at&order=created_at.asc&limit=200`)).filter(c => !hidden.has(c.uid))
    const who = new Map((await cardsOf(list.map(c => c.uid))).map(c => [c.id, c]))
    return list.filter(c => who.has(c.uid)).map(c => ({
      id: c.id, body: c.body, at: ms(c.created_at), by: { id: c.uid, handle: who.get(c.uid).handle, av: who.get(c.uid).av },
      // Its writer and the post's owner can take it away.
      ...(c.uid === me || post.uid === me ? { del: true } : {}),
    }))
  }
  const author = c => ({ id: c.id, handle: c.handle, ...(c.av !== undefined ? { av: c.av } : {}) })

  // A post this person may read, with its author's access. Null hides it.
  async function openPost(me, id) {
    if (!isId(id)) return null
    const post = (await get(`posts?id=eq.${enc(id)}&select=*`))[0]
    if (!post) return null
    const a = await open(me, post.uid)
    return a && mayRead(a, post) ? { post, a } : null
  }

  async function tell(to, from, kind, text, { post = '', more = 0 } = {}) {
    try {
      const who = (await profileOf(from))?.handle
      if (who) await notify(to, { ...socialPush(await langOf(to), kind, who, text, more), url: kind === 'tag' || kind === 'battle' ? '#/activity' : post ? `#/p/${post}` : kind === 'request' ? '#/activity' : `#/u/${from}` })
    } catch (e) { console.error('social push failed', e?.message) }
  }

  // Reactions are told once an hour at most, whatever the post: the rest waits under the bell.
  async function tellReaction(post, from) {
    if (post.uid === from) return
    try {
      const last = (await get(`social_profiles?uid=eq.${enc(post.uid)}&select=react_push_at`))[0]
      if (!last || now() - ms(last.react_push_at) < REACT_PUSH_EVERY || !await profileOf(from)) return
      await must(`social_profiles?uid=eq.${enc(post.uid)}`, { method: 'PATCH', body: JSON.stringify({ react_push_at: iso(now()) }) })
      const hidden = await blockedOf(post.uid)
      const others = new Set((await get(`post_reactions?post_id=eq.${enc(post.id)}&select=uid`)).map(r => r.uid).filter(u => u !== from && u !== post.uid && !hidden.has(u)))
      await tell(post.uid, from, 'react', post.data?.title || '', { post: post.id, more: others.size })
    } catch (e) { console.error('social push failed', e?.message) }
  }

  const signed = fn => async (req, s, h) => (s.user ? fn(req, s.user.id, h) : h.json(401, { error: 'not signed in' }))
  const gone = json => json(404, { error: 'not found', code: 'not-found' })
  const tooMany = json => json(429, { error: 'too many today', code: 'too-many' })
  const mineView = p => ({ handle: showHandle(p.handle), bio: p.bio, visibility: p.visibility, lifts: Array.isArray(p.lifts) ? p.lifts : [] })

  const routes = {
    // Mine: the profile (null until made), how many follow, how many ask.
    'GET /api/social/me': signed(async (req, me, { json }) => {
      const [p, f, posts] = await Promise.all([
        profileOf(me), get(`follows?or=(follower.eq.${enc(me)},followee.eq.${enc(me)})&select=follower,status`), postsOf(me, { p: { uid: me }, rel: 'me' }),
      ])
      if (!p) return json(200, { profile: null })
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
      const handle = cleanHandle(String(b.handle || '').trim())
      const no = await refuseHandle(handle, me)
      if (no) return json(no.code === 'taken' ? 409 : 400, { error: 'this username cannot be used', ...no })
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

    'PUT /api/social/stats': signed(async (req, me, { json, readBody }) => {
      const stats = cleanStats((await readBody(req)).stats)
      await must(`social_profiles?uid=eq.${enc(me)}`, { method: 'PATCH', body: JSON.stringify({ stats, updated_at: iso(now()) }) })
      return json(200, { ok: true })
    }),

    'GET /api/social/profile': signed(async (req, me, { json }) => {
      const u = new URL(req.url).searchParams.get('u') || ''
      const a = await open(me, u)
      if (!a) return gone(json)
      const [[card], f, aside, posts] = await Promise.all([
        cards([a.p]), get(`follows?or=(follower.eq.${enc(u)},followee.eq.${enc(u)})&status=eq.ok&select=follower,followee`), asideOf(me), a.full ? postsOf(me, a) : [],
      ])
      const stats = cleanStats(a.p.stats)
      return json(200, {
        ...card, rel: a.rel, ...(a.back ? { back: true } : {}), full: a.full, n: stats.n,
        ...(aside.feed.has(u) ? { muted: true } : {}),
        followers: f.filter(x => x.follower !== u).length, following: f.filter(x => x.follower === u).length,
        ...(a.full ? { stats, lifts: Array.isArray(a.p.lifts) ? a.p.lifts : [], posts } : {}),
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
      if (u !== me && !(await open(me, u))?.full) return gone(json)
      const mine = q.get('kind') === 'following'
      const list = await get(`follows?${mine ? 'follower' : 'followee'}=eq.${enc(u)}&status=eq.ok&select=follower,followee&order=created_at.desc&limit=200`)
      const ids = list.map(f => (mine ? f.followee : f.follower))
      const { fl, friends, hidden } = await context(me)
      const people = await cardsOf(ids, hidden)
      // My gymbros who have not chosen a handle yet are in my own lists too, by the name they gave.
      const bare = u === me ? ids.filter(id => friends.includes(id) && !people.some(p => p.id === id)) : []
      if (bare.length) for (const x of await users()) if (bare.includes(x.id)) people.push({ id: x.id, handle: nameOf(x), bare: true })
      return json(200, { people: withRel(people.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)), me, fl) })
    }),

    // The Find screen: who asks to follow me, a search by handle, and people I may know.
    'GET /api/social/find': signed(async (req, me, { json }) => {
      const q = cleanHandle((new URL(req.url).searchParams.get('q') || '').trim()).replace(/[^a-z0-9._]/g, '')
      const ctx = await context(me)
      const { fl, hidden } = ctx
      if (q) {
        const found = q.length < 2 ? [] : await get(`social_profiles?handle=like.${enc(q.replace(/_/g, '\\_') + '*')}&select=${CARD}&order=handle&limit=30`)
        return json(200, { people: withRel(await cards(found.filter(p => p.uid !== me && !hidden.has(p.uid))), me, fl) })
      }
      const asks = fl.filter(f => f.followee === me && f.status === 'pending').map(f => f.follower)
      return json(200, { requests: await cardsOf(asks, hidden), people: await suggest(me, ctx) })
    }),

    // Home: posts, and on the first page what stands around them. One call per opening.
    'GET /api/social/feed': signed(async (req, me, { json }) => {
      const at = Number(new URL(req.url).searchParams.get('before'))
      const before = Number.isFinite(at) && at > 0 && at < 8e15 ? at : 0
      const ctx = await context(me)
      const { p, fl, hidden } = ctx
      const [posts, people, ev] = await Promise.all([
        feedPosts(me, ctx, before ? `&created_at=lt.${enc(iso(before))}` : '', PAGE).then(l => dress(me, l, hidden)),
        before ? null : suggest(me, { ...ctx, max: 10 }),
        before || !p ? [] : events(me, p, ctx),
      ])
      const by = await cardsOf(posts.map(x => x.uid))
      const out = { posts: posts.filter(x => by.some(c => c.id === x.uid)), by: by.map(author), more: posts.length >= PAGE }
      if (before) return json(200, out)
      return json(200, {
        ...out, people, me: p ? mineView(p) : null, unread: ev.filter(e => e.at > ms(p.activity_seen)).length,
        following: fl.filter(f => f.follower === me && f.status === 'ok').length,
        followers: fl.filter(f => f.followee === me && f.status === 'ok').length,
        requests: fl.filter(f => f.followee === me && f.status === 'pending' && !hidden.has(f.follower)).length,
      })
    }),

    // One post with its comments and who reacted: what a notification or a shared link opens.
    'GET /api/social/post': signed(async (req, me, { json }) => {
      const o = await openPost(me, new URL(req.url).searchParams.get('id') || '')
      if (!o) return gone(json)
      const hidden = await blockedOf(me)
      const [[post], [by], comments, re] = await Promise.all([
        dress(me, [o.post], hidden), cards([o.a.p]), commentsOf(me, o.post, hidden),
        get(`post_reactions?post_id=eq.${enc(o.post.id)}&select=uid,emoji,created_at&order=created_at.desc&limit=500`),
      ])
      const em = new Map()
      for (const r of re) if (!hidden.has(r.uid)) em.set(r.uid, [...(em.get(r.uid) || []), r.emoji])
      const faces = new Map((await cardsOf([...em.keys()].slice(0, 100))).map(c => [c.id, author(c)]))
      return json(200, { post, by: author(by), comments, n: em.size, who: [...em].filter(([id]) => faces.has(id)).map(([id, emoji]) => ({ ...faces.get(id), emoji })) })
    }),

    // The bell. What is newer than the last visit is marked; POST seen moves that mark.
    'GET /api/social/activity': signed(async (req, me, { json }) => {
      const ctx = await context(me)
      if (!ctx.p) return json(200, { items: [] })
      const ev = await events(me, ctx.p, ctx)
      const seen = ms(ctx.p.activity_seen)
      const cs = await cardsOf(ev.flatMap(e => e.uids.slice(0, 3)))
      const who = new Map(withRel(cs.map(c => ({ ...author(c), ...(c.priv ? { priv: true } : {}) })), me, ctx.fl).map(c => [c.id, c]))
      return json(200, { items: ev.map(({ uids, ...e }) => ({
        ...e, n: uids.length, by: uids.slice(0, 3).map(u => who.get(u)).filter(Boolean), ...(e.at > seen ? { nw: true } : {}),
      })).filter(e => e.by.length) })
    }),
    'POST /api/social/seen': signed(async (req, me, { json }) => {
      await must(`social_profiles?uid=eq.${enc(me)}`, { method: 'PATCH', body: JSON.stringify({ activity_seen: iso(now()) }) })
      return json(200, { ok: true })
    }),
    // Someone's posts out of my feed, or someone out of the suggestions. They are not told.
    'POST /api/social/hide': signed(async (req, me, { json, readBody }) => {
      const b = await readBody(req)
      if (!isId(b.id) || b.id === me || !['feed', 'suggest'].includes(b.kind)) return gone(json)
      if (b.on === false) await must(`social_hidden?uid=eq.${enc(me)}&other=eq.${enc(b.id)}&kind=eq.${b.kind}`, { method: 'DELETE' })
      else {
        if (!await profileOf(b.id)) return gone(json)
        await must('social_hidden', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ uid: me, other: b.id, kind: b.kind }) })
      }
      return json(200, { ok: true })
    }),

    'POST /api/social/follow': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      const a = await open(me, id)
      // A gymbro who made no profile can be followed again: they follow me already.
      const bare = !a && isId(id) && id !== me && await relation(id, me) === 'ok' && !await profileOf(id) && !await isBlocked(me, id)
      if (!bare && (!a || a.rel === 'me')) return gone(json)
      if (!bare && !await profileOf(me)) return json(400, { error: 'make your profile first', code: 'no-profile' })
      if (a?.rel) return json(200, { rel: a.rel, ...(a.gymbro ? { gymbro: true } : {}) })
      const today = await get(`follows?follower=eq.${enc(me)}&created_at=gt.${dayAgo()}&select=followee&limit=${FOLLOWS_PER_DAY}`)
      if (today.length >= FOLLOWS_PER_DAY) return tooMany(json)
      const status = bare || a.p.visibility === 'public' ? 'ok' : 'pending'
      const gymbro = status === 'ok' && (bare || a.back)
      await must('follows', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ follower: me, followee: id, status, created_at: iso(now()) }) })
      await tell(id, me, gymbro ? 'gymbro' : status === 'ok' ? 'follow' : 'request')
      return json(200, { rel: status, ...(gymbro ? { gymbro: true } : {}) })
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
      const gymbro = await relation(me, id) === 'ok'
      await tell(id, me, gymbro ? 'gymbro' : 'accept')
      return json(200, { ok: true, ...(gymbro ? { gymbro: true } : {}) })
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
      // With someone: only a person who took part in that very session, and who can be found.
      let tag = {}, battle = false
      if (b.with) {
        const m = isId(b.with) && b.with !== me && isId(b.pid) ? (await planned(me)).find(x => x.id === b.pid) : null
        if (!m || !inIt(m, me) || !inIt(m, b.with) || !m.data.results?.[me]) return json(400, { error: 'not a session of yours', code: 'not-together' })
        if (!await profileOf(b.with) || await isBlocked(me, b.with)) return gone(json)
        const names = exNames(b.names)
        battle = !!m.data.battle
        tag = { with_uid: b.with, with_status: 'pending', pid: m.id, duo: Object.keys(names).length ? { names } : null }
      }
      const r = await sbJson('/rest/v1/posts', {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ uid: me, wid, body: str(b.body, MAX_POST), data, audience: b.audience === 'gymbros' ? 'gymbros' : 'all', ...tag, created_at: iso(now()) })
      })
      if (r.status === 409) return json(409, { error: 'already published', code: 'already' })
      if (!r.ok) throw new Error('post write failed: ' + r.status)
      if (tag.with_uid) await tell(tag.with_uid, me, battle ? 'battle' : 'tag', data.title)
      return json(200, { post: (await dress(me, rows(r), new Set()))[0] })
    }),
    // My name in someone's post: yes, and both scores show; no, or taken off later, and nothing of
    // me is left in it. Its author can take it off too.
    'POST /api/social/tag': signed(async (req, me, { json, readBody }) => {
      const b = await readBody(req)
      const post = isId(b.id) ? (await get(`posts?id=eq.${enc(b.id)}&select=*`))[0] : null
      if (!post?.with_uid || (post.with_uid !== me && post.uid !== me)) return gone(json)
      const at = `posts?id=eq.${enc(post.id)}&with_uid=eq.${enc(post.with_uid)}`
      if (b.yes !== true) {
        await must(at, { method: 'PATCH', body: JSON.stringify({ with_uid: null, with_status: null, duo: null }) })
        return json(200, { ok: true })
      }
      if (post.with_uid !== me || await isBlocked(me, post.uid)) return gone(json)
      if (post.with_status !== 'ok') {
        const list = await planned(me), m = list.find(x => x.id === post.pid)
        if (!m) return gone(json)
        const duo = duoOf(list, m, post.uid, me, exNames(post.duo?.names))
        if (!duo) return json(409, { error: 'finish your session first', code: 'unfinished' })
        await must(at, { method: 'PATCH', body: JSON.stringify({ with_status: 'ok', duo }) })
        await tell(post.uid, me, 'tagok', '', { post: post.id })
      }
      return json(200, { ok: true })
    }),
    // My sessions planned with someone that I finished, battles or not, one line per person: what
    // Stats and the publish sheet show. `them` is missing until they finish theirs.
    'GET /api/social/together': signed(async (req, me, { json }) => {
      const [list, hidden] = await Promise.all([planned(me), blockedOf(me)])
      const mine = list.filter(m => inIt(m, me) && m.data?.results?.[me])
      const pairs = mine.flatMap(m => [...new Set([m.uid, ...(m.data.yes || [])])].filter(u => u !== me && !hidden.has(u)).map(u => [m, u]))
      if (!pairs.length) return json(200, { sessions: [] })
      const ids = [...new Set(pairs.map(([, u]) => u))]
      const [people, sent] = await Promise.all([cardsOf(ids), get(`posts?uid=eq.${enc(me)}&pid=${inList([...new Set(mine.map(m => m.id))])}&select=pid`)])
      const bare = ids.filter(u => !people.some(c => c.id === u))
      if (bare.length) for (const x of await users()) if (bare.includes(x.id)) people.push({ id: x.id, handle: nameOf(x), bare: true })
      return json(200, { sessions: pairs.map(([m, u]) => {
        const c = people.find(x => x.id === u), them = cleanResult(m.data.results[u])
        return c && {
          id: m.id, date: m.data.date, time: m.data.time || '', title: m.data.title || '', ...(m.data.battle ? { battle: { rule: m.data.battle.rule } } : {}),
          with: { ...author(c), ...(c.bare ? { bare: true } : {}) }, me: cleanResult(m.data.results[me]), ...(them ? { them } : {}), ...(sent.some(p => p.pid === m.id) ? { sent: true } : {}),
        }
      }).filter(Boolean) })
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
      else await must('post_reactions', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ post_id: b.id, uid: me, emoji: b.emoji, created_at: iso(now()) }) })
      if (b.on !== false) await tellReaction(o.post, me)
      return json(200, { ok: true })
    }),

    'GET /api/social/comments': signed(async (req, me, { json }) => {
      const o = await openPost(me, new URL(req.url).searchParams.get('id') || '')
      if (!o) return gone(json)
      return json(200, { comments: await commentsOf(me, o.post, await blockedOf(me)) })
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
      if (o.post.uid !== me) await tell(o.post.uid, me, 'comment', text, { post: o.post.id })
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

    // Neither sees the other any more: they stop following each other, so they are not gymbros.
    'POST /api/social/block': signed(async (req, me, { json, readBody }) => {
      const id = (await readBody(req)).id
      if (!isId(id) || id === me) return gone(json)
      await must('user_blocks', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ uid: me, other: id }) })
      await must(`follows?follower=eq.${enc(me)}&followee=eq.${enc(id)}`, { method: 'DELETE' })
      await must(`follows?follower=eq.${enc(id)}&followee=eq.${enc(me)}`, { method: 'DELETE' })
      for (const [a, b] of [[me, id], [id, me]]) await must(`posts?uid=eq.${enc(a)}&with_uid=eq.${enc(b)}`, { method: 'PATCH', body: JSON.stringify({ with_uid: null, with_status: null, duo: null }) })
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

  return { routes, isBlocked, mayViewFace, refuseHandle, firstProfile, ownerOf }
}
