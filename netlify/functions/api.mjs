// Netlify entry point: every /api/* request lands here (netlify/api-core.mjs does the work).
import webpush from 'web-push'
import { makeHandler } from '../api-core.mjs'

const env = process.env
let send
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(env.VAPID_SUBJECT || 'https://gymtraack.netlify.app', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY)
  // urgency high: iOS and Android throttle low-urgency pushes harder (as api/server.js sends them).
  send = (sub, body) => webpush.sendNotification(sub, body, { urgency: 'high', timeout: 5000 })
}

const handle = makeHandler(env, globalThis.fetch, { send })

export default req => handle(req)

// One address may make 300 calls a minute, stopped by Netlify before the function runs (and is
// billed). Finer limits, per account and per route, are in security-core.mjs.
export const config = { path: '/api/*', rateLimit: { windowLimit: 300, windowSize: 60, aggregateBy: ['ip', 'domain'] } }
