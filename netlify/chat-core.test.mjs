// node --test chat-core.test.mjs   (a tiny PostgREST in memory: no network, no keys)
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeChat, dmKey, cleanPerf, cleanProposal, chatPush, remindPush, REMIND_BEFORE_MS } from './chat-core.mjs'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'
const X = '00000000-0000-4000-8000-0000000000ff'
const S = '00000000-0000-4000-8000-0000000000ee'
const USERS = [
  { id: A, user_metadata: { name: 'Ahmed' } },
  { id: B, user_metadata: { name: 'Karim' } },
  { id: C, user_metadata: { name: 'Yanis' } },
  { id: X, user_metadata: { name: 'Stranger' } },
  { id: S, email: 'Support@Example.com', user_metadata: { name: 'Ahmed support' } }
]
// A, B and C are gymbros of each other; X is nobody's.
const FRIENDS = { [A]: [B, C], [B]: [A, C], [C]: [A, B], [X]: [] }

function fakeRest() {
  const tables = { follows: [], chat_conversations: [], chat_members: [], chat_messages: [], support_requests: [] }
  let seq = 0
  let clock = Date.parse('2026-12-18T10:00:00Z')
  const tick = () => new Date(clock += 1000).toISOString()
  const uuid = () => `10000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
  const val = (row, col) => {
    const m = col.match(/^(\w+)->>(\w+)$/)
    return m ? row[m[1]]?.[m[2]] : row[col]
  }
  const test1 = (row, col, op, v) => {
    const x = val(row, col)
    const s = x == null ? null : String(x)
    if (op === 'eq') return s === v
    if (op === 'neq') return s !== v
    if (op === 'gt') return s != null && s > v
    if (op === 'gte') return s != null && s >= v
    if (op === 'lt') return s != null && s < v
    if (op === 'lte') return s != null && s <= v
    if (op === 'is') return v === 'null' ? x == null : v === 'false' ? x === false : v === 'true' ? x === true : false
    if (op === 'in') return v.replace(/^\(|\)$/g, '').split(',').includes(s)
    throw new Error('op ' + op)
  }
  const matches = (row, params) => params.every(([k, raw]) => {
    if (['select', 'order', 'limit'].includes(k)) return true
    const [op, ...v] = raw.split('.')
    return test1(row, k, op, v.join('.'))
  })
  const defaults = {
    chat_conversations: () => ({ id: uuid(), name: null, dm_key: null, created_at: tick(), last_at: tick() }),
    chat_members: () => ({ joined_at: tick(), read_at: tick(), seen_at: null }),
    chat_messages: () => ({ id: uuid(), body: '', data: {}, reactions: {}, at: null, reminded: false, created_at: tick() }),
    support_requests: () => ({ id: uuid(), status: 'open', created_at: tick() })
  }
  async function sbJson(path, init = {}) {
    const u = new URL('http://x' + path)
    const t = u.pathname.replace('/rest/v1/', '')
    const params = [...u.searchParams]
    const method = init.method || 'GET'
    const prefer = init.headers?.Prefer || ''
    if (method === 'GET') {
      let out = tables[t].filter(r => matches(r, params))
      const order = u.searchParams.get('order')
      if (order) { const [c, dir] = order.split('.'); out.sort((p, q) => (String(p[c]) < String(q[c]) ? -1 : 1) * (dir === 'desc' ? -1 : 1)) }
      const limit = +u.searchParams.get('limit'); if (limit) out = out.slice(0, limit)
      return { ok: true, status: 200, body: out.map(r => structuredClone(r)) }
    }
    if (method === 'POST') {
      const list = [].concat(JSON.parse(init.body))
      const made = []
      for (const row of list) {
        const full = { ...defaults[t](), ...row }
        if (t === 'chat_conversations' && full.dm_key && tables[t].some(r => r.dm_key === full.dm_key)) return { ok: false, status: 409, body: {} }
        if (t === 'chat_members' && tables[t].some(r => r.conv_id === full.conv_id && r.uid === full.uid)) { if (prefer.includes('ignore')) continue; return { ok: false, status: 409, body: {} } }
        tables[t].push(full); made.push(structuredClone(full))
      }
      return { ok: true, status: 201, body: prefer.includes('representation') ? made : [] }
    }
    if (method === 'PATCH') {
      const hit = tables[t].filter(r => matches(r, params))
      hit.forEach(r => Object.assign(r, JSON.parse(init.body)))
      return { ok: true, status: 200, body: hit.map(r => structuredClone(r)) }
    }
    if (method === 'DELETE') {
      tables[t] = tables[t].filter(r => !matches(r, params))
      return { ok: true, status: 200, body: [] }
    }
  }
  return { tables, sbJson }
}

const json = (status, body) => ({ status, body })
const call = (chat, key, uid, body = {}, url = 'http://x/api') => chat.routes[key]({ url }, { user: uid ? { id: uid } : null }, { json, readBody: async () => body })

function setup(nowMs = Date.parse('2026-12-18T10:00:00Z'), supportEmail = '', more = {}) {
  const rest = fakeRest()
  const pushes = []
  let now = nowMs
  const chat = makeChat({
    sbJson: rest.sbJson, users: async () => USERS, friendIds: async uid => FRIENDS[uid] || [],
    now: () => now, notify: async (uid, p) => { pushes.push({ uid, ...p }); return 1 }, langOf: async uid => (uid === B ? 'fr' : 'en'), supportEmail, ...more
  })
  return { ...rest, chat, pushes, setNow: t => { now = t } }
}

test('helpers: one key per pair, small perfs, proposals need a day, a time and an instant', () => {
  assert.equal(dmKey(B, A), dmKey(A, B))
  assert.equal(cleanPerf({ title: '' }), null)
  assert.deepEqual(cleanPerf({ title: ' Bench 120 kg ', sub: 'PR', lines: ['1 × 120', ''], pr: true, x: 1 }), { title: 'Bench 120 kg', sub: 'PR', lines: ['1 × 120'], pr: true })
  assert.equal(cleanProposal({ at: 'nope', data: { date: '2026-12-19', time: '18:00' } }), null)
  const p = cleanProposal({ at: '2026-12-19T17:00:00Z', data: { date: '2026-12-19', time: '18:00', title: 'Lower 2', plan: [{ id: '0251', sets: 4 }] } })
  assert.equal(p.at, '2026-12-19T17:00:00.000Z')
  assert.deepEqual(p.data, { date: '2026-12-19', time: '18:00', title: 'Lower 2', plan: [{ id: '0251', sets: 4 }], status: 'open', yes: [], no: [], rev: 0 })
  assert.match(chatPush('fr', { from: 'Ahmed', kind: 'proposal', data: { title: 'Lower 2', date: '2026-12-19', time: '18:00' } }).body, /^Propose une séance : Lower 2/)
  assert.equal(chatPush('en', { from: 'Ahmed', group: 'Team', kind: 'text', body: 'yo' }).title, 'Ahmed · Team')
  assert.match(remindPush('fr', { title: 'Lower 2', time: '18:00', with: 'Karim' }).title, /^Séance à 18:00 avec Karim/)
})

test('a private chat only with a gymbro, made once, and nobody else can read it', async () => {
  const { chat, tables } = setup()
  assert.equal((await call(chat, 'POST /api/chat/dm', A, { to: X })).status, 404)
  const one = await call(chat, 'POST /api/chat/dm', A, { to: B })
  assert.equal(one.status, 200)
  assert.equal((await call(chat, 'POST /api/chat/dm', B, { to: A })).body.id, one.body.id)
  assert.equal(tables.chat_conversations.length, 1)
  assert.equal(tables.chat_members.length, 2)
  assert.equal((await call(chat, 'GET /api/chat/messages', X, {}, 'http://x/api/chat/messages?c=' + one.body.id)).status, 404)
  assert.equal((await call(chat, 'POST /api/chat/send', X, { c: one.body.id, body: 'hi' })).status, 404)
})

test('messages: sent, listed in order, unread counted, pushed unless the chat is on screen', async () => {
  const { chat, pushes } = setup()
  const c = (await call(chat, 'POST /api/chat/dm', A, { to: B })).body.id
  assert.equal((await call(chat, 'POST /api/chat/send', A, { c, body: '   ' })).status, 400)
  const m1 = await call(chat, 'POST /api/chat/send', A, { c, body: 'Séance ce soir ?' })
  assert.equal(m1.status, 200)
  assert.equal(m1.body.message.body, 'Séance ce soir ?')
  assert.deepEqual(pushes.map(p => [p.uid, p.title, p.body, p.url]), [[B, 'Ahmed', 'Séance ce soir ?', `#/chat/${c}`]])
  // Karim opens the chat: read, and on screen, so the next message does not buzz his phone.
  const list = await call(chat, 'GET /api/chat', B)
  assert.equal(list.body.convs[0].unread, 1)
  assert.deepEqual(list.body.convs[0].members, [{ id: A, name: 'Ahmed' }])
  await call(chat, 'POST /api/chat/seen', B, { c })
  await call(chat, 'POST /api/chat/send', A, { c, body: '18 h ?' })
  assert.equal(pushes.length, 1)
  const page = await call(chat, 'GET /api/chat/messages', B, {}, 'http://x/api/chat/messages?c=' + c)
  assert.deepEqual(page.body.messages.map(m => m.body), ['Séance ce soir ?', '18 h ?'])
  assert.equal(page.body.more, false)
})

