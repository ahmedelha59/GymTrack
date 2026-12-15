import { describe, it, expect } from 'vitest'
import { parseSpotify, spotifyAppUri, spotifyWebUrl, spotifyOf, spotifyAutoOn, onPhone, openSpotify } from './spotify.ts'

const ID = '37i9dQZF1DX76Wlfdnj7AP'

describe('parseSpotify', () => {
  it('reads the link Spotify copies, tracking parameter and all', () => {
    expect(parseSpotify(`https://open.spotify.com/playlist/${ID}?si=abc123`)).toEqual({ kind: 'playlist', id: ID })
    expect(parseSpotify(`  https://open.spotify.com/intl-fr/album/${ID}  `)).toEqual({ kind: 'album', id: ID })
    expect(parseSpotify(`https://open.spotify.com/user/someone/playlist/${ID}`)).toEqual({ kind: 'playlist', id: ID })
  })
  it('reads the app addresses', () => {
    expect(parseSpotify(`spotify:playlist:${ID}`)).toEqual({ kind: 'playlist', id: ID })
    expect(parseSpotify(`spotify://artist/${ID}`)).toEqual({ kind: 'artist', id: ID })
  })
  it('turns down anything else', () => {
    for (const bad of [null, 42, '', 'hello', `https://evil.example/playlist/${ID}`, `https://open.spotify.com/playlist/`,
      `https://open.spotify.com/login/${ID}`, `javascript:alert(1)`, `spotify:playlist:a b`, 'https://spotify.link/xyz'])
      expect(parseSpotify(bad)).toBe(null)
  })
})

describe('where it opens', () => {
  const ref = { kind: 'playlist', id: ID }
  it('builds the app and web addresses', () => {
    expect(spotifyAppUri(ref)).toBe(`spotify:playlist:${ID}`)
    expect(spotifyWebUrl(ref)).toBe(`https://open.spotify.com/playlist/${ID}`)
  })
  it('knows a phone, an iPad posing as a Mac included', () => {
    expect(onPhone({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(true)
    expect(onPhone({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' })).toBe(true)
    expect(onPhone({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 })).toBe(true)
    expect(onPhone({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 })).toBe(false)
    expect(onPhone({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe(false)
  })
  it('a phone goes to the app, a computer to the web player', () => {
    const phone = { location: { href: '' }, open: () => { throw new Error('no') }, navigator: { userAgent: 'iPhone' } }
    expect(openSpotify(`https://open.spotify.com/playlist/${ID}`, phone)).toBe(true)
    expect(phone.location.href).toBe(`spotify:playlist:${ID}`)
    const opened = []
    const pc = { location: { href: 'app' }, open: (...a) => opened.push(a), navigator: { userAgent: 'Windows' } }
    expect(openSpotify(`spotify:playlist:${ID}`, pc)).toBe(true)
    expect(opened).toEqual([[`https://open.spotify.com/playlist/${ID}`, '_blank', 'noopener']])
    expect(pc.location.href).toBe('app')
  })
  it('opens nothing without a link it reads', () => {
    const w = { location: { href: 'app' }, open: () => { throw new Error('no') }, navigator: { userAgent: 'iPhone' } }
    expect(openSpotify('not a link', w)).toBe(false)
    expect(w.location.href).toBe('app')
  })
})

describe('the settings', () => {
  it('opens by itself only when switched on and the link reads', () => {
    const url = `https://open.spotify.com/playlist/${ID}`
    expect(spotifyOf({ spotifyUrl: url })).toEqual({ kind: 'playlist', id: ID })
    expect(spotifyAutoOn({ spotifyUrl: url, spotifyAuto: true })).toBe(true)
    expect(spotifyAutoOn({ spotifyUrl: url })).toBe(false)
    expect(spotifyAutoOn({ spotifyUrl: 'nope', spotifyAuto: true })).toBe(false)
    expect(spotifyAutoOn(null)).toBe(false)
  })
})
