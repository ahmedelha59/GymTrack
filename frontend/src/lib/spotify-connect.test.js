import { describe, it, expect } from 'vitest'
import { webcrypto } from 'node:crypto'
import {
  spotifyLoginUrl, completeSpotifyLogin, spotifyClient, spotifyTokens, spotifyConnected, disconnectSpotify,
  readPlayer, pickDevice, control, redirectUri, TOKENS_KEY, PENDING_KEY, SCOPES,
} from './spotify-connect.ts'

const memStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const ORIGIN = 'https://gymtraack.netlify.app'

describe('signing in', () => {
  it('sends you to Spotify with a PKCE challenge, the scopes and our own root as the way back', async () => {
    const store = memStore()
    const url = new URL(await spotifyLoginUrl({ clientId: 'cid', origin: ORIGIN, store, crypto: webcrypto }))
    expect(url.origin + url.pathname).toBe('https://accounts.spotify.com/authorize')
    const q = url.searchParams
    expect(q.get('client_id')).toBe('cid')
    expect(q.get('redirect_uri')).toBe('https://gymtraack.netlify.app/')
    expect(q.get('code_challenge_method')).toBe('S256')
    expect(q.get('scope').split(' ')).toEqual(SCOPES)
    const pending = JSON.parse(store.getItem(PENDING_KEY))
    expect(pending.state).toBe(q.get('state'))
    // the challenge is the verifier's SHA-256, base64url
    const digest = Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier))).toString('base64url')
    expect(q.get('code_challenge')).toBe(digest)
    expect(pending.verifier.length).toBeGreaterThanOrEqual(43)
  })
  it('will not start without a Client ID', async () => {
    await expect(spotifyLoginUrl({ clientId: '', origin: ORIGIN, store: memStore(), crypto: webcrypto })).rejects.toThrow('no-client-id')
  })
  it('the way back is the root, on any origin', () => {
    expect(redirectUri('http://127.0.0.1:5173')).toBe('http://127.0.0.1:5173/')
  })
})

describe('coming back from Spotify', () => {
  const pending = store => store.setItem(PENDING_KEY, JSON.stringify({ verifier: 'v'.repeat(64), state: 'st', back: '#/settings/music' }))
  it('trades the code for tokens and keeps them on this device', async () => {
    const store = memStore(); pending(store)
    const calls = []
    const fetch = async (url, init) => { calls.push([url, init]); return res(200, { access_token: 'A', refresh_token: 'R', expires_in: 3600 }) }
    const out = await completeSpotifyLogin({ search: '?code=C&state=st', origin: ORIGIN, store, fetch, clientId: 'cid', now: 1000 })
    expect(out).toEqual({ ok: true, back: '#/settings/music' })
    const body = new URLSearchParams(calls[0][1].body)
    expect(calls[0][0]).toBe('https://accounts.spotify.com/api/token')
    expect(Object.fromEntries(body)).toEqual({ grant_type: 'authorization_code', code: 'C', redirect_uri: 'https://gymtraack.netlify.app/', client_id: 'cid', code_verifier: 'v'.repeat(64) })
    expect(spotifyTokens(store)).toEqual({ access: 'A', refresh: 'R', exp: 1000 + 3600_000 - 60_000 })
    expect(store.getItem(PENDING_KEY)).toBe(null)
    expect(spotifyConnected(store)).toBe(true)
  })
  it('ignores an address that is not ours to finish: no state, another state, no code', async () => {
    const store = memStore(); pending(store)
    const fetch = async () => { throw new Error('no call') }
    expect(await completeSpotifyLogin({ search: '', origin: ORIGIN, store, fetch })).toBe(null)
    expect(await completeSpotifyLogin({ search: '?code=C&state=other', origin: ORIGIN, store, fetch })).toBe(null)
    expect(await completeSpotifyLogin({ search: '?state=st', origin: ORIGIN, store, fetch })).toBe(null)
    expect(store.getItem(PENDING_KEY)).not.toBe(null)
  })
  it('a refusal on Spotify’s page signs nobody in, and the code cannot be replayed', async () => {
    const store = memStore(); pending(store)
    const fetch = async () => { throw new Error('no call') }
    expect(await completeSpotifyLogin({ search: '?error=access_denied&state=st', origin: ORIGIN, store, fetch })).toEqual({ ok: false, back: '#/settings/music', error: 'access_denied' })
    expect(spotifyConnected(store)).toBe(false)
    expect(await completeSpotifyLogin({ search: '?error=access_denied&state=st', origin: ORIGIN, store, fetch })).toBe(null)
  })
})