test('groups: named, gymbros only, at least two others; leaving works', async () => {
  const { chat } = setup()
  assert.equal((await call(chat, 'POST /api/chat/group', A, { name: 'Team', members: [B] })).body.code, 'too-few')
  assert.equal((await call(chat, 'POST /api/chat/group', A, { name: '', members: [B, C] })).body.code, 'missing')
  const g = await call(chat, 'POST /api/chat/group', A, { name: 'Team salle', members: [B, C, X] })
  assert.equal(g.status, 200)
  const list = (await call(chat, 'GET /api/chat', C)).body.convs
  assert.equal(list[0].name, 'Team salle')
  assert.deepEqual(list[0].members.map(m => m.name).sort(), ['Ahmed', 'Karim'])
  assert.equal((await call(chat, 'GET /api/chat', X)).body.convs.length, 0)
  assert.equal((await call(chat, 'POST /api/chat/leave', C, { c: g.body.id })).status, 200)
  assert.equal((await call(chat, 'GET /api/chat', C)).body.convs.length, 0)
})

test('reactions: one per person, the same one again takes it back', async () => {
  const { chat } = setup()
  const c = (await call(chat, 'POST /api/chat/dm', A, { to: B })).body.id
  const id = (await call(chat, 'POST /api/chat/send', A, { c, body: 'PR !' })).body.message.id
  assert.equal((await call(chat, 'POST /api/chat/react', B, { id, emoji: '🍕' })).status, 400)
  assert.deepEqual((await call(chat, 'POST /api/chat/react', B, { id, emoji: '🔥' })).body.message.reactions, { [B]: '🔥' })
  assert.deepEqual((await call(chat, 'POST /api/chat/react', B, { id, emoji: '💪' })).body.message.reactions, { [B]: '💪' })
  assert.deepEqual((await call(chat, 'POST /api/chat/react', B, { id, emoji: '💪' })).body.message.reactions, {})
})

