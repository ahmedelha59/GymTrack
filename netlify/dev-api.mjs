// Local stand-in for the Netlify Function: serves /api/* on :3000, where the Vite dev server
// already proxies it (frontend/vite.config.js). Reads its settings from netlify/.env, which is
// gitignored and holds the Supabase secret key: never commit it.
//   node netlify/dev-api.mjs
import http from 'node:http'
import fs from 'node:fs'
import { makeHandler } from './api-core.mjs'

const envFile = new URL('./.env', import.meta.url)
const env = { ...process.env }
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m && m[2] && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const handle = makeHandler(env)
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
