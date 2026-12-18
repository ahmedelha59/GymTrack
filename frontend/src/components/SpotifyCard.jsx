import { useCallback, useEffect, useRef, useState } from 'react'
import CardHead from './CardHead.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import { t } from '../lib/i18n.js'
import { useUI } from '../store/useUI.js'
import { spotifyOf, openSpotify, onPhone } from '../lib/spotify.ts'
import { SPOTIFY_CLIENT_ID, spotifyConnected, deviceClient, readPlayer, control } from '../lib/spotify-connect.ts'

// GymTrack: the Home card under Body weight (lib/page-layout.js 'spotify'). Connected (Settings →
// Music): what plays in Spotify, with previous, play/pause and next, and your playlist one tap
// away. Not connected but with a playlist link: one button that opens it in the Spotify app.
// It asks Spotify every few seconds while the page is on screen, never in the background.
const POLL_MS = 5000

const toast = msg => useUI.getState().toast(msg)
// The Spotify app with nothing in particular, when no device is reachable: its address alone.
const openApp = S => {
  if (spotifyOf(S)) { openSpotify(S.spotifyUrl); return }
  if (onPhone(navigator)) window.location.href = 'spotify:'
  else window.open('https://open.spotify.com/', '_blank', 'noopener')
}

export function SpotifyCard({ S }) {
  const connected = !!SPOTIFY_CLIENT_ID && spotifyConnected(localStorage)
  const ref = spotifyOf(S)
  if (!connected && !ref) return null
  if (!connected) return <div className="card tap-host spotify-card" data-tour="home-music">
    <CardHead icon="music" tint="var(--green)" eyebrow="Spotify" title={t('Open my playlist')}
      open={{ onClick: () => openSpotify(S.spotifyUrl) }} action={<Icon name="chevronRight" className="chev" />} />
  </div>
  return <SpotifyPlayer S={S} playlist={ref} />
}

function SpotifyPlayer({ S, playlist }) {
  const client = useRef(null)
  if (!client.current) client.current = deviceClient()
  const [now, setNow] = useState(undefined)   // undefined: not asked yet; null: nothing plays
  const [busy, setBusy] = useState(false)
  const [gone, setGone] = useState(false)    // signed out under us (revoked in Spotify)

  const load = useCallback(async () => {
    const r = await client.current.call('GET', '/me/player')
    if (r.status === 401) { setGone(true); return }
    if (r.status === 200 || r.status === 204) setNow(readPlayer(r.data))
  }, [])

  useEffect(() => {
    let timer = null
    const tick = () => { if (document.visibilityState === 'visible') load().catch(() => {}) }
    tick()
    timer = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [load])

  const run = async (what, start = null) => {
    if (busy) return
    setBusy(true)
    // Play and pause answer at once on screen; the next read puts the truth back.
    if (what === 'play' || what === 'pause') setNow(n => (n ? { ...n, playing: what === 'play' } : n))
    try {
      const out = await control(client.current, what, start)
      if (out === 'no-device') { toast(t('Open Spotify once, then try again.')); openApp(S) }
      else if (out === 'premium') toast(t('Spotify Premium is needed to control playback.'))
      else if (out === 'signed-out') setGone(true)
      else if (out === 'error') toast(t('Spotify did not answer. Try again.'))
    } catch { toast(t('Spotify did not answer. Try again.')) }
    setBusy(false)
    setTimeout(() => { load().catch(() => {}) }, 700)
  }

  if (gone) return <div className="card tap-host spotify-card" data-tour="home-music">
    <CardHead icon="music" tint="var(--green)" eyebrow="Spotify" title={t('Connect Spotify again')}
      open={{ onClick: () => { window.location.hash = '#/settings/music' } }} action={<Icon name="chevronRight" className="chev" />} />
  </div>

  const onPlaylist = !!(playlist && now?.context === `spotify:${playlist.kind}:${playlist.id}`)
  return <div className="card spotify-card" data-tour="home-music">
    <CardHead icon="music" tint="var(--green)" eyebrow="Spotify"
      title={now ? now.title : now === null ? t('Nothing playing') : t('Loading…')}
      sub={now ? [now.artist, now.device].filter(Boolean).join(' · ') : null} />
    <div className="spotify-row">
      {now?.art ? <img className="spotify-art" src={now.art} alt="" width={56} height={56} />
        : <span className="spotify-art spotify-art-empty"><Icon name="music" /></span>}
      <div className="spotify-ctl" role="group" aria-label={t('Playback')}>
        <button type="button" className="spotify-btn" disabled={busy || !now} aria-label={t('Previous track')} onClick={() => run('previous')}><Icon name="skipBack" /></button>
        <button type="button" className="spotify-btn main" disabled={busy}
          aria-label={now?.playing ? t('Pause') : t('Play')}
          onClick={() => run(now?.playing ? 'pause' : 'play', !now && playlist ? playlist : null)}>
          <Icon name={now?.playing ? 'pause' : 'play'} /></button>
        <button type="button" className="spotify-btn" disabled={busy || !now} aria-label={t('Next track')} onClick={() => run('next')}><Icon name="skipForward" /></button>
      </div>
    </div>
    {playlist && !onPlaylist && <Button size="sm" variant="ghost" icon="play" style={{ marginTop: 8 }} disabled={busy}
      onClick={() => run('play', playlist)}>{t('Start my playlist')}</Button>}
  </div>
}
