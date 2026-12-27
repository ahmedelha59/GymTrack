// GymTrack: the Coach's road to Claude. The app runs openGym's own Coach pipeline in the page
// (frontend/src/lib/coach-local.js, the code the phones run with their own key) and points its
// Anthropic adapter here instead of at api.anthropic.com. This relay adds the key, which lives
// only in Netlify's environment (ANTHROPIC_API_KEY), never in the page.
//
// What it lets through, and nothing else:
//   - a signed-in user (the session cookie), so the key cannot be spent by a stranger;
//   - Claude models, the Messages API shape (model, max_tokens, system, messages, stream,
//     temperature, the web search tool), with max_tokens capped (COACH_MAX_TOKENS, 16000);
//   - the knowledge base (knowledge/*.md) put in front of the system prompt, cached;
//   - the answer streamed straight back (a Netlify Function may run 60 s: the stream keeps the
//     wait a live connection, and the Coach's pipeline retries a dropped one).

import { KNOWLEDGE } from './knowledge.mjs'

const ANTHROPIC = 'https://api.anthropic.com'
const VERSION = '2023-06-01'
const MODEL = /^claude-[a-z0-9.-]{1,60}$/
const TOOL_TYPE = /^web_search_\d{8}$/
// What the owner pays for: the models anyone signed in may use (COACH_MODELS, comma-separated; the
// first one answers for any other), and how much text one question may carry. How many questions a
// day is security-core.mjs LIMITS.
export const COACH_MODELS = ['claude-haiku-5-5']
const MAX_QUESTION = 600 * 1024

/**
 * The knowledge base (knowledge/*.md, built into knowledge.mjs by scripts/build-knowledge.mjs) as
 * the first system block, ahead of the Coach's own prompt. It is the same text on every call, so
 * it is marked for prompt caching: after the first call it is read from the cache at a tenth of
 * the price.
 */
export function withKnowledge(system, knowledge = KNOWLEDGE) {
  if (!knowledge) return system
  const block = { type: 'text', text: knowledge, cache_control: { type: 'ephemeral' } }
  if (Array.isArray(system)) return [block, ...system]
  if (typeof system === 'string' && system) return [block, { type: 'text', text: system }]
  return [block]
}

/** The request body as it may leave for Anthropic, or an error string. */
export function cleanMessagesBody(body, { maxTokens = 16000, models = null } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body must be an object'
  if (typeof body.model !== 'string' || !MODEL.test(body.model)) return 'model not allowed'
  if (!Array.isArray(body.messages) || !body.messages.length) return 'messages required'
  const out = {
    model: !models || models.includes(body.model) ? body.model : models[0],
    max_tokens: Math.max(1, Math.min(maxTokens, Math.round(Number(body.max_tokens) || maxTokens))),
    messages: body.messages,
  }
  if (body.system != null) out.system = body.system
  if (body.stream === true) out.stream = true
  if (typeof body.temperature === 'number') out.temperature = body.temperature
  if (Array.isArray(body.tools)) {
    const tools = body.tools.filter(t => t && typeof t.type === 'string' && TOOL_TYPE.test(t.type))
      .map(t => ({ type: t.type, name: 'web_search', max_uses: Math.min(3, Number(t.max_uses) || 3) }))
    if (tools.length) out.tools = tools
  }
  return out
}

/**
 * Claude's answer, passed on untouched while its `usage` is read on the way (the tokens it cost).
 * `done(usage)` runs once, when the answer ends or the reader leaves, before the connection closes.
 */
export function countUsage(body, done) {
  const reader = body.getReader(), dec = new TextDecoder()
  let text = '', usage = null, told = false
  const read = o => { const u = o?.usage || o?.message?.usage; if (u && typeof u === 'object') usage = { ...usage, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) } }
  // A stream: one JSON per `data:` line. Not streamed: the whole body is one.
  const lines = end => {
    if (/^\s*\{/.test(text)) { if (end) { try { read(JSON.parse(text)) } catch {} } return }
    const parts = text.split('\n')
    text = end ? '' : parts.pop()
    for (const l of parts) if (l.startsWith('data:') && l.includes('"usage"')) { try { read(JSON.parse(l.slice(5))) } catch {} }
  }
  const finish = async () => { if (told) return; told = true; lines(true); if (usage) await done(usage).catch(() => {}) }
  return new ReadableStream({
    async pull(c) {
      let r
      try { r = await reader.read() } catch (e) { await finish(); return c.error(e) }
      if (r.done) { await finish(); return c.close() }
      text += dec.decode(r.value, { stream: true })
      lines(false)
      c.enqueue(r.value)
    },
    async cancel(why) { await Promise.all([reader.cancel(why).catch(() => {}), finish()]) }
  })
}