test('proposals: accept, or another time, then the plan of both and a reminder an hour before', async () => {
  const { chat, pushes, setNow, tables } = setup(Date.parse('2026-12-18T10:00:00Z'))
  const c = (await call(chat, 'POST /api/chat/dm', A, { to: B })).body.id
  const prop = { c, kind: 'proposal', at: '2026-12-18T17:00:00Z', data: { date: '2026-12-18', time: '18:00', title: 'Lower 2', plan: [{ id: '0251', sets: 3 }] } }
  const sent = (await call(chat, 'POST /api/chat/send', A, prop)).body.message
  assert.equal(sent.data.status, 'open')
  assert.equal((await call(chat, 'POST /api/chat/answer', A, { id: sent.id, action: 'accept' })).body.code, 'own')
  // Karim asks for 19:00 instead; the first one is closed, the new one is his.
  const counter = await call(chat, 'POST /api/chat/answer', B, { id: sent.id, action: 'counter', at: '2026-12-18T18:00:00Z', data: { time: '19:00' } })
  assert.equal(counter.body.message.data.status, 'countered')
  assert.equal(counter.body.next.uid, B)
  assert.equal(counter.body.next.data.time, '19:00')
  assert.equal(counter.body.next.data.title, 'Lower 2')
  assert.equal((await call(chat, 'POST /api/chat/answer', B, { id: sent.id, action: 'accept' })).status, 409)
  // Ahmed accepts Karim's time: both have it in their sessions.
  const ok = await call(chat, 'POST /api/chat/answer', A, { id: counter.body.next.id, action: 'accept' })
  assert.equal(ok.body.message.data.status, 'accepted')
  const mine = (await call(chat, 'GET /api/chat/sessions', A)).body.sessions
  assert.deepEqual(mine.map(s => [s.time, s.title, s.with[0].name]), [['19:00', 'Lower 2', 'Karim']])
  assert.deepEqual((await call(chat, 'GET /api/chat/sessions', B)).body.sessions.map(s => s.with[0].name), ['Ahmed'])
  // The tick: nothing two hours before, both reminded within the hour, and only once.
  pushes.length = 0
  setNow(Date.parse('2026-12-18T16:00:00Z'))
  assert.equal(await chat.tick(), 0)
  setNow(Date.parse('2026-12-18T18:00:00Z') - REMIND_BEFORE_MS + 60 * 1000)
  assert.equal(await chat.tick(), 2)
  assert.deepEqual(pushes.map(p => [p.uid, p.title]).sort(), [[A, 'Workout at 19:00 with Karim'], [B, 'Séance à 19:00 avec Ahmed']].sort())
  assert.equal(await chat.tick(), 0)
  assert.equal(tables.chat_messages.filter(m => m.reminded).length, 1)
})

