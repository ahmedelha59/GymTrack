import { describe, it, expect, vi } from 'vitest'
import { avatarTarget, syncAvatar } from './avatar-sync.js'

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }
const HASH = 'a'.repeat(64)

describe('the profile picture for gymbros', () => {
  it('says what the server should hold', () => {
    expect(avatarTarget({ avatar: { preset: 'flame' } })).toEqual({ key: 's:flame', body: { preset: 'flame' } })
    expect(avatarTarget({})).toEqual({ key: 'none', body: {} })
  })
  it('sends a preset once, and again only when it changes', async () => {
    const call = vi.fn(async () => ({ ok: true }))
    const storage = mem()
    expect(await syncAvatar({ avatar: { preset: 'flame' } }, 'u1', { call, storage })).toBe(true)
    expect(await syncAvatar({ avatar: { preset: 'flame' } }, 'u1', { call, storage })).toBe(false)
    expect(await syncAvatar({ avatar: { preset: 'bolt' } }, 'u1', { call, storage })).toBe(true)
    expect(call.mock.calls.map(c => JSON.parse(c[1].body))).toEqual([{ preset: 'flame' }, { preset: 'bolt' }])
  })
  it('sends a photo as a data URL from the media store, and waits when the file is not there', async () => {
    const call = vi.fn(async () => ({ ok: true }))
    const S = { avatar: { m: { kind: 'image', hash: HASH, mime: 'image/webp', size: 4, width: 256, height: 256 } } }
    expect(await syncAvatar(S, 'u1', { call, storage: mem(), store: { get: async () => null } })).toBe(false)
    const store = { get: async () => ({ blob: new Blob(['RIFF'], { type: 'image/webp' }), mime: 'image/webp' }) }
    expect(await syncAvatar(S, 'u1', { call, storage: mem(), store })).toBe(true)
    expect(JSON.parse(call.mock.calls[0][1].body).photo).toBe('data:image/webp;base64,' + btoa('RIFF'))
  })
  it('a failed send is tried again next time', async () => {
    const storage = mem()
    expect(await syncAvatar({ avatar: { preset: 'flame' } }, 'u1', { call: async () => { throw new Error('offline') }, storage })).toBe(false)
    expect(await syncAvatar({ avatar: { preset: 'flame' } }, 'u1', { call: async () => ({}), storage })).toBe(true)
  })
})
