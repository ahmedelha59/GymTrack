// GymTrack: open your Spotify playlist when a workout starts (Settings → Workout, and the
// workout's ⋯ menu). No Spotify account, key or API here: the link you paste from Spotify
// (Share → Copy link) is read for what it points at, and handed to the Spotify app.
//
//  - On a phone the app opens through its own address, spotify:playlist:<id>: Safari, the
//    installed web app and Chrome on Android all pass it to Spotify. The https link would open
//    the web player inside a Safari sheet instead of the app.
//  - On a computer, the web player in a new tab.
// Spotify opens on the playlist; pressing play stays with you (starting playback from here
// would need Spotify Premium and a Spotify developer app).

export const SPOTIFY_KINDS = ['playlist', 'album', 'artist', 'show', 'episode', 'track'] as const
export type SpotifyKind = typeof SPOTIFY_KINDS[number]
export type SpotifyRef = { kind: SpotifyKind, id: string }

const ID = /^[A-Za-z0-9]{10,40}$/
const isKind = (k: string): k is SpotifyKind => (SPOTIFY_KINDS as readonly string[]).includes(k)

/**
 * What a pasted Spotify link points at, or null. Reads
 * https://open.spotify.com/playlist/<id>?si=…, the same with a language segment (/intl-fr/),
 * spotify:playlist:<id> and spotify://playlist/<id>. Anything else, a short spotify.link
 * included (it has to be opened once to know where it goes), is null.
 */
export function parseSpotify(input: unknown): SpotifyRef | null {
  if (typeof input !== 'string') return null
  const s = input.trim()
  if (!s || s.length > 300) return null
  const uri = /^spotify:(?:\/\/)?([a-z]+)[:/]([A-Za-z0-9]+)$/i.exec(s)
  if (uri) {
    const kind = uri[1]!.toLowerCase()
    return isKind(kind) && ID.test(uri[2]!) ? { kind, id: uri[2]! } : null
  }
  let url: URL
  try { url = new URL(s) } catch { return null }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.hostname !== 'open.spotify.com') return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] && /^intl-[a-z-]+$/i.test(parts[0])) parts.shift()
  // An old user playlist link: /user/<name>/playlist/<id>
  if (parts[0] === 'user' && parts[2] === 'playlist') parts.splice(0, 2)
  const [kind = '', id = ''] = parts
  return isKind(kind) && ID.test(id) ? { kind, id } : null
}

export const spotifyAppUri = (r: SpotifyRef): string => `spotify:${r.kind}:${r.id}`
export const spotifyWebUrl = (r: SpotifyRef): string => `https://open.spotify.com/${r.kind}/${r.id}`

type Settings = { spotifyUrl?: unknown, spotifyAuto?: unknown } | null | undefined

/** The profile's playlist, read, or null when none is set or the link is not one we read. */
export const spotifyOf = (S: Settings): SpotifyRef | null => parseSpotify(S?.spotifyUrl)

/** Whether a workout started on this phone opens the playlist by itself. */
export const spotifyAutoOn = (S: Settings): boolean => S?.spotifyAuto === true && spotifyOf(S) != null

/** A phone or tablet, where the app's own address is the way in. */
export function onPhone(nav: { userAgent?: string, maxTouchPoints?: number } | null | undefined): boolean {
  const ua = nav?.userAgent || ''
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true
  // iPadOS reports itself as a Mac; the touch screen gives it away.
  return /Macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1
}

type Win = { location: { href: string }, open: (url: string, target?: string, features?: string) => unknown, navigator?: { userAgent?: string, maxTouchPoints?: number } }

/**
 * Opens what the link points at: the Spotify app on a phone, the web player on a computer.
 * Must run inside the tap that asked for it, or the browser blocks it. false when there is
 * nothing to open.
 */
export function openSpotify(input: unknown, win: Win | null = typeof window !== 'undefined' ? window as unknown as Win : null): boolean {
  const ref = parseSpotify(input)
  if (!ref || !win) return false
  if (onPhone(win.navigator)) win.location.href = spotifyAppUri(ref)
  else win.open(spotifyWebUrl(ref), '_blank', 'noopener')
  return true
}
