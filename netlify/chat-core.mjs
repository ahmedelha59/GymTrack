// GymTrack chat between gymbros (docs/dev/GYMBROS_SOCIAL.md, supabase/migrations/0006_chat.sql).
// Every write goes through here with the service key, so who may write where is checked once,
// on the server. The browser listens for new rows over Supabase Realtime with its own token
// (GET /api/realtime/token), which the tables' select policies limit to its own conversations.
import { cleanPlan, nameOf } from './duo-core.mjs'

const enc = encodeURIComponent
const MAX_TEXT = 2000
const MAX_GROUP = 12
const PAGE = 50
export const REACTIONS = ['💪', '🔥', '👍', '😂', '❤️']
// A conversation on screen pings every 25 s; a push skips a member seen in the last 45 s.
export const SEEN_MS = 45 * 1000
export const REMIND_BEFORE_MS = 60 * 60 * 1000

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

// GymTrack: "Contact support" (0007_support.sql).
export const SUPPORT_TOPICS = ['bug', 'question', 'idea', 'proposal', 'thanks']
export const SUPPORT_MAX_TEXT = 4000
export const SUPPORT_PER_DAY = 5
/** The technical details a request may carry, and nothing else: short strings and one flag. */
export function cleanSupportInfo(v) {
  if (!v || typeof v !== 'object') return {}
  const out = {}
  for (const k of ['version', 'platform', 'browser', 'lang', 'screen', 'mode']) {
    const s = str(v[k], k === 'browser' ? 200 : 60)
    if (s) out[k] = s
  }
  if (typeof v.installed === 'boolean') out.installed = v.installed
  return out
}
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const isTime = v => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)

export const dmKey = (x, y) => (x < y ? `${x}:${y}` : `${y}:${x}`)

// A shared performance, as the sender's app describes it: kept small and plain.
export function cleanPerf(p) {
  if (!p || typeof p !== 'object') return null
  const out = { title: str(p.title, 80), sub: str(p.sub, 160) }
  const lines = (Array.isArray(p.lines) ? p.lines : []).slice(0, 12).map(l => str(l, 120)).filter(Boolean)
  if (lines.length) out.lines = lines
  if (p.pr === true) out.pr = true
  return out.title ? out : null
}

// Battle mode: who wins, chosen when the session is suggested (docs/dev/GYMBROS_SOCIAL.md).
export const BATTLE_RULES = ['max', 'volume', 'both']
export const cleanBattle = b => (b && BATTLE_RULES.includes(b.rule) ? { rule: b.rule } : null)

const n = (v, max) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.min(Math.round(x * 100) / 100, max) : 0 }
// One person's result of a session together: per exercise the best set, the volume, the sets.
export function cleanResult(r) {
  if (!r || typeof r !== 'object') return null
  const ex = (Array.isArray(r.ex) ? r.ex : []).slice(0, 30).map(e => (e && typeof e.id === 'string' && e.id
    ? { id: str(e.id, 60), w: n(e.w, 2000), r: n(e.r, 1000), vol: n(e.vol, 1e7), sets: n(e.sets, 100), ...(e.pr === true ? { pr: true } : {}) } : null)).filter(Boolean)
  return { ex, vol: n(r.vol, 1e8), sets: n(r.sets, 1000), unit: r.unit === 'lb' ? 'lb' : 'kg' }
}

// A proposal as sent: a day, a time, an ISO instant (the sender's clock and zone), a session.
export function cleanProposal(body) {
  const d = body?.data || {}
  const at = Date.parse(body?.at)
  if (!isDay(d.date) || !isTime(d.time) || !Number.isFinite(at)) return null
  const plan = cleanPlan(d.plan)
  const battle = cleanBattle(d.battle)
  return { at: new Date(at).toISOString(), data: { date: d.date, time: d.time, title: str(d.title, 80) || '', plan, status: 'open', yes: [], no: [], rev: 0, ...(battle ? { battle } : {}) } }
}

