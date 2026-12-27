// GymTrack: how long the app is on screen, for the owner's figures (netlify/admin-core.mjs, POST
// /api/seen). Numbers only: seconds, whether a workout is running, the kind of device. It speaks
// when the app opens, every 5 minutes while it is on screen, when a workout starts or ends, and
// when it is left. Quiet when there is no network: those minutes are simply not counted.

export const EVERY_MS = 5 * 60e3
/** Gone for longer than this, coming back counts as opening the app again. */
export const AWAY_MS = 30 * 60e3

export type Sign = { s: number; st: 'on' | 'train' | 'off'; dev: string; app: boolean; fresh?: boolean }

export function deviceOf(ua: string): string {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iphone'
  return /Android/.test(ua) ? 'android' : 'pc'
}

type Opts = {
  send: (sign: Sign) => void
  /** The last word as the page goes, where a normal request may not leave any more. */
  leave: (sign: Sign) => void
  training: () => boolean
  dev?: string
  app?: boolean
  now?: () => number
  doc?: Document
}

/** Starts counting. `ping()` speaks at once; `stop()` ends it. */
export function startUseTime({ send, leave, training, dev = '', app = false, now = () => Date.now(), doc = document }: Opts) {
  let since = 0, kept = 0, left = 0, timer: ReturnType<typeof setInterval> | null = null
  // A stretch longer than the beat plus a minute is a device that slept with the app open.
  const bank = () => { if (since) { kept += Math.min(Math.max(0, now() - since), EVERY_MS + 60e3); since = now() } }
  const sign = (st: Sign['st'], fresh = false): Sign => {
    bank()
    const s = Math.round(kept / 1000)
    kept = 0
    return { s, st, dev, app, ...(fresh ? { fresh } : {}) }
  }
  const here = () => (training() ? 'train' : 'on')
  const ping = () => { if (since) send(sign(here())) }
  const show = (fresh: boolean) => {
    if (since) return
    since = now()
    send(sign(here(), fresh))
    timer = setInterval(ping, EVERY_MS)
  }
  const hide = () => {
    if (!since) return
    const last = sign('off')
    since = 0
    left = now()
    if (timer) clearInterval(timer)
    leave(last)
  }
  const turn = () => (doc.visibilityState === 'hidden' ? hide() : show(now() - left > AWAY_MS))
  doc.addEventListener('visibilitychange', turn)
  if (doc.visibilityState !== 'hidden') show(true)
  return { ping, stop: () => { doc.removeEventListener('visibilitychange', turn); hide() } }
}
