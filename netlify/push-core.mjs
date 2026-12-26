// Web Push for GymTrack: openGym's push routes (api/server.js) on Supabase tables
// (supabase/migrations/0003_push.sql). A serverless function cannot keep a timer running, so
// rest timers are stored with their due time and reminders are checked by a tick:
// POST /api/push/tick, called by Supabase's cron (supabase/push-cron.local.sql) every minute, and
// every few seconds while a rest timer is due. The message texts and the "is a workout planned
// today" rules are openGym's own modules, imported.
import { dayReminderPush, nudgePush, restTimerPush, testPush, cleanNext } from '../api/push-messages.js'
import { reminderOf as checkinReminderOf, dueKeys as checkinDueKeys, dueKind as checkinDueKind, checkinPush } from '../api/checkin-reminder.js'
import { excusedOn, nudgeFor, nudgeWindowOpen, toneOf } from '../api/nudge.js'
import { effectiveRoutineId } from '../api/queue.js'
import { sameSecret } from './security-core.mjs'

const REMINDER_WINDOW_MIN = 15

// GymTrack: a release announcement, sent to every subscribed account by the minute tick whose
// time falls in its first minute. Supabase's cron ticks once a minute, so that is once; a past
// announcement simply never matches again. null when a release goes out without one; otherwise
// { at: '2026-12-24T09:00:00Z', payload: { title, body, tag, url: '#/home' } }.
export const ANNOUNCE = null
/** True in the first minute after `at`. */
export function announceDue(at, now = new Date()) {
  const t = Date.parse(at)
  const n = now.getTime()
  return Number.isFinite(t) && n >= t && n < t + 60_000
}
const MAX_SUBS_PER_USER = 10
const MAX_ENDPOINT = 1024

// GymTrack: the language a profile's notifications are written in. One picked in Settings is S.lang;
// one never picked follows the phone, which says so in S.pushLang (frontend App.jsx).
export function langOfState(S) {
  if (!S) return ''
  if (S.langAuto === true && typeof S.pushLang === 'string' && S.pushLang) return S.pushLang
  return typeof S.lang === 'string' ? S.lang : ''
}

const deviceIdOf = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : '')
const enc = encodeURIComponent

// The same zone arithmetic as api/server.js (userNow, minutesLate).
export function userNow(tz, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(date)
    const g = t => parts.find(p => p.type === t)?.value
    const day = `${g('year')}-${g('month')}-${g('day')}`
    const hour = g('hour') === '24' ? '00' : g('hour')
    return { date: day, hhmm: `${hour}:${g('minute')}`, weekday: new Date(day + 'T12:00:00Z').getUTCDay() }
  } catch { return null }
}
const hhmmToMin = v => { const m = /^(\d{2}):(\d{2})$/.exec(v || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN }
const minutesLate = (time, now) => hhmmToMin(now.hhmm) - hhmmToMin(time)

// Where browsers' push services live. This server posts to the address a page hands it, so only
// these are taken: anything else could point it at a private network, or at someone to flood.
const PUSH_HOSTS = [
  /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/,                    // Safari, iOS
  /^(fcm|android)\.googleapis\.com$/, /^jmt17\.google\.com$/,                      // Chrome, Edge on Android, Samsung
  /^[a-z0-9.-]+\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/   // Firefox, Edge on Windows
]
export function endpointError(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT) return 'invalid endpoint'
  let u
  try { u = new URL(endpoint) } catch { return 'invalid endpoint' }
  if (u.protocol !== 'https:') return 'endpoint must be https'
  if (u.port || u.username || u.password || !PUSH_HOSTS.some(re => re.test(u.hostname))) return 'endpoint not allowed'
  return null
}
const keyError = k => (typeof k === 'string' && /^[A-Za-z0-9_=-]{16,200}$/.test(k) ? null : 'invalid key')

/**
 * @param {object} o
 * @param {object} o.env  VAPID_PUBLIC_KEY, CRON_SECRET
 * @param {Function} o.sbJson  Supabase REST call with the service key: (path, init) => {ok,status,body}
 * @param {Function} o.readState  uid => the profile document or null
 * @param {Function} o.send  ({endpoint, keys}, body) => Promise; throws {statusCode} on failure (web-push)
 */