// The words a push shows for one message, in the reader's language (French or English).
export function chatPush(lang, { from, group, kind, body, data }) {
  const fr = String(lang || '').startsWith('fr')
  const title = group ? `${from} · ${group}` : from
  let text = body
  if (kind === 'proposal') text = (fr ? 'Propose une séance' : 'Suggests a workout') + ` : ${data?.title || ''} · ${data?.date || ''} ${data?.time || ''}`.replace(/ : $/, '')
  if (kind === 'perf') text = (fr ? 'A partagé une perf' : 'Shared a lift') + (data?.title ? ` : ${data.title}` : '')
  return { title, body: String(text || '').slice(0, 180), tag: 'gymtrack-chat' }
}

export function battlePush(lang, title) {
  const fr = String(lang || '').startsWith('fr')
  return fr
    ? { title: 'Résultat du battle', body: `${title || 'Séance'} : vous avez fini tous les deux. Qui a gagné ?`, tag: 'gymtrack-battle' }
    : { title: 'Battle result', body: `${title || 'Workout'}: you both finished. Who won?`, tag: 'gymtrack-battle' }
}

export function remindPush(lang, { title, time, with: who }) {
  const fr = String(lang || '').startsWith('fr')
  return fr
    ? { title: `Séance à ${time}${who ? ' avec ' + who : ''}`, body: `${title || 'Séance'} dans 1 h. Prépare ton sac 💪`, tag: 'gymtrack-plan' }
    : { title: `Workout at ${time}${who ? ' with ' + who : ''}`, body: `${title || 'Workout'} in 1 h. Pack your bag 💪`, tag: 'gymtrack-plan' }
}

// A message row as the app gets it.
export const outMsg = m => ({
  id: m.id, c: m.conv_id, uid: m.uid, kind: m.kind, body: m.body || '', data: m.data || {},
  reactions: m.reactions || {}, at: m.at || null, created: m.created_at
})

/**
 * @param {object} o
 * @param {Function} o.sbJson   Supabase call with the service key
 * @param {Function} o.friendIds  uid => the uids of their accepted gymbros
 * @param {Function} o.users      () => every auth user (for names)
 * @param {Function} [o.notify]   (uid, payload) => pushes sent
 * @param {Function} [o.langOf]   uid => language
 */