test('proposals in a group: accepted once one says yes; declined only when everyone did; the sender can cancel', async () => {
  const { chat } = setup()
  const c = (await call(chat, 'POST /api/chat/group', A, { name: 'Team', members: [B, C] })).body.id
  const prop = { c, kind: 'proposal', at: '2026-12-19T17:00:00Z', data: { date: '2026-12-19', time: '18:00', title: 'Upper 1', plan: [] } }
  const id = (await call(chat, 'POST /api/chat/send', A, prop)).body.message.id
  assert.equal((await call(chat, 'POST /api/chat/answer', B, { id, action: 'decline' })).body.message.data.status, 'open')
  assert.equal((await call(chat, 'POST /api/chat/answer', C, { id, action: 'decline' })).body.message.data.status, 'declined')
  const id2 = (await call(chat, 'POST /api/chat/send', A, prop)).body.message.id
  assert.equal((await call(chat, 'POST /api/chat/answer', C, { id: id2, action: 'accept' })).body.message.data.status, 'accepted')
  assert.deepEqual((await call(chat, 'GET /api/chat/sessions', C)).body.sessions.map(s => s.with.map(w => w.name)), [['Ahmed']])
  assert.deepEqual((await call(chat, 'GET /api/chat/sessions', B)).body.sessions, [])
  assert.equal((await call(chat, 'POST /api/chat/cancel', B, { id: id2 })).status, 404)
  assert.equal((await call(chat, 'POST /api/chat/cancel', A, { id: id2 })).body.message.data.status, 'cancelled')
})

