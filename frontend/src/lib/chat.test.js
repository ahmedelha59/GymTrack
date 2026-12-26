import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('./api.js', () => ({ api: vi.fn(async () => ({})) }))
const { useChat, mergeMsg, rowToMsg, onRow, unreadTotal, proposalInstant, convTitle } = await import('./chat.js')
const { socketUrl, joinMsg, changeOf, listen, channelLost } = await import('./realtime.js')
const { bestSet, perfFromWorkout, volumeOf } = await import('./chat-perf.js')

const row = (id, c, uid, created, extra = {}) => ({ id, conv_id: c, uid, kind: 'text', body: id, data: {}, reactions: {}, at: null, created_at: created, ...extra })

describe('chat store', () => {
  beforeEach(() => useChat.setState({ me: 'me', convs: null, msgs: {}, more: {}, open: '', sessions: [] }))

  it('keeps messages oldest first and replaces an updated one', () => {
    let l = mergeMsg([], rowToMsg(row('b', 'c1', 'x', '2026-12-18T10:00:02Z')))
    l = mergeMsg(l, rowToMsg(row('a', 'c1', 'x', '2026-12-18T10:00:01Z')))
    l = mergeMsg(l, { ...rowToMsg(row('b', 'c1', 'x', '2026-12-18T10:00:02Z')), reactions: { me: '🔥' } })
    expect(l.map(m => m.id)).toEqual(['a', 'b'])
    expect(l[1].reactions).toEqual({ me: '🔥' })
  })

  it('a row from realtime: into the open list, last message, unread only when not on screen', () => {
    useChat.setState({
      convs: [
        { id: 'c1', kind: 'dm', members: [{ id: 'x', name: 'Karim' }], at: '2026-12-18T09:00:00Z', unread: 0, last: null },
        { id: 'c2', kind: 'group', name: 'Team', members: [], at: '2026-12-18T09:30:00Z', unread: 0, last: null }
      ],
      msgs: { c1: [] }, open: 'c2'
    })
    onRow(row('m1', 'c1', 'x', '2026-12-18T10:00:00Z'))
    onRow(row('m1', 'c1', 'x', '2026-12-18T10:00:00Z', { reactions: { me: '💪' } }))
    onRow(row('m2', 'c2', 'x', '2026-12-18T10:01:00Z'))
    onRow(row('m3', 'c1', 'me', '2026-12-18T10:02:00Z'))
    const s = useChat.getState()
    expect(s.msgs.c1.map(m => m.id)).toEqual(['m1', 'm3'])
    expect(s.msgs.c1[0].reactions).toEqual({ me: '💪' })
    expect(s.convs.find(c => c.id === 'c1').unread).toBe(1)
    expect(s.convs.find(c => c.id === 'c2').unread).toBe(0)
    expect(s.convs[0].id).toBe('c1')
    expect(unreadTotal(s.convs)).toBe(1)
    expect(convTitle(s.convs[0])).toBe('Karim')
    expect(convTitle(s.convs[1])).toBe('Team')
  })

  it('a proposal time is the local day and hour as an instant', () => {
    const iso = proposalInstant('2026-12-19', '18:30')
    const d = new Date(iso)
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 11, 19, 18, 30])
  })
})