export function makeChat({ sbJson, friendIds, users, now = () => Date.now(), notify = async () => 0, langOf = async () => '', supportEmail = '', avatarsOf = null, avOf = null }) {
  // The account that answers support: the one whose e-mail is SUPPORT_EMAIL, when it exists.
  async function supportUid() {
    const want = String(supportEmail || '').trim().toLowerCase()
    if (!want) return ''
    return (await users()).find(u => String(u.email || '').toLowerCase() === want)?.id || ''
  }
  const rows = r => (r.ok && Array.isArray(r.body) ? r.body : [])
  const iso = t => new Date(t).toISOString()

  async function membersOf(c) {
    return rows(await sbJson(`/rest/v1/chat_members?conv_id=eq.${enc(c)}&select=uid,read_at,seen_at`))
  }
  async function convOf(c) {
    return rows(await sbJson(`/rest/v1/chat_conversations?id=eq.${enc(c)}&select=id,kind,name,created_by`))[0] || null
  }
  async function mustBeMember(c, uid) {
    if (typeof c !== 'string' || !/^[0-9a-f-]{36}$/i.test(c)) return null
    const m = await membersOf(c)
    return m.some(x => x.uid === uid) ? m : null
  }
  // Two people write to each other while they are gymbros (each follows the other, nobody blocked).
  // After that their private chat stays to read, and nothing new is written in it.
  async function shut(conv, members, me) {
    const peer = conv?.kind === 'dm' ? members.find(m => m.uid !== me)?.uid : ''
    return !!peer && !(await friendIds(me)).includes(peer)
  }
  const SHUT = { error: 'not gymbros any more', code: 'not-gymbros' }
  async function createConv(row, uids) {
    const r = await sbJson('/rest/v1/chat_conversations', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) })
    const conv = rows(r)[0]
    if (!conv) return null
    await sbJson('/rest/v1/chat_members', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify(uids.map(uid => ({ conv_id: conv.id, uid }))) })
    return conv
  }

  async function insertMsg(conv, members, uid, msg, { push = true } = {}) {
    const r = await sbJson('/rest/v1/chat_messages', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ conv_id: conv.id, uid, ...msg })
    })
    const m = rows(r)[0]
    if (!m) throw new Error('chat write failed: ' + r.status)
    const at = iso(now())
    await sbJson(`/rest/v1/chat_conversations?id=eq.${enc(conv.id)}`, { method: 'PATCH', body: JSON.stringify({ last_at: at }) })
    await sbJson(`/rest/v1/chat_members?conv_id=eq.${enc(conv.id)}&uid=eq.${enc(uid)}`, { method: 'PATCH', body: JSON.stringify({ read_at: at }) })
    // A push to everyone else, unless the conversation is on their screen right now.
    if (!push) return outMsg(m)
    const all = await users()
    const from = nameOf(all.find(u => u.id === uid))
    for (const mem of members) {
      if (mem.uid === uid) continue
      if (mem.seen_at && now() - Date.parse(mem.seen_at) < SEEN_MS) continue
      try {
        const p = chatPush(await langOf(mem.uid), { from, group: conv.kind === 'group' ? conv.name : conv.kind === 'support' ? 'Support' : '', kind: m.kind, body: m.body, data: m.data })
        await notify(mem.uid, { ...p, url: `#/chat/${conv.id}` })
      } catch (e) { console.error('chat push failed', e?.message) }
    }
    return outMsg(m)
  }

  // The private conversation of two gymbros, made the first time it is needed.
  async function dmWith(a, b) {
    const key = dmKey(a, b)
    const find = async () => rows(await sbJson(`/rest/v1/chat_conversations?dm_key=eq.${enc(key)}&select=id`))[0]
    const had = await find()
    if (had) return { id: had.id, kind: 'dm' }
    const conv = await createConv({ kind: 'dm', dm_key: key, created_by: a }, [a, b])
    // Two first messages at once: the other request made it.
    const got = conv || await find()
    return got ? { id: got.id, kind: 'dm' } : null
  }

  /**
   * A session together asked from the workout (duo-core.mjs POST /api/live/invite): written into
   * the private conversation too, so it is found there, with no push of its own (the invitation
   * sends one). In the invited one's language. Returns the conversation's id, or ''.
   */
  async function postLive(from, to, title, at, lang) {
    const conv = await dmWith(from, to)
    if (!conv) return ''
    const fr = String(lang || '').startsWith('fr')
    const body = fr ? `On s'entraîne ensemble ? Je lance « ${title || 'ma séance'} ».` : `Train with me? I'm starting “${title || 'my workout'}”.`
    await insertMsg(conv, await membersOf(conv.id), from, { kind: 'text', body, data: { live: { title, at } } }, { push: false })
    return conv.id
  }

  // A user's conversation with support, made the first time they write.
  async function supportConv(uid, agent) {
    const key = `support:${uid}`
    const find = async () => rows(await sbJson(`/rest/v1/chat_conversations?dm_key=eq.${enc(key)}&select=id`))[0]
    const had = await find()
    if (had) return { id: had.id, kind: 'support' }
    const conv = await createConv({ kind: 'support', dm_key: key, created_by: uid }, [uid, agent])
    const got = conv || await find()
    return got ? { id: got.id, kind: 'support' } : null
  }

  /** A report from a social profile (social-core.mjs), kept and answered like any support request. */
  async function postReport({ uid, text, info }) {
    const agent = await supportUid()
    let conv = null, msg = null
    if (agent && agent !== uid) {
      conv = await supportConv(uid, agent)
      if (conv) msg = await insertMsg(conv, await membersOf(conv.id), uid, { kind: 'text', body: text, data: { support: { topic: 'report', info: {} } } })
    }
    const r = await sbJson('/rest/v1/support_requests', {
      method: 'POST', body: JSON.stringify({ uid, conv_id: conv?.id || null, msg_id: msg?.id || null, topic: 'report', body: text, info })
    })
    if (!r.ok && !msg) throw new Error('report not kept: ' + r.status)
  }

  /**
   * The owner writing to someone from the admin panel (admin-core.mjs): in that person's support
   * conversation, made if there is none, with the usual notification. Returns the conversation's id.
   */
  async function writeAsSupport(agent, uid, text) {
    const body = str(text, SUPPORT_MAX_TEXT)
    const conv = body && agent !== uid ? await supportConv(uid, agent) : null
    if (!conv) return ''
    await insertMsg(conv, await membersOf(conv.id), agent, { kind: 'text', body, data: {} })
    return conv.id
  }

  async function msgOf(id) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return null
    return rows(await sbJson(`/rest/v1/chat_messages?id=eq.${enc(id)}&select=*`))[0] || null
  }
  async function patchMsg(id, patch) {
    const r = await sbJson(`/rest/v1/chat_messages?id=eq.${enc(id)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) })
    return rows(r)[0] ? outMsg(rows(r)[0]) : null
  }

  // Reminders an hour before an accepted session: once each (the `reminded` flag is claimed).
  async function tick() {
    const t = now()
    const due = rows(await sbJson(`/rest/v1/chat_messages?kind=eq.proposal&reminded=is.false&data->>status=eq.accepted&at=lte.${enc(iso(t + REMIND_BEFORE_MS))}&at=gte.${enc(iso(t - 10 * 60 * 1000))}&select=*`))
    if (!due.length) return 0
    const all = await users()
    const name = id => nameOf(all.find(u => u.id === id))
    let sent = 0
    for (const m of due) {
      const claim = await sbJson(`/rest/v1/chat_messages?id=eq.${enc(m.id)}&reminded=is.false`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ reminded: true }) })
      if (!rows(claim).length) continue
      const going = [m.uid, ...(m.data?.yes || [])]
      for (const uid of going) {
        const others = going.filter(x => x !== uid).map(name).join(', ')
        try { sent += await notify(uid, { ...remindPush(await langOf(uid), { title: m.data?.title, time: m.data?.time, with: others }), url: `#/chat/${m.conv_id}` }) }
        catch (e) { console.error('chat reminder failed', e?.message) }
      }
    }
    return sent
  }

  const routes = {
    // The conversations I am in, newest first, each with its members, last message and unread count.
    // "Contact support": the request goes to the support account as a message (the
    // conversation is made the first time), and is kept in support_requests for the admin space.
    'POST /api/support': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const topic = SUPPORT_TOPICS.includes(body.topic) ? body.topic : ''
      const text = str(body.body, SUPPORT_MAX_TEXT)
      if (!topic || !text) return json(400, { error: 'topic and message required', code: 'missing' })
      const agent = await supportUid()
      if (!agent) return json(503, { error: 'no support account', code: 'no-support' })
      if (agent === s.user.id) return json(400, { error: 'this is the support account', code: 'self' })
      const since = new Date(now() - 24 * 3600 * 1000).toISOString()
      const recent = rows(await sbJson(`/rest/v1/support_requests?uid=eq.${enc(s.user.id)}&created_at=gt.${enc(since)}&select=id&limit=${SUPPORT_PER_DAY}`))
      if (recent.length >= SUPPORT_PER_DAY) return json(429, { error: 'too many requests today', code: 'too-many' })
      const info = cleanSupportInfo(body.info)
      const conv = await supportConv(s.user.id, agent)
      if (!conv) return json(500, { error: 'server error' })
      const msg = await insertMsg(conv, await membersOf(conv.id), s.user.id, { kind: 'text', body: text, data: { support: { topic, info } } })
      const r = await sbJson('/rest/v1/support_requests', {
        method: 'POST',
        body: JSON.stringify({ uid: s.user.id, conv_id: conv.id, msg_id: msg.id, topic, body: text, info })
      })
      if (!r.ok) console.error('support request not kept', r.status)
      return json(200, { c: conv.id, message: msg })
    },

    'GET /api/chat': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const me = s.user.id
      const mine = rows(await sbJson(`/rest/v1/chat_members?uid=eq.${enc(me)}&select=conv_id,read_at`))
      if (!mine.length) return json(200, { convs: [] })
      const ids = mine.map(m => m.conv_id)
      const inIds = `in.(${ids.map(enc).join(',')})`
      const convs = rows(await sbJson(`/rest/v1/chat_conversations?id=${inIds}&select=id,kind,name,last_at&order=last_at.desc`))
      const mems = rows(await sbJson(`/rest/v1/chat_members?conv_id=${inIds}&select=conv_id,uid`))
      const all = await users()
      const byId = new Map(all.map(u => [u.id, u]))
      const out = []
      const agent = convs.some(c => c.kind === 'support') ? await supportUid() : ''
      // The private chats with someone who is not my gymbro any more, and whether I still follow them.
      const peerOf = c => (c.kind === 'dm' ? mems.find(m => m.conv_id === c.id && m.uid !== me)?.uid : '')
      const friends = new Set(convs.some(c => c.kind === 'dm') ? await friendIds(me) : [])
      const lost = convs.map(peerOf).filter(id => id && !friends.has(id))
      const rel = new Map(lost.length ? rows(await sbJson(`/rest/v1/follows?follower=eq.${enc(me)}&followee=in.(${lost.map(enc).join(',')})&select=followee,status`)).map(f => [f.followee, f.status]) : [])
      // Each person's picture (profile-core.mjs): a preset's id or the photo's version.
      const avs = avatarsOf ? await avatarsOf(mems.filter(m => m.uid !== me).map(m => m.uid)).catch(() => new Map()) : new Map()
      for (const c of convs) {
        const readAt = mine.find(m => m.conv_id === c.id)?.read_at || '1970-01-01T00:00:00Z'
        const last = rows(await sbJson(`/rest/v1/chat_messages?conv_id=eq.${enc(c.id)}&select=*&order=created_at.desc&limit=1`))[0]
        const unread = rows(await sbJson(`/rest/v1/chat_messages?conv_id=eq.${enc(c.id)}&uid=neq.${enc(me)}&created_at=gt.${enc(readAt)}&select=id&limit=99`)).length
        out.push({
          id: c.id, kind: c.kind, name: c.name || '', at: c.last_at, unread,
          // In a support conversation: whether I am the one answering it.
          ...(c.kind === 'support' ? { agent: !!agent && agent === me } : {}),
          ...(lost.includes(peerOf(c)) ? { shut: true, rel: rel.get(peerOf(c)) || '' } : {}),
          members: mems.filter(m => m.conv_id === c.id && m.uid !== me).map(m => {
            const av = avOf ? avOf(avs.get(m.uid)) : undefined
            const u = byId.get(m.uid)
            return { id: m.uid, name: nameOf(u), ...(av != null ? { av } : {}), ...(u?.handle ? { profile: true } : {}) }
          }),
          last: last ? outMsg(last) : null
        })
      }
      return json(200, { convs: out })
    },

    // The one conversation with a gymbro, made the first time.
    'POST /api/chat/dm': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const to = (await readBody(req)).to
      if (typeof to !== 'string' || !(await friendIds(s.user.id)).includes(to)) return json(404, { error: 'not a gymbro', code: 'not-found' })
      const conv = await dmWith(s.user.id, to)
      return conv ? json(200, { id: conv.id }) : json(500, { error: 'server error' })
    },

    // A named group of my gymbros.
    'POST /api/chat/group': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const name = str(body.name, 40)
      const friends = await friendIds(s.user.id)
      const picked = [...new Set(Array.isArray(body.members) ? body.members : [])].filter(id => friends.includes(id))
      if (!name) return json(400, { error: 'name required', code: 'missing' })
      if (picked.length < 2) return json(400, { error: 'pick at least two gymbros', code: 'too-few' })
      if (picked.length + 1 > MAX_GROUP) return json(400, { error: 'group too big', code: 'too-many' })
      const conv = await createConv({ kind: 'group', name, created_by: s.user.id }, [s.user.id, ...picked])
      return conv ? json(200, { id: conv.id }) : json(500, { error: 'server error' })
    },

    'POST /api/chat/leave': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const c = (await readBody(req)).c
      const conv = await convOf(c)
      if (!conv || conv.kind !== 'group' || !(await mustBeMember(c, s.user.id))) return json(404, { error: 'not found', code: 'not-found' })
      await sbJson(`/rest/v1/chat_members?conv_id=eq.${enc(c)}&uid=eq.${enc(s.user.id)}`, { method: 'DELETE' })
      return json(200, { ok: true })
    },

    // A page of messages, oldest first; `before` (an ISO time) pages back.
    'GET /api/chat/messages': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const q = new URL(req.url).searchParams
      const c = q.get('c') || ''
      if (!(await mustBeMember(c, s.user.id))) return json(404, { error: 'not found', code: 'not-found' })
      const before = Date.parse(q.get('before') || '')
      const filter = Number.isFinite(before) ? `&created_at=lt.${enc(iso(before))}` : ''
      const list = rows(await sbJson(`/rest/v1/chat_messages?conv_id=eq.${enc(c)}${filter}&select=*&order=created_at.desc&limit=${PAGE + 1}`))
      const more = list.length > PAGE
      return json(200, { messages: list.slice(0, PAGE).reverse().map(outMsg), more })
    },

    'POST /api/chat/send': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const members = await mustBeMember(body.c, s.user.id)
      if (!members) return json(404, { error: 'not found', code: 'not-found' })
      const conv = await convOf(body.c)
      if (await shut(conv, members, s.user.id)) return json(403, SHUT)
      const kind = ['text', 'perf', 'proposal'].includes(body.kind) ? body.kind : 'text'
      let msg
      if (kind === 'text') {
        const text = str(body.body, MAX_TEXT)
        if (!text) return json(400, { error: 'empty', code: 'missing' })
        msg = { kind, body: text }
      } else if (kind === 'perf') {
        const perf = cleanPerf(body.data)
        if (!perf) return json(400, { error: 'bad perf', code: 'missing' })
        msg = { kind, body: str(body.body, 300), data: perf }
      } else {
        const p = cleanProposal(body)
        if (!p) return json(400, { error: 'bad proposal', code: 'missing' })
        // A battle is between two: in a group the session is simply together.
        if (conv.kind !== 'dm') delete p.data.battle
        msg = { kind, body: str(body.body, 300), data: p.data, at: p.at }
      }
      return json(200, { message: await insertMsg(conv, members, s.user.id, msg) })
    },

    // One reaction per person and message; the same emoji again takes it back.
    'POST /api/chat/react': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const m = await msgOf(body.id)
      const members = m && (await mustBeMember(m.conv_id, s.user.id))
      if (!m || !members) return json(404, { error: 'not found', code: 'not-found' })
      if (await shut(await convOf(m.conv_id), members, s.user.id)) return json(403, SHUT)
      if (!REACTIONS.includes(body.emoji)) return json(400, { error: 'unknown reaction', code: 'missing' })
      const reactions = { ...(m.reactions || {}) }
      if (reactions[s.user.id] === body.emoji) delete reactions[s.user.id]
      else reactions[s.user.id] = body.emoji
      return json(200, { message: await patchMsg(m.id, { reactions }) })
    },

    // An answer to a session proposal: accept, decline, or another time (a new proposal).
    'POST /api/chat/answer': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const me = s.user.id
      const m = await msgOf(body.id)
      const members = m && (await mustBeMember(m.conv_id, me))
      if (!m || m.kind !== 'proposal' || !members) return json(404, { error: 'not found', code: 'not-found' })
      if (m.uid === me) return json(400, { error: 'your own proposal', code: 'own' })
      const conv = await convOf(m.conv_id)
      if (await shut(conv, members, me)) return json(403, SHUT)
      const d = { ...m.data, yes: (m.data?.yes || []).filter(x => x !== me), no: (m.data?.no || []).filter(x => x !== me) }
      if (d.status === 'countered' || d.status === 'cancelled') return json(409, { error: 'closed', code: 'closed' })
      const others = members.filter(x => x.uid !== m.uid).length
      if (body.action === 'accept') { d.yes.push(me); d.status = 'accepted' }
      else if (body.action === 'decline') { d.no.push(me); d.status = d.yes.length ? 'accepted' : d.no.length >= others ? 'declined' : 'open' }
      else if (body.action === 'counter') {
        // The new time comes with the instant (the day may stay), never the old time beside a new instant.
        const p = cleanProposal({ at: body.at, data: { date: body.data?.date || m.data?.date, time: body.data?.time, plan: m.data?.plan, title: m.data?.title, battle: m.data?.battle } })
        if (!p) return json(400, { error: 'bad proposal', code: 'missing' })
        const next = await insertMsg(conv, members, me, { kind: 'proposal', body: '', data: { ...p.data, prev: m.id }, at: p.at })
        d.status = 'countered'; d.next = next.id
        const old = await patchMsg(m.id, { data: d })
        return json(200, { message: old, next })
      } else return json(400, { error: 'unknown action', code: 'missing' })
      return json(200, { message: await patchMsg(m.id, { data: d }) })
    },

    // The sender takes their proposal back.
    'POST /api/chat/cancel': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const m = await msgOf((await readBody(req)).id)
      if (!m || m.kind !== 'proposal' || m.uid !== s.user.id) return json(404, { error: 'not found', code: 'not-found' })
      return json(200, { message: await patchMsg(m.id, { data: { ...m.data, status: 'cancelled' } }) })
    },

    // The shared draft: anyone in the conversation changes the exercises until the session is
    // done. `rev` is the version the change was made on; an older one gets 409 and the current one.
    'POST /api/chat/plan': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const m = await msgOf(body.id)
      const members = m && (await mustBeMember(m.conv_id, s.user.id))
      if (!m || m.kind !== 'proposal' || !members) return json(404, { error: 'not found', code: 'not-found' })
      if (await shut(await convOf(m.conv_id), members, s.user.id)) return json(403, SHUT)
      const d = m.data || {}
      if (!['open', 'accepted'].includes(d.status) || Object.keys(d.results || {}).length) return json(409, { error: 'closed', code: 'closed', message: outMsg(m) })
      if (Number(body.rev) !== (d.rev || 0)) return json(409, { error: 'changed meanwhile', code: 'stale', message: outMsg(m) })
      return json(200, { message: await patchMsg(m.id, { data: { ...d, plan: cleanPlan(body.plan), rev: (d.rev || 0) + 1, by: s.user.id } }) })
    },

    // My result of a session together, once I finish it: the battle is decided when both are in.
    'POST /api/chat/result': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      const me = s.user.id
      const m = await msgOf(body.id)
      const members = m && (await mustBeMember(m.conv_id, me))
      if (!m || m.kind !== 'proposal' || !members) return json(404, { error: 'not found', code: 'not-found' })
      if (await shut(await convOf(m.conv_id), members, me)) return json(403, SHUT)
      const d = m.data || {}
      if (d.status !== 'accepted' || !(m.uid === me || (d.yes || []).includes(me))) return json(409, { error: 'not a session of yours', code: 'closed' })
      const r = cleanResult(body.result)
      if (!r) return json(400, { error: 'bad result', code: 'missing' })
      const results = { ...(d.results || {}), [me]: { ...r, at: iso(now()) } }
      const out = await patchMsg(m.id, { data: { ...d, results } })
      // A battle: once everyone in it has finished, each one is told the result is there.
      const people = [m.uid, ...(d.yes || [])]
      if (d.battle && people.every(u => results[u])) {
        for (const u of people) {
          try { await notify(u, { ...battlePush(await langOf(u), d.title), url: `#/chat/${m.conv_id}` }) } catch (e) { console.error('battle push failed', e?.message) }
        }
      }
      return json(200, { message: out })
    },

    // Read up to now; `on` while the conversation is on screen (no push then), off when it leaves.
    'POST /api/chat/seen': async (req, s, { json, readBody }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const body = await readBody(req)
      if (!(await mustBeMember(body.c, s.user.id))) return json(404, { error: 'not found', code: 'not-found' })
      const at = iso(now())
      await sbJson(`/rest/v1/chat_members?conv_id=eq.${enc(body.c)}&uid=eq.${enc(s.user.id)}`, {
        method: 'PATCH', body: JSON.stringify({ read_at: at, seen_at: body.on === false ? null : at })
      })
      return json(200, { ok: true })
    },

    // Accepted sessions I take part in, from today on: the app puts them in my plan.
    'GET /api/chat/sessions': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const me = s.user.id
      const mine = rows(await sbJson(`/rest/v1/chat_members?uid=eq.${enc(me)}&select=conv_id`)).map(m => m.conv_id)
      if (!mine.length) return json(200, { sessions: [] })
      const since = iso(now() - 12 * 60 * 60 * 1000)
      const list = rows(await sbJson(`/rest/v1/chat_messages?conv_id=in.(${mine.map(enc).join(',')})&kind=eq.proposal&data->>status=eq.accepted&at=gte.${enc(since)}&select=*&order=at.asc&limit=50`))
      const all = await users()
      const name = id => nameOf(all.find(u => u.id === id))
      const sessions = list.filter(m => m.uid === me || (m.data?.yes || []).includes(me)).map(m => {
        const going = [m.uid, ...(m.data?.yes || [])].filter(x => x !== me)
        return { id: m.id, c: m.conv_id, at: m.at, date: m.data.date, time: m.data.time, title: m.data.title || '', plan: cleanPlan(m.data.plan), with: going.map(id => ({ id, name: name(id) })), ...(m.data.battle ? { battle: m.data.battle } : {}), done: Object.keys(m.data.results || {}) }
      })
      return json(200, { sessions })
    },

    // The history of a duo: every planned session both of us finished, newest first, each one's
    // result side by side. Only conversations we are both in; nothing of theirs outside them.
    'GET /api/chat/duo': async (req, s, { json }) => {
      if (!s.user) return json(401, { error: 'not signed in' })
      const me = s.user.id
      const them = new URL(req.url, 'http://x').searchParams.get('with') || ''
      if (!them || them === me) return json(400, { error: 'who with?', code: 'missing' })
      const convs = async u => rows(await sbJson(`/rest/v1/chat_members?uid=eq.${enc(u)}&select=conv_id`)).map(m => m.conv_id)
      const mine = await convs(me)
      const theirs = new Set(await convs(them))
      const both = mine.filter(c => theirs.has(c))
      const all = await users()
      const who = all.find(u => u.id === them)
      if (!who) return json(404, { error: 'not found', code: 'not-found' })
      if (!both.length) return json(200, { name: nameOf(who), sessions: [] })
      const list = rows(await sbJson(`/rest/v1/chat_messages?conv_id=in.(${both.map(enc).join(',')})&kind=eq.proposal&data->>status=eq.accepted&select=*&order=at.desc&limit=200`))
      const sessions = list.filter(m => m.data?.results?.[me] && m.data?.results?.[them]).map(m => ({
        id: m.id, c: m.conv_id, date: m.data.date, time: m.data.time, title: m.data.title || '',
        ...(m.data.battle ? { battle: m.data.battle } : {}),
        me: m.data.results[me], them: m.data.results[them]
      }))
      return json(200, { name: nameOf(who), sessions })
    }
  }

  return { routes, tick, postLive, postReport, writeAsSupport }
}