test('a shared draft: both change the exercises, an older version is refused; battle between two only; results', async () => {
  const { chat, pushes } = setup()
  const c = (await call(chat, 'POST /api/chat/dm', A, { to: B })).body.id
  const prop = { c, kind: 'proposal', at: '2026-12-19T17:00:00Z', data: { date: '2026-12-19', time: '18:00', title: 'Duo', plan: [], battle: { rule: 'both' } } }
  const sent = (await call(chat, 'POST /api/chat/send', A, prop)).body.message
  assert.deepEqual(sent.data.battle, { rule: 'both' })
  assert.equal(sent.data.rev, 0)
  // Karim adds the bench, then Ahmed, who had not seen it yet, is told to start again from it.
  const b1 = await call(chat, 'POST /api/chat/plan', B, { id: sent.id, rev: 0, plan: [{ id: '0025', sets: 4, reps: 8 }] })
  assert.equal(b1.body.message.data.rev, 1)
  const stale = await call(chat, 'POST /api/chat/plan', A, { id: sent.id, rev: 0, plan: [{ id: '0251', sets: 3 }] })
  assert.equal(stale.status, 409)
  assert.equal(stale.body.code, 'stale')
  assert.deepEqual(stale.body.message.data.plan, [{ id: '0025', sets: 4, reps: 8 }])
  const a1 = await call(chat, 'POST /api/chat/plan', A, { id: sent.id, rev: 1, plan: [{ id: '0025', sets: 4, reps: 8 }, { id: '0251', sets: 3 }] })
  assert.equal(a1.body.message.data.plan.length, 2)
  assert.equal((await call(chat, 'POST /api/chat/plan', X, { id: sent.id, rev: 2, plan: [] })).status, 404)
  // Another time keeps the plan as edited and the battle.
  const next = (await call(chat, 'POST /api/chat/answer', B, { id: sent.id, action: 'counter', at: '2026-12-19T18:00:00Z', data: { time: '19:00' } })).body.next
  assert.equal(next.data.plan.length, 2)
  assert.deepEqual(next.data.battle, { rule: 'both' })
  // No result before it is accepted; then each sends theirs, and the plan is frozen.
  const res = { ex: [{ id: '0025', w: 100, r: 8, vol: 3000, sets: 4 }], vol: 3000, sets: 4, unit: 'kg' }
  assert.equal((await call(chat, 'POST /api/chat/result', A, { id: next.id, result: res })).status, 409)
  await call(chat, 'POST /api/chat/answer', A, { id: next.id, action: 'accept' })
  const sessions = (await call(chat, 'GET /api/chat/sessions', A)).body.sessions
  assert.deepEqual(sessions[0].battle, { rule: 'both' })
  const r1 = await call(chat, 'POST /api/chat/result', A, { id: next.id, result: res })
  assert.equal(r1.body.message.data.results[A].vol, 3000)
  const r2 = await call(chat, 'POST /api/chat/result', B, { id: next.id, result: { ...res, vol: -5, ex: [{ id: '0025', w: 'x', r: 9 }] } })
  assert.deepEqual(r2.body.message.data.results[B].ex, [{ id: '0025', w: 0, r: 9, vol: 0, sets: 0 }])
  assert.equal(r2.body.message.data.results[B].vol, 0)
  assert.deepEqual(pushes.filter(p => p.tag === 'gymtrack-battle').map(p => p.uid).sort(), [A, B].sort())
  assert.equal((await call(chat, 'POST /api/chat/plan', A, { id: next.id, rev: next.data.rev, plan: [] })).body.code, 'closed')
  // In a group, a suggestion is never a battle.
  const g = (await call(chat, 'POST /api/chat/group', A, { name: 'Team', members: [B, C] })).body.id
  const gm = (await call(chat, 'POST /api/chat/send', A, { ...prop, c: g })).body.message
  assert.equal(gm.data.battle, undefined)
})

test('the history of a duo: sessions both finished, newest first, records kept; nobody else sees it', async () => {
  const { chat } = setup()
  const c = (await call(chat, 'POST /api/chat/dm', A, { to: B })).body.id
  const res = (w, pr) => ({ ex: [{ id: '0025', w, r: 8, vol: w * 8, sets: 1, ...(pr ? { pr: true } : {}) }], vol: w * 8, sets: 1, unit: 'kg' })
  const plan = async (date, battle) => {
    const m = (await call(chat, 'POST /api/chat/send', A, { c, kind: 'proposal', at: `${date}T17:00:00Z`, data: { date, time: '18:00', title: 'Duo', plan: [], ...(battle ? { battle: { rule: 'max' } } : {}) } })).body.message
    await call(chat, 'POST /api/chat/answer', B, { id: m.id, action: 'accept' })
    return m.id
  }
  const p1 = await plan('2026-12-10', true)
  const p2 = await plan('2026-12-17', false)
  const p3 = await plan('2026-12-18', false)
  await call(chat, 'POST /api/chat/result', A, { id: p1, result: res(100) })
  await call(chat, 'POST /api/chat/result', B, { id: p1, result: res(90) })
  await call(chat, 'POST /api/chat/result', A, { id: p2, result: res(105, true) })
  await call(chat, 'POST /api/chat/result', B, { id: p2, result: res(95) })
  await call(chat, 'POST /api/chat/result', A, { id: p3, result: res(110) })   // Karim has not finished it
  const h = await call(chat, 'GET /api/chat/duo', A, {}, `http://x/api/chat/duo?with=${B}`)
  assert.equal(h.status, 200)
  assert.equal(h.body.name, 'Karim')
  assert.deepEqual(h.body.sessions.map(x => x.date), ['2026-12-17', '2026-12-10'])
  assert.equal(h.body.sessions[0].me.ex[0].pr, true)
  assert.equal(h.body.sessions[0].them.ex[0].w, 95)
  assert.deepEqual(h.body.sessions[1].battle, { rule: 'max' })
  // Karim sees the same sessions from his side; a stranger sees nothing of theirs.
  const hb = await call(chat, 'GET /api/chat/duo', B, {}, `http://x/api/chat/duo?with=${A}`)
  assert.equal(hb.body.sessions[0].me.ex[0].w, 95)
  assert.deepEqual((await call(chat, 'GET /api/chat/duo', X, {}, `http://x/api/chat/duo?with=${A}`)).body.sessions, [])
  assert.equal((await call(chat, 'GET /api/chat/duo', A, {}, 'http://x/api/chat/duo')).status, 400)
  assert.equal((await call(chat, 'GET /api/chat/duo', null, {}, `http://x/api/chat/duo?with=${B}`)).status, 401)
})

