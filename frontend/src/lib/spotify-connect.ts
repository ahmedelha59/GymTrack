// GymTrack: your Spotify account, connected the way Waze does it (Settings → Music), and the
// Spotify app on this phone driven from the Home card (components/SpotifyCard.jsx).
//
//  - Sign-in is Spotify's own page, "Authorization Code with PKCE": no client secret exists
//    anywhere, the app's Client ID is public by design. The tokens stay on this device
//    (localStorage), never in the synced profile: another phone signs in on its own.
//  - Playback runs in the Spotify app (Safari cannot play Spotify itself). Driving it (play,
//    pause, skip, start a playlist) is Spotify Premium only; reading what plays is not.
//  - Spotify must have been open on some device lately to be listed; with none, the card offers
//    to open the app (lib/spotify.ts openSpotify).
//
// Everything here takes its fetch, storage, crypto and clock as arguments, for the tests.

import type { SpotifyRef } from './spotify.ts'

// The Spotify developer app's Client ID (developer.spotify.com → your app → Settings). Public:
// it is in the built page either way. VITE_SPOTIFY_CLIENT_ID overrides it for another app.
const BUILT_IN_CLIENT_ID = '1ec2ffa3c4ce42b0b07e66ce87a2ce76'
export const SPOTIFY_CLIENT_ID: string = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SPOTIFY_CLIENT_ID || BUILT_IN_CLIENT_ID).trim()

export const SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing']
const AUTH_URL = 'https://accounts.spotify.com/authorize'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const API = 'https://api.spotify.com/v1'
export const TOKENS_KEY = 'gt_spotify_tokens'
export const PENDING_KEY = 'gt_spotify_pending'

export type Tokens = { access: string, refresh: string, exp: number, name?: string }
type Store = { getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }
type Fetch = (url: string, init?: { method?: string, headers?: Record<string, string>, body?: string }) => Promise<{ ok: boolean, status: number, json(): Promise<unknown> }>
type Crypto = { getRandomValues<T extends ArrayBufferView>(a: T): T, subtle: { digest(alg: string, data: ArrayBuffer | Uint8Array): Promise<ArrayBuffer> } }

const b64url = (bytes: Uint8Array): string => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const randomString = (crypto: Crypto, n: number): string => b64url(crypto.getRandomValues(new Uint8Array(n)))

/** The page Spotify sends you back to: this app's own root, where completeSpotifyLogin reads the code. */
export const redirectUri = (origin: string): string => origin.replace(/\/+$/, '') + '/'

const readJSON = <T>(store: Store, key: string): T | null => {
  try { const v = store.getItem(key); return v ? JSON.parse(v) as T : null } catch { return null }
}

/** This device's Spotify sign-in, or null. */
export function spotifyTokens(store: Store): Tokens | null {
  const t = readJSON<Tokens>(store, TOKENS_KEY)
  return t && typeof t.access === 'string' && typeof t.refresh === 'string' ? t : null
}
export const spotifyConnected = (store: Store): boolean => spotifyTokens(store) != null
export function disconnectSpotify(store: Store): void { store.removeItem(TOKENS_KEY); store.removeItem(PENDING_KEY) }

/**
 * Where to send the browser to sign in, with the verifier kept for the way back. `back` is the
 * in-app route to return to (Settings → Music).
 */
export async function spotifyLoginUrl({ clientId = SPOTIFY_CLIENT_ID, origin, store, crypto, back = '#/settings/music' }:
  { clientId?: string, origin: string, store: Store, crypto: Crypto, back?: string }): Promise<string> {
  if (!clientId) throw new Error('no-client-id')
  const verifier = randomString(crypto, 48)
  const state = randomString(crypto, 16)
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  store.setItem(PENDING_KEY, JSON.stringify({ verifier, state, back }))
  const q = new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri(origin),
    code_challenge_method: 'S256', code_challenge: challenge, state, scope: SCOPES.join(' '),
  })
  return `${AUTH_URL}?${q}`
}

const tokensFrom = (j: Record<string, unknown>, now: number, prev?: Tokens | null): Tokens => ({
  access: String(j.access_token),
  // Spotify may or may not send a new refresh token; without one the old one stays good.
  refresh: typeof j.refresh_token === 'string' ? j.refresh_token : prev?.refresh || '',
  exp: now + Math.max(60, Number(j.expires_in) || 3600) * 1000 - 60_000,
  ...(prev?.name ? { name: prev.name } : {}),
})

/**
 * The way back from Spotify's page: `search` is location.search. Returns null when the address
 * is not a Spotify return, else where to go next and whether it worked. The pending verifier is
 * spent either way, so a reload cannot replay the code.
 */
export async function completeSpotifyLogin({ search, origin, store, fetch, clientId = SPOTIFY_CLIENT_ID, now = Date.now() }:
  { search: string, origin: string, store: Store, fetch: Fetch, clientId?: string, now?: number }): Promise<{ ok: boolean, back: string, error?: string } | null> {
  const q = new URLSearchParams(search)
  const state = q.get('state')
  if (!state || (!q.get('code') && !q.get('error'))) return null
  const pending = readJSON<{ verifier: string, state: string, back: string }>(store, PENDING_KEY)
  if (!pending || pending.state !== state) return null
  store.removeItem(PENDING_KEY)
  const back = pending.back || '#/settings/music'
  if (q.get('error')) return { ok: false, back, error: q.get('error') || 'denied' }
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code')!, redirect_uri: redirectUri(origin), client_id: clientId, code_verifier: pending.verifier }).toString(),
  })
  if (!r.ok) return { ok: false, back, error: 'token' }
  const tokens = tokensFrom(await r.json() as Record<string, unknown>, now)
  store.setItem(TOKENS_KEY, JSON.stringify(tokens))
  return { ok: true, back }
}