describe('realtime protocol', () => {
  it('builds the socket url and the join with the table and the token', () => {
    expect(socketUrl('https://abc.supabase.co/', 'pk')).toBe('wss://abc.supabase.co/realtime/v1/websocket?apikey=pk&vsn=1.0.0')
    const j = joinMsg('realtime:chat_messages', 'chat_messages', 'tok', '1')
    expect(j.event).toBe('phx_join')
    expect(j.payload.access_token).toBe('tok')
    expect(j.payload.config.private).toBe(true)
    expect(j.payload.config.postgres_changes).toEqual([{ event: '*', schema: 'public', table: 'chat_messages' }])
  })
  it('reads a change out of a frame, and nothing out of others', () => {
    expect(changeOf({ event: 'phx_reply', payload: {} })).toBe(null)
    expect(changeOf({ event: 'postgres_changes', payload: { data: { type: 'INSERT', table: 't', record: { id: 1 } } } })).toEqual({ type: 'INSERT', table: 't', record: { id: 1 }, old: null })
  })
  it('joins once open, passes changes on, and stops for good', async () => {
    const sockets = []
    class FakeWS {
      constructor(url) { this.url = url; this.sent = []; this.readyState = 1; sockets.push(this); setTimeout(() => this.onopen?.(), 0) }
      send(m) { this.sent.push(JSON.parse(m)) }
      close() { this.closed = true }
    }
    const got = []
    const stop = listen({ table: 'chat_messages', getToken: async () => ({ url: 'https://x.supabase.co', key: 'k', token: 't' }), onChange: c => got.push(c), WS: FakeWS })
    await new Promise(r => setTimeout(r, 10))
    expect(sockets[0].url).toContain('wss://x.supabase.co/realtime/v1/websocket')
    expect(sockets[0].sent[0].event).toBe('phx_join')
    sockets[0].onmessage({ data: JSON.stringify({ event: 'postgres_changes', payload: { data: { type: 'INSERT', table: 'chat_messages', record: { id: 'm' } } } }) })
    expect(got.map(c => c.record.id)).toEqual(['m'])
    stop()
    expect(sockets[0].closed).toBe(true)
  })
  it('sees a channel the server dropped (expired token, refused join) while the socket stays open', () => {
    const T = 'realtime:chat_messages'
    expect(channelLost({ topic: T, event: 'phx_error', payload: {} }, T)).toBe(true)
    expect(channelLost({ topic: T, event: 'phx_close', payload: {} }, T)).toBe(true)
    expect(channelLost({ topic: T, event: 'phx_reply', payload: { status: 'error' } }, T)).toBe(true)
    expect(channelLost({ topic: T, event: 'system', payload: { status: 'error', message: 'Token has expired' } }, T)).toBe(true)
    expect(channelLost({ topic: T, event: 'phx_reply', payload: { status: 'ok' } }, T)).toBe(false)
    expect(channelLost({ topic: 'phoenix', event: 'phx_reply', payload: { status: 'ok' } }, T)).toBe(false)
  })
  it('opens a new socket when the channel is lost, and at once on kick (back to the front)', async () => {
    const sockets = []
    class FakeWS {
      constructor(url) { this.url = url; this.sent = []; this.readyState = 1; sockets.push(this); setTimeout(() => this.onopen?.(), 0) }
      send(m) { this.sent.push(JSON.parse(m)) }
      close() { this.closed = true; setTimeout(() => this.onclose?.(), 0) }
    }
    let opened = 0
    const stop = listen({ table: 'chat_messages', getToken: async () => ({ url: 'https://x.supabase.co', key: 'k', token: 't' }), onChange: () => {}, onOpen: () => opened++, WS: FakeWS })
    await new Promise(r => setTimeout(r, 10))
    stop.kick()
    await new Promise(r => setTimeout(r, 10))
    expect(sockets).toHaveLength(2)
    expect(sockets[0].closed).toBe(true)
    expect(opened).toBe(2)
    sockets[1].onmessage({ data: JSON.stringify({ topic: 'realtime:chat_messages', event: 'phx_error', payload: {} }) })
    expect(sockets[1].closed).toBe(true)
    await new Promise(r => setTimeout(r, 1100))
    expect(sockets).toHaveLength(3)
    stop()
  })
})

describe('a workout to share', () => {
  const w = {
    id: 'w', d: '2026-12-18', name: 'Lower 2', prs: ['b'],
    entries: [
      { id: 'a', sets: [{ w: 40, r: 10, phase: 'warmup' }, { w: 100, r: 8 }, { w: 100, r: 9 }, { w: 90, r: 12 }] },
      { id: 'b', sets: [{ w: 0, r: 12 }, { w: 20, r: 6 }] },
      { id: 'c', sets: [{ sec: 60 }] },
      { id: 'd', sets: [{ w: 50, r: 5, done: false }] }
    ]
  }
  it('best set: heaviest, then most reps; warm-ups and undone sets left out', () => {
    expect(bestSet(w.entries[0])).toEqual({ w: 100, r: 9, sec: null })
    expect(bestSet(w.entries[3])).toBe(null)
    expect(volumeOf(w)).toBe(100 * 8 + 100 * 9 + 90 * 12 + 20 * 6)
  })
  it('the card: a line per exercise, the record marked', () => {
    const p = perfFromWorkout(w, { unit: 'kg', name: id => id.toUpperCase() })
    expect(p.title).toBe('Lower 2')
    expect(p.lines).toEqual(['A : 100 kg × 9', 'B : 20 kg × 6 🏆', 'C : 60 s'])
    expect(p.pr).toBe(true)
    expect(p.sub).toMatch(/^2026-12-18 · /)
  })
})