export function makePush({ env, sbJson, readState, send, onTick = async () => 0, announce = ANNOUNCE, clock = () => new Date() }) {
  const publicKey = env.VAPID_PUBLIC_KEY || ''
  const cronSecret = env.CRON_SECRET || ''

  async function subsOf(uid, deviceId) {
    const r = await sbJson(`/rest/v1/push_subs?uid=eq.${enc(uid)}&select=endpoint,p256dh,auth,device_id`)
    let subs = r.ok && Array.isArray(r.body) ? r.body : []
    if (deviceId) subs = subs.filter(s => !s.device_id || s.device_id === deviceId)
    return subs
  }

  async function sendPush(uid, payload, deviceId) {
    const subs = await subsOf(uid, deviceId)
    const body = JSON.stringify(payload)
    let sent = 0
    for (const s of subs) {
      // Checked again as it goes out: a row from before the rule is not a way around it.
      if (endpointError(s.endpoint)) continue
      try { await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body); sent++ }
      catch (e) {
        console.error('push send failed', e?.statusCode, e?.body || e?.message)
        // Gone (404/410) or signed with a key we no longer have (403): it will never deliver.
        if ([403, 404, 410].includes(e?.statusCode)) await sbJson(`/rest/v1/push_subs?endpoint=eq.${enc(s.endpoint)}`, { method: 'DELETE' })
      }
    }
    return sent
  }

  // Sets one "already sent on this date" column, only if it does not hold that date yet: two
  // ticks racing each other cannot both win, so nobody gets the same reminder twice.
  async function claim(uid, column, date) {
    await sbJson('/rest/v1/push_log', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ uid }) })
    const r = await sbJson(`/rest/v1/push_log?uid=eq.${enc(uid)}&or=(${column}.is.null,${column}.neq.${enc(date)})`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ [column]: date })
    })
    return r.ok && Array.isArray(r.body) && r.body.length === 1
  }

  // openGym's reminder tick (api/server.js) for one profile, minus the "workout on screen" check.
  async function remindersFor(uid) {
    const S = await readState(uid)
    if (!S) return
    const rem = S.reminder && typeof S.reminder === 'object' ? S.reminder : {}
    const chk = checkinReminderOf(S)
    if (chk.on && Object.keys(chk.items).length > 0) {
      const now = userNow(chk.tz || rem.tz || 'UTC')
      const late = now ? minutesLate(chk.time, now) : NaN
      if (late >= 0 && late <= REMINDER_WINDOW_MIN) {
        const kind = checkinDueKind(checkinDueKeys(S, now.date))
        if (kind && await claim(uid, 'last_checkin', now.date)) await sendPush(uid, checkinPush(langOfState(S), kind))
      }
    }
    if (!rem.on) return
    const now = userNow(rem.tz || 'UTC')
    if (!now) return
    if (rem.nudge && nudgeWindowOpen(rem.time, now.hhmm)) {
      const rid = nudgeFor(S, now.date)
      if (rid && await claim(uid, 'last_nudge', now.date)) {
        const routine = (S.routines || []).find(r => r?.id === rid)
        await sendPush(uid, nudgePush(langOfState(S), toneOf(rem), routine, now.date))
      }
    }
    const late = minutesLate(rem.time, now)
    if (!(late >= 0 && late <= REMINDER_WINDOW_MIN)) return
    if ((S.workouts || []).some(w => w?.d === now.date)) return
    if (excusedOn(S, now.date)) return
    const rid = effectiveRoutineId(S, now.date)
    if (!rid) return   // rest day
    const routine = (S.routines || []).find(r => r?.id === rid)
    if (await claim(uid, 'last_reminder', now.date)) await sendPush(uid, dayReminderPush(langOfState(S), routine))
  }

  async function dueTimers() {
    // Deleted as they are read: a timer is claimed by exactly one tick.
    const r = await sbJson(`/rest/v1/push_timers?due_at=lte.${enc(new Date().toISOString())}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } })
    let n = 0
    for (const t of r.ok && Array.isArray(r.body) ? r.body : []) {
      n += await sendPush(t.uid, restTimerPush(t.lang, t.next || null), t.device_id || undefined)
    }
    return n
  }

  const routes = {
    'GET /api/push/public-key': async (req, s, h) => h.json(publicKey ? 200 : 503, publicKey ? { key: publicKey } : { error: 'push not configured' }),

    'POST /api/push/subscribe': async (req, s, h) => {
      if (!s.user) return h.json(401, { error: 'not signed in' })
      const body = await h.readBody(req)
      const sub = body.subscription
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return h.json(400, { error: 'invalid subscription' })
      const bad = endpointError(sub.endpoint) || keyError(sub.keys.p256dh) || keyError(sub.keys.auth)
      if (bad) return h.json(400, { error: bad })
      const taken = await sbJson(`/rest/v1/push_subs?endpoint=eq.${enc(sub.endpoint)}&select=uid,p256dh,auth`)
      const other = taken.ok && taken.body?.[0]
      if (other && other.uid !== s.user.id && (other.p256dh !== sub.keys.p256dh || other.auth !== sub.keys.auth)) {
        return h.json(409, { error: 'this subscription belongs to another account' })
      }
      const mine = await subsOf(s.user.id)
      if (!mine.some(x => x.endpoint === sub.endpoint) && mine.length >= MAX_SUBS_PER_USER) {
        await sbJson(`/rest/v1/push_subs?endpoint=eq.${enc(mine[0].endpoint)}`, { method: 'DELETE' })
      }
      const row = { endpoint: sub.endpoint, uid: s.user.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth, device_id: deviceIdOf(body.deviceId) || null }
      const r = await sbJson('/rest/v1/push_subs', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(row) })
      if (!r.ok) throw new Error('subscribe failed: ' + r.status)
      return h.json(200, { ok: true })
    },

    'GET /api/push/status': async (req, s, h) => {
      if (!s.user) return h.json(401, { error: 'not signed in' })
      const endpoint = new URL(req.url).searchParams.get('endpoint') || ''
      const r = await sbJson(`/rest/v1/push_subs?uid=eq.${enc(s.user.id)}&endpoint=eq.${enc(endpoint)}&select=device_id`)
      const row = r.ok && r.body?.[0]
      return h.json(200, row ? { subscribed: true, deviceId: row.device_id || null } : { subscribed: false })
    },

    'POST /api/push/unsubscribe': async (req, s, h) => {
      if (!s.user) return h.json(401, { error: 'not signed in' })
      const body = await h.readBody(req)
      if (typeof body.endpoint === 'string') await sbJson(`/rest/v1/push_subs?uid=eq.${enc(s.user.id)}&endpoint=eq.${enc(body.endpoint)}`, { method: 'DELETE' })
      return h.json(200, { ok: true })
    },

    'POST /api/push/test': async (req, s, h) => {
      if (!s.user) return h.json(401, { error: 'not signed in' })
      const S = await readState(s.user.id)
      await sendPush(s.user.id, testPush(langOfState(S)))
      return h.json(200, { ok: true })
    },

    'POST /api/push/rest-timer': async (req, s, h) => {
      if (!s.user) return h.json(401, { error: 'not signed in' })
      const body = await h.readBody(req)
      const raw = body.seconds
      const n = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN
      if (!(n >= 1)) return h.json(400, { error: 'seconds required' })
      const sec = Math.min(3600, Math.round(n))
      const S = await readState(s.user.id)
      const row = {
        uid: s.user.id, device_id: deviceIdOf(body.deviceId), due_at: new Date(Date.now() + sec * 1000).toISOString(),
        next: cleanNext(body.next) || null, lang: langOfState(S) || null
      }
      const r = await sbJson('/rest/v1/push_timers', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(row) })
      if (!r.ok) throw new Error('rest timer failed: ' + r.status)
      return h.json(200, { ok: true })
    },

    'POST /api/push/rest-timer/cancel': async (req, s, h) => {
      if (!s.user) return h.json(401, { error: 'not signed in' })
      const body = await h.readBody(req)
      const dev = deviceIdOf(body.deviceId)
      await sbJson(`/rest/v1/push_timers?uid=eq.${enc(s.user.id)}${dev ? `&device_id=eq.${enc(dev)}` : ''}`, { method: 'DELETE' })
      return h.json(200, { ok: true })
    },

    // Supabase's cron, never a browser: the shared secret is the only way in.
    'POST /api/push/tick': async (req, s, h) => {
      if (!sameSecret(req.headers.get('x-cron-secret'), cronSecret)) return h.json(403, { error: 'forbidden' })
      const what = new URL(req.url).searchParams.get('what') || 'all'
      const timers = await dueTimers()
      let reminders = 0
      if (what === 'all') {
        const r = await sbJson('/rest/v1/push_subs?select=uid')
        const uids = [...new Set((r.ok && Array.isArray(r.body) ? r.body : []).map(x => x.uid))]
        for (const uid of uids) {
          try { await remindersFor(uid); reminders++ } catch (e) { console.error('reminder tick', uid, e) }
        }
        if (announce && announceDue(announce.at, clock())) {
          for (const uid of uids) {
            try { await sendPush(uid, announce.payload) } catch (e) { console.error('announce', uid, e) }
          }
        }
      }
      let chat = 0
      try { chat = await onTick() } catch (e) { console.error('chat tick', e) }
      return h.json(200, { ok: true, timers, checked: reminders, chat })
    }
  }

  // Routes that need no session lookup (the tick and the public key).
  const noSession = new Set(['GET /api/push/public-key', 'POST /api/push/tick'])
  return { routes, noSession, sendPush }
}
