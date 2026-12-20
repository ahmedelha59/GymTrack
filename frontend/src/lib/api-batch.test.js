// GymTrack BFF (lib/api.js): reads fired together go as one POST /api/batch, a read already on its
// way is not sent twice, and a server without the route gets every read on its own.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { api, _setBatchForTests } from './api.js'

const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('reads in one request', () => {
  let calls
  beforeEach(() => { calls = []; _setBatchForTests(true) })
  afterEach(() => { vi.unstubAllGlobals(); _setBatchForTests(false) })

  it('sends reads of the same moment together and hands each its own answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push([String(url), init?.method || 'GET', init?.body])
      return answer(200, { r: [{ s: 200, b: { gymbros: [] } }, { s: 401, b: { error: 'not signed in' } }, { s: 200, b: { rev: 3 } }] })
    }))
    const [a, b, c] = await Promise.allSettled([api('/api/gymbros'), api('/api/me'), api('/api/data/rev')])
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toMatch(/\/api\/batch$/)
    expect(JSON.parse(calls[0][2]).r).toEqual(['/api/gymbros', '/api/me', '/api/data/rev'])
    expect(a.value).toEqual({ gymbros: [] })
    expect(b.status).toBe('rejected')
    expect(b.reason.status).toBe(401)
    expect(c.value).toEqual({ rev: 3 })
  })

  it('does not send the same read twice while it is on its way', async () => {
    vi.stubGlobal('fetch', vi.fn(async url => { calls.push(String(url)); return answer(200, { gymbros: [1] }) }))
    const [a, b] = await Promise.all([api('/api/gymbros'), api('/api/gymbros')])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatch(/\/api\/gymbros$/)
    expect(a).toEqual(b)
  })

  it('leaves writes and the config alone', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push([String(url), init?.method || 'GET']); return answer(200, { ok: true }) }))
    await Promise.all([api('/api/chat/send', { method: 'POST', body: '{}' }), api('/api/config')])
    expect(calls.map(c => c[0].replace(/^.*\/api/, '/api'))).toEqual(['/api/chat/send', '/api/config'])
  })

  it('a server without the route: each read goes on its own', async () => {
    vi.stubGlobal('fetch', vi.fn(async url => {
      calls.push(String(url))
      return /batch$/.test(String(url)) ? answer(404, { error: 'not available' }) : answer(200, { u: String(url).slice(-3) })
    }))
    const [a, b] = await Promise.all([api('/api/me'), api('/api/live/gymbros')])
    expect(a).toEqual({ u: '/me' })
    expect(b).toEqual({ u: 'ros' })
    expect(calls.filter(u => /batch$/.test(u))).toHaveLength(1)
  })
})
