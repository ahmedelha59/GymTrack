// Local stand-in for the Netlify Function: serves /api/* on :3000, where the Vite dev server
// already proxies it (frontend/vite.config.js). Reads its settings from netlify/.env, which is
// gitignored and holds the Supabase secret key: never commit it.
//   node netlify/dev-api.mjs
import http from 'node:http'
import fs from 'node:fs'
import webpush from 'web-push'
import { makeHandler } from './api-core.mjs'

const envFile = new URL('./.env', import.meta.url)
const env = { ...process.env }
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m && m[2] && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
let send
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(env.VAPID_SUBJECT || 'https://gymtraack.netlify.app', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY)
  send = (sub, body) => webpush.sendNotification(sub, body, { urgency: 'high', timeout: 5000 })
}
const handle = makeHandler(env, globalThis.fetch, {
  send,
  // The page is served by Vite (:5173) or, for a phone, by Tailscale: another origin than this one.
  // Vite's proxy names one fixed origin for every page it serves (apiOrigin in vite.config.js).
  trusted: o => o === (env.API_ORIGIN || 'http://localhost:8080') || /^http:\/\/(localhost|127\.0\.0\.1|100\.\d+\.\d+\.\d+):5173$|^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(o)
})
const port = Number(env.PORT) || 3000

http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = chunks.length ? Buffer.concat(chunks) : undefined
  const r = await handle(new Request('http://localhost:' + port + req.url, {
    method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body
  }))
  const headers = Object.fromEntries(r.headers)
  const cookies = r.headers.getSetCookie?.() || []
  if (cookies.length) headers['set-cookie'] = cookies
  res.writeHead(r.status, headers)
  res.end(Buffer.from(await r.arrayBuffer()))
}).listen(port, '127.0.0.1', () => console.log('GymTrack api on http://127.0.0.1:' + port))