test('a session together asked from the workout: a message in the private chat (made if needed), no push of its own', async () => {
  const { chat, tables, pushes } = setup()
  const c = await chat.postLive(A, B, 'Lower 2', 1234, 'fr')
  assert.match(c, /^[0-9a-f-]{36}$/i)
  assert.equal(tables.chat_conversations.length, 1)
  assert.equal(pushes.length, 0)
  const page = await call(chat, 'GET /api/chat/messages', B, {}, 'http://x/api/chat/messages?c=' + c)
  assert.equal(page.body.messages.length, 1)
  const m = page.body.messages[0]
  assert.equal(m.uid, A)
  assert.equal(m.kind, 'text')
  assert.match(m.body, /Lower 2/)
  assert.deepEqual(m.data.live, { title: 'Lower 2', at: 1234 })
  // Unread for Karim, and the same conversation the next time.
  assert.equal((await call(chat, 'GET /api/chat', B)).body.convs[0].unread, 1)
  assert.equal(await chat.postLive(B, A, 'Upper 1', 5678, 'en'), c)
  assert.equal(tables.chat_conversations.length, 1)
})

test('support: a request goes to the support account as a message, one conversation per user, kept for the admin', async () => {
  const { chat, tables, pushes, setNow } = setup(Date.parse('2026-12-19T10:00:00Z'), 'support@example.com')
  assert.equal((await call(chat, 'POST /api/support', null, {})).status, 401)
  assert.equal((await call(chat, 'POST /api/support', B, { topic: 'nope', body: 'hi' })).status, 400)
  assert.equal((await call(chat, 'POST /api/support', B, { topic: 'bug', body: '   ' })).status, 400)
  const info = { version: '1.0', platform: 'iPhone', installed: true, junk: 'x', browser: 'y'.repeat(500) }
  const r = await call(chat, 'POST /api/support', B, { topic: 'bug', body: 'Le minuteur flotte', info })
  assert.equal(r.status, 200)
  const conv = tables.chat_conversations.find(c => c.id === r.body.c)
  assert.equal(conv.kind, 'support')
  assert.deepEqual(tables.chat_members.filter(m => m.conv_id === conv.id).map(m => m.uid).sort(), [B, S].sort())
  assert.equal(r.body.message.body, 'Le minuteur flotte')
  assert.equal(r.body.message.data.support.topic, 'bug')
  assert.deepEqual(Object.keys(r.body.message.data.support.info).sort(), ['browser', 'installed', 'platform', 'version'])
  assert.equal(r.body.message.data.support.info.browser.length, 200)
  // The support account gets a push that says it is support, and it is kept for the admin space.
  assert.deepEqual(pushes.map(p => [p.uid, p.title, p.url]), [[S, 'Karim · Support', `#/chat/${conv.id}`]])
  assert.equal(tables.support_requests.length, 1)
  assert.equal(tables.support_requests[0].topic, 'bug')
  assert.equal(tables.support_requests[0].msg_id, r.body.message.id)
  // A second request lands in the same conversation; each side sees who is answering.
  const r2 = await call(chat, 'POST /api/support', B, { topic: 'thanks', body: 'Merci !' })
  assert.equal(r2.body.c, conv.id)
  const mine = (await call(chat, 'GET /api/chat', B)).body.convs.find(c => c.id === conv.id)
  assert.equal(mine.agent, false)
  const theirs = (await call(chat, 'GET /api/chat', S)).body.convs.find(c => c.id === conv.id)
  assert.equal(theirs.agent, true)
  assert.deepEqual(theirs.members, [{ id: B, name: 'Karim' }])
  // Support answers like in any chat.
  assert.equal((await call(chat, 'POST /api/chat/send', S, { c: conv.id, body: 'Corrigé, merci' })).status, 200)
  // Five a day at most.
  for (let i = 0; i < 3; i++) await call(chat, 'POST /api/support', B, { topic: 'question', body: 'q' + i })
  assert.equal((await call(chat, 'POST /api/support', B, { topic: 'question', body: 'one more' })).status, 429)
  setNow(Date.parse('2026-12-21T10:00:00Z'))
})