export function makeCoachProxy({ env, fetchImpl = globalThis.fetch, onUse = null, gate = async () => '' }) {
  const key = String(env.ANTHROPIC_API_KEY || '').trim()
  const maxTokens = Math.max(1024, Math.min(64000, Number(env.COACH_MAX_TOKENS) || 16000))
  const own = String(env.COACH_MODELS || '').split(',').map(m => m.trim()).filter(m => MODEL.test(m))
  const models = own.length ? own : COACH_MODELS
  // COACH_KNOWLEDGE=off sends the Coach's prompt alone.
  const knowledge = String(env.COACH_KNOWLEDGE || '').toLowerCase() === 'off' ? '' : KNOWLEDGE
  const refuse = (status, error) => new Response(JSON.stringify({ type: 'error', error: { type: 'gymtrack', message: error } }), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
  const headers = { 'x-api-key': key, 'anthropic-version': VERSION, 'content-type': 'application/json' }

  // Anthropic refusing the key, or the account, is the owner's to fix: the reader is not told more.
  const upstream = status => [401, 402, 403].includes(status)

  return {
    enabled: !!key,
    refuse,
    routes: {
      'POST /api/coach/claude/v1/messages': async (req, s) => {
        if (!s.user) return refuse(401, 'not signed in')
        if (!key) return refuse(503, 'the Coach has no Claude key on this server')
        let body
        try {
          const text = await req.text()
          if (text.length > MAX_QUESTION) return refuse(413, 'too much text for one question')
          body = JSON.parse(text)
        } catch { return refuse(400, 'bad JSON') }
        const clean = cleanMessagesBody(body, { maxTokens, models })
        if (typeof clean === 'string') return refuse(400, clean)
        // Switched off, this person's own limit, or the month's budget (admin-core.mjs coachGate).
        const no = await gate(s.user, req.headers.get('x-gt-for') === 'meal')
        // 402, not to be tried again: the app shows what a subscription gives (lib/pro.ts).
        if (no.startsWith('pro')) return refuse(402, 'gt-pro')
        if (no) return no === 'limit' ? refuse(429, 'too many questions for today, try again tomorrow') : refuse(503, 'the Coach is not available right now')
        if (knowledge) clean.system = withKnowledge(clean.system, knowledge)
        const up = await fetchImpl(ANTHROPIC + '/v1/messages', { method: 'POST', headers, body: JSON.stringify(clean), signal: req.signal })
        if (upstream(up.status)) {
          console.error('coach: Anthropic said', up.status, (await up.text().catch(() => '')).slice(0, 300))
          return refuse(503, 'the Coach is not available right now')
        }
        // Streamed or not, the body goes back as it comes: the adapter reads either.
        const out = up.ok && up.body && onUse ? countUsage(up.body, usage => onUse(s.user.id, clean.model, usage)) : up.body
        return new Response(out, {
          status: up.status,
          headers: { 'Content-Type': up.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' },
        })
      },
      // The setup's model list: Anthropic's, Claude models only.
      'GET /api/coach/claude/v1/models': async (req, s) => {
        if (!s.user) return refuse(401, 'not signed in')
        if (!key) return refuse(503, 'the Coach has no Claude key on this server')
        const up = await fetchImpl(ANTHROPIC + '/v1/models?limit=100', { headers })
        const data = await up.json().catch(() => null)
        if (!up.ok) return refuse(upstream(up.status) ? 503 : up.status, 'models unavailable')
        const list = (data?.data || []).filter(m => m && models.includes(String(m.id)))
        return new Response(JSON.stringify({ data: list }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
      },
    },
  }
}