describe('the API client', () => {
  const signedIn = (exp = 10_000) => { const s = memStore(); s.setItem(TOKENS_KEY, JSON.stringify({ access: 'A', refresh: 'R', exp, name: 'Ahmed' })); return s }
  it('refreshes a token that ran out, keeps the old refresh token when none comes back', async () => {
    const store = signedIn(500)
    const seen = []
    const fetch = async (url, init) => {
      seen.push(url)
      if (url.endsWith('/api/token')) return res(200, { access_token: 'B', expires_in: 3600 })
      expect(init.headers.Authorization).toBe('Bearer B')
      return res(200, { ok: 1 })
    }
    const c = spotifyClient({ store, fetch, clientId: 'cid', now: () => 1000 })
    expect(await c.call('GET', '/me')).toEqual({ status: 200, data: { ok: 1 } })
    expect(spotifyTokens(store)).toMatchObject({ access: 'B', refresh: 'R', name: 'Ahmed' })
    expect(seen).toEqual(['https://accounts.spotify.com/api/token', 'https://api.spotify.com/v1/me'])
  })
  it('a 401 refreshes once and retries; a refused refresh signs this device out', async () => {
    const store = signedIn()
    let n = 0
    const fetch = async url => (url.endsWith('/api/token') ? res(400, { error: 'invalid_grant' }) : (n++, res(401, {})))
    const c = spotifyClient({ store, fetch, clientId: 'cid', now: () => 0 })
    expect((await c.call('GET', '/me/player')).status).toBe(401)
    expect(n).toBe(1)
    expect(spotifyConnected(store)).toBe(false)
  })
  it('signed out, nothing is sent', async () => {
    const c = spotifyClient({ store: memStore(), fetch: async () => { throw new Error('no call') } })
    expect((await c.call('GET', '/me')).status).toBe(401)
  })
  it('disconnecting forgets the tokens', () => {
    const s = signedIn(); disconnectSpotify(s); expect(spotifyConnected(s)).toBe(false)
  })
})

describe('what plays', () => {
  it('reads the player down to the card', () => {
    expect(readPlayer({
      is_playing: true, progress_ms: 1000, device: { name: 'iPhone' }, context: { uri: 'spotify:playlist:x' },
      item: { name: 'Eye of the Tiger', duration_ms: 240000, artists: [{ name: 'Survivor' }], album: { images: [{ url: 'big', width: 640 }, { url: 'small', width: 64 }, { url: 'mid', width: 300 }] } },
    })).toEqual({ playing: true, title: 'Eye of the Tiger', artist: 'Survivor', art: 'small', device: 'iPhone', context: 'spotify:playlist:x', progress: 1000, duration: 240000 })
    expect(readPlayer(null)).toBe(null)
    expect(readPlayer({ is_playing: false, item: null })).toBe(null)
  })
  it('picks the active device, else the phone, else any, never a restricted one', () => {
    expect(pickDevice({ devices: [{ id: 'pc', type: 'Computer' }, { id: 'ph', type: 'Smartphone' }] })).toBe('ph')
    expect(pickDevice({ devices: [{ id: 'pc', type: 'Computer', is_active: true }, { id: 'ph', type: 'Smartphone' }] })).toBe('pc')
    expect(pickDevice({ devices: [{ id: 'r', type: 'Smartphone', is_restricted: true }] })).toBe(null)
    expect(pickDevice(null)).toBe(null)
  })
})

describe('driving it', () => {
  const client = answers => {
    const calls = []
    return { calls, call: async (method, path, body) => { calls.push([method, path, body]); return answers.shift() || { status: 204, data: null } } }
  }
  it('starts a playlist as a context, a track as a list', async () => {
    const c = client([{ status: 204 }])
    expect(await control(c, 'play', { kind: 'playlist', id: 'P' })).toBe('ok')
    expect(c.calls).toEqual([['PUT', '/me/player/play', { context_uri: 'spotify:playlist:P' }]])
    const d = client([{ status: 204 }])
    await control(d, 'play', { kind: 'track', id: 'T' })
    expect(d.calls[0][2]).toEqual({ uris: ['spotify:track:T'] })
  })
  it('nothing active: wakes the phone Spotify knows about', async () => {
    const c = client([{ status: 404 }, { status: 200, data: { devices: [{ id: 'ph', type: 'Smartphone' }] } }, { status: 204 }])
    expect(await control(c, 'next')).toBe('ok')
    expect(c.calls.map(x => x[0] + ' ' + x[1])).toEqual(['POST /me/player/next', 'GET /me/player/devices', 'POST /me/player/next?device_id=ph'])
  })
  it('no device at all, or no Premium, says so', async () => {
    expect(await control(client([{ status: 404 }, { status: 200, data: { devices: [] } }]), 'play')).toBe('no-device')
    expect(await control(client([{ status: 403 }]), 'pause')).toBe('premium')
    expect(await control(client([{ status: 401 }]), 'pause')).toBe('signed-out')
  })
})