test('support: nobody to answer without SUPPORT_EMAIL, and the support account cannot write to itself', async () => {
  const off = setup(Date.parse('2026-12-19T10:00:00Z'))
  const r = await call(off.chat, 'POST /api/support', B, { topic: 'idea', body: 'x' })
  assert.equal(r.status, 503)
  assert.equal(r.body.code, 'no-support')
  const on = setup(Date.parse('2026-12-19T10:00:00Z'), 'support@example.com')
  assert.equal((await call(on.chat, 'POST /api/support', S, { topic: 'idea', body: 'x' })).body.code, 'self')
})

test('a private chat is only to read once the two are not gymbros any more; a group goes on', async () => {
  let apart = false
  const { chat, tables } = setup(undefined, '', { friendIds: async uid => (FRIENDS[uid] || []).filter(x => !apart || ![A, B].includes(uid) || ![A, B].includes(x)) })
  const { id } = (await call(chat, 'POST /api/chat/dm', A, { to: B })).body
  assert.equal((await call(chat, 'POST /api/chat/send', A, { c: id, body: 'salut' })).status, 200)
  const asked = (await call(chat, 'POST /api/chat/send', A, { c: id, kind: 'proposal', at: '2026-12-20T18:00:00Z', data: { date: '2026-12-20', time: '18:00', title: 'Upper' } })).body.message
  assert.equal('shut' in (await call(chat, 'GET /api/chat', A)).body.convs[0], false)
  apart = true
  tables.follows.push({ follower: A, followee: B, status: 'ok' })
  // Each side is told, with what they are to the other: A still follows B, B stopped.
  const conv = async who => (({ shut, rel, last }) => [shut, rel, !!last])((await call(chat, 'GET /api/chat', who)).body.convs.find(c => c.id === id))
  assert.deepEqual([await conv(A), await conv(B)], [[true, 'ok', true], [true, '', true]])
  assert.equal((await call(chat, 'GET /api/chat/messages', B, {}, 'http://x/api?c=' + id)).body.messages.length, 2)
  assert.equal((await call(chat, 'POST /api/chat/send', B, { c: id, body: 'salut' })).body.code, 'not-gymbros')
  // Nor by answering, reacting or editing: each of those reaches the other too.
  for (const [route, body] of [['answer', { id: asked.id, action: 'counter', at: '2026-12-20T19:00:00Z', data: { time: '19:00' } }], ['answer', { id: asked.id, action: 'accept' }], ['react', { id: asked.id, emoji: '🔥' }], ['plan', { id: asked.id, rev: 0, plan: [] }], ['result', { id: asked.id, result: {} }]]) {
    assert.equal((await call(chat, 'POST /api/chat/' + route, B, body)).body.code, 'not-gymbros', route)
  }
  const g = (await call(chat, 'POST /api/chat/group', A, { name: 'Team', members: [B, C] })).body
  assert.equal(g.code, 'too-few')
  apart = false
  const { id: team } = (await call(chat, 'POST /api/chat/group', A, { name: 'Team', members: [B, C] })).body
  apart = true
  assert.equal((await call(chat, 'POST /api/chat/send', A, { c: team, body: 'salut' })).status, 200)
})

test('a report lands with support: a message to the account that answers, and a kept row', async () => {
  const { chat, tables } = setup(undefined, 'support@example.com')
  await chat.postReport({ uid: A, text: 'Report (spam): @yanis', info: { target: B } })
  assert.deepEqual(tables.support_requests.map(r => [r.uid, r.topic, r.info.target, !!r.msg_id]), [[A, 'report', B, true]])
  assert.equal(tables.chat_messages.at(-1).data.support.topic, 'report')
  // Nobody to answer: still kept.
  const off = setup()
  await off.chat.postReport({ uid: A, text: 'x', info: {} })
  assert.equal(off.tables.support_requests.length, 1)
})