/** A Spotify Web API caller for this device: refreshes the token when it runs out, once. */
export function spotifyClient({ store, fetch, clientId = SPOTIFY_CLIENT_ID, now = () => Date.now() }:
  { store: Store, fetch: Fetch, clientId?: string, now?: () => number }) {
  async function refresh(t: Tokens): Promise<Tokens | null> {
    const r = await fetch(TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: clientId }).toString(),
    })
    // A refused refresh (revoked in Spotify, app removed): signed out here too.
    if (!r.ok) { if (r.status === 400 || r.status === 401) disconnectSpotify(store); return null }
    const next = tokensFrom(await r.json() as Record<string, unknown>, now(), t)
    store.setItem(TOKENS_KEY, JSON.stringify(next))
    return next
  }
  async function call(method: string, path: string, body?: unknown): Promise<{ status: number, data: unknown }> {
    let t = spotifyTokens(store)
    if (!t) return { status: 401, data: null }
    if (t.exp <= now()) { t = await refresh(t); if (!t) return { status: 401, data: null } }
    const go = (tok: Tokens) => fetch(API + path, {
      method, headers: { Authorization: `Bearer ${tok.access}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    let r = await go(t)
    if (r.status === 401) { const n = await refresh(t); if (!n) return { status: 401, data: null }; r = await go(n) }
    const data = r.status === 204 ? null : await r.json().catch(() => null)
    return { status: r.status, data }
  }
  return { call }
}
export type SpotifyClient = ReturnType<typeof spotifyClient>

export type NowPlaying = {
  playing: boolean, title: string, artist: string, art: string | null,
  device: string | null, context: string | null, progress: number, duration: number,
}

/** GET /me/player read down to what the card shows; null when nothing is playing anywhere. */
export function readPlayer(data: unknown): NowPlaying | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, any>
  const item = d.item
  if (!item || typeof item !== 'object') return null
  const images: Array<{ url?: string, width?: number }> = item.album?.images || item.images || item.show?.images || []
  const art = [...images].sort((a, b) => (a.width || 0) - (b.width || 0)).find(i => (i.width || 0) >= 64)?.url || images[0]?.url || null
  const artist = Array.isArray(item.artists) ? item.artists.map((a: { name?: string }) => a?.name).filter(Boolean).join(', ') : (item.show?.name || '')
  return {
    playing: d.is_playing === true, title: String(item.name || ''), artist, art,
    device: d.device?.name || null, context: d.context?.uri || null,
    progress: Number(d.progress_ms) || 0, duration: Number(item.duration_ms) || 0,
  }
}

/** The device to send a command to: the active one, else this phone's Spotify app, else any. */
export function pickDevice(devices: unknown): string | null {
  const list = (devices as { devices?: Array<{ id?: string, is_active?: boolean, type?: string, is_restricted?: boolean }> })?.devices || []
  const usable = list.filter(d => d.id && !d.is_restricted)
  return (usable.find(d => d.is_active) || usable.find(d => d.type === 'Smartphone') || usable[0])?.id || null
}

export type Outcome = 'ok' | 'no-device' | 'premium' | 'signed-out' | 'error'
const outcomeOf = (status: number): Outcome => (status >= 200 && status < 300 ? 'ok' : status === 401 ? 'signed-out' : status === 403 ? 'premium' : status === 404 ? 'no-device' : 'error')

/**
 * Play, pause, next, previous, or start a playlist (`ref`), on the active device or the one
 * found. 'no-device' means no Spotify app is reachable: open it (lib/spotify.ts) and try again.
 */
export async function control(client: SpotifyClient, what: 'play' | 'pause' | 'next' | 'previous', ref?: SpotifyRef | null): Promise<Outcome> {
  const send = (device: string | null) => {
    const q = device ? `?device_id=${encodeURIComponent(device)}` : ''
    if (what === 'pause') return client.call('PUT', '/me/player/pause' + q)
    if (what === 'next') return client.call('POST', '/me/player/next' + q)
    if (what === 'previous') return client.call('POST', '/me/player/previous' + q)
    const body = ref ? (ref.kind === 'track' || ref.kind === 'episode' ? { uris: [`spotify:${ref.kind}:${ref.id}`] } : { context_uri: `spotify:${ref.kind}:${ref.id}` }) : undefined
    return client.call('PUT', '/me/player/play' + q, body)
  }
  let r = await send(null)
  if (r.status === 404) {
    // Nothing active: wake a device Spotify still knows about (the phone's app, lately open).
    const devs = await client.call('GET', '/me/player/devices')
    const id = devs.status === 200 ? pickDevice(devs.data) : null
    if (!id) return 'no-device'
    r = await send(id)
  }
  return outcomeOf(r.status)
}

/** This browser's own client: its localStorage, its fetch. */
export const deviceClient = (): SpotifyClient => spotifyClient({ store: localStorage, fetch: (u, i) => fetch(u, i) })

/** Who is signed in, kept beside the tokens for Settings → Music. */
export async function loadProfileName(client: SpotifyClient, store: Store): Promise<string | null> {
  const r = await client.call('GET', '/me')
  const name = r.status === 200 ? ((r.data as { display_name?: string, id?: string })?.display_name || (r.data as { id?: string })?.id || null) : null
  const t = spotifyTokens(store)
  if (t && name) store.setItem(TOKENS_KEY, JSON.stringify({ ...t, name }))
  return name
}