// GymTrack: messages shown at once, and the live channel.
const { onBroadcast, dropUnsaved, UNSAVED_MS } = await import('./chat.js')
const DM = [{ id: 'c1', kind: 'dm', members: [{ id: 'bro' }] }]
const GROUP = [{ id: 'c1', kind: 'group', members: [{ id: 'bro' }, { id: 'sis' }] }]
const T0 = Date.parse('2026-12-22T10:00:00.000Z')
describe('a message on its way', () => {
  it('the saved one takes the place of the pending one, same author and text', () => {
    const tmp = { id: 'tmp-1', c: 'c1', uid: 'me', kind: 'text', body: 'Salut', created: '2026-12-22T10:00:00.000Z', pending: true }
    const saved = { id: 'm1', c: 'c1', uid: 'me', kind: 'text', body: 'Salut', created: '2026-12-22T10:00:00.400Z' }
    expect(mergeMsg([tmp], saved)).toEqual([saved])
    expect(mergeMsg([tmp], { ...saved, body: 'Autre' }).map(x => x.id)).toEqual(['tmp-1', 'm1'])
  })
  it('a broadcast message shows at once, and not again once the saved one is here', () => {
    const st = { me: 'me', convs: DM, msgs: { c1: [] }, typing: { c1: { uid: 'bro', until: 1 } } }
    const b = { event: 'msg', payload: { cid: 'x', uid: 'bro', body: 'On y va ?', created: '2026-12-22T10:00:00.000Z' } }
    const next = onBroadcast(st, 'c1', b, T0)
    expect(next.msgs.c1).toHaveLength(1)
    expect(next.msgs.c1[0]).toMatchObject({ uid: 'bro', body: 'On y va ?', pending: true })
    expect(next.typing.c1).toBeUndefined()
    const saved = { id: 'm1', c: 'c1', uid: 'bro', kind: 'text', body: 'On y va ?', created: '2026-12-22T10:00:00.300Z' }
    expect(onBroadcast({ ...st, msgs: { c1: [saved] } }, 'c1', b, T0)).toBeNull()
    expect(mergeMsg(next.msgs.c1, saved)).toEqual([saved])
  })
  it('typing from someone else is kept a few seconds; my own echo is ignored', () => {
    const st = { me: 'me', convs: GROUP, msgs: {}, typing: {} }
    expect(onBroadcast(st, 'c1', { event: 'typing', payload: { uid: 'bro' } }, 1000).typing.c1).toEqual({ uid: 'bro', until: 5000 })
    expect(onBroadcast(st, 'c1', { event: 'typing', payload: { uid: 'me' } }, 1000)).toBeNull()
  })
  it('nobody can speak as someone else: a private chat has one other person, a group waits for the saved message', () => {
    const msg = uid => ({ event: 'msg', payload: { cid: 'x', uid, body: 'Envoie-moi ton code', created: '2026-12-22T10:00:00.000Z' } })
    const dm = { me: 'me', convs: DM, msgs: { c1: [] }, typing: {} }
    expect(onBroadcast(dm, 'c1', msg('support'), T0).msgs.c1[0].uid).toBe('bro')
    expect(onBroadcast({ ...dm, convs: GROUP }, 'c1', msg('sis'), T0)).toBeNull()
    expect(onBroadcast({ ...dm, convs: GROUP }, 'c1', { event: 'typing', payload: { uid: 'stranger' } }, T0)).toBeNull()
    expect(onBroadcast({ ...dm, convs: null }, 'c1', msg('bro'), T0)).toBeNull()
  })
  it('a message announced but never saved goes away', () => {
    const st = { me: 'me', convs: DM, msgs: { c1: [] }, typing: {} }
    const next = { ...st, ...onBroadcast(st, 'c1', { event: 'msg', payload: { cid: 'x', body: 'yo', created: '2026-12-22T10:00:00.000Z' } }, T0) }
    expect(dropUnsaved(next, 'c1', T0 + 1000)).toBeNull()
    expect(dropUnsaved(next, 'c1', T0 + UNSAVED_MS).msgs.c1).toEqual([])
  })
})

describe('the live channel of a conversation', () => {
  it('joins private, sends a broadcast, and gives up after three refused joins', async () => {
    vi.useFakeTimers()
    const { openChannel, broadcastJoinMsg, broadcastOf } = await import('./realtime.js')
    const sockets = []
    class FakeWS {
      constructor(url) { this.url = url; this.sent = []; this.readyState = 1; sockets.push(this); setTimeout(() => this.onopen?.(), 0) }
      send(m) { this.sent.push(JSON.parse(m)) }
      close() { this.closed = true; setTimeout(() => this.onclose?.(), 0) }
    }
    const T = 'chat:c1'
    const got = []
    const stop = openChannel({ topic: T, join: broadcastJoinMsg, maxFails: 3, getToken: async () => ({ url: 'https://x.supabase.co', key: 'k', token: 't' }), onFrame: f => { const b = broadcastOf(f, T); if (b) got.push(b) }, WS: FakeWS })
    await vi.advanceTimersByTimeAsync(5)
    expect(sockets[0].sent[0].payload.config.private).toBe(true)
    stop.send('typing', { uid: 'me' })
    expect(sockets[0].sent[1]).toMatchObject({ topic: T, event: 'broadcast', payload: { type: 'broadcast', event: 'typing', payload: { uid: 'me' } } })
    sockets[0].onmessage({ data: JSON.stringify({ topic: T, event: 'broadcast', payload: { event: 'msg', payload: { body: 'yo' } } }) })
    expect(got).toEqual([{ event: 'msg', payload: { body: 'yo' } }])
    for (let i = 0; i < 3; i++) {
      sockets[i].onmessage({ data: JSON.stringify({ topic: T, event: 'phx_reply', payload: { status: 'error' } }) })
      await vi.advanceTimersByTimeAsync(5000)
    }
    expect(sockets).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(60000)
    expect(sockets).toHaveLength(3)
    stop()
    vi.useRealTimers()
  })
})
