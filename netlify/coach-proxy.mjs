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
export function cleanMessagesBody(body, { maxTokens = 16000 } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body must be an object'
  if (typeof body.model !== 'string' || !MODEL.test(body.model)) return 'model not allowed'
  if (!Array.isArray(body.messages) || !body.messages.length) return 'messages required'
  const out = {
    model: body.model,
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

export function makeCoachProxy({ env, fetchImpl = globalThis.fetch }) {
  const key = String(env.ANTHROPIC_API_KEY || '').trim()
  const maxTokens = Math.max(1024, Math.min(64000, Number(env.COACH_MAX_TOKENS) || 16000))
  // COACH_KNOWLEDGE=off sends the Coach's prompt alone.
  const knowledge = String(env.COACH_KNOWLEDGE || '').toLowerCase() === 'off' ? '' : KNOWLEDGE
  const refuse = (status, error) => new Response(JSON.stringify({ type: 'error', error: { type: 'gymtrack', message: error } }), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
  const headers = { 'x-api-key': key, 'anthropic-version': VERSION, 'content-type': 'application/json' }

  return {
    enabled: !!key,
    routes: {
      'POST /api/coach/claude/v1/messages': async (req, s) => {
        if (!s.user) return refuse(401, 'not signed in')
        if (!key) return refuse(503, 'the Coach has no Claude key on this server')
        let body
        try { body = await req.json() } catch { return refuse(400, 'bad JSON') }
        const clean = cleanMessagesBody(body, { maxTokens })
        if (typeof clean === 'string') return refuse(400, clean)
        if (knowledge) clean.system = withKnowledge(clean.system, knowledge)
        const up = await fetchImpl(ANTHROPIC + '/v1/messages', { method: 'POST', headers, body: JSON.stringify(clean), signal: req.signal })
        // Streamed or not, the body goes back as it comes: the adapter reads either.
        return new Response(up.body, {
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
        if (!up.ok) return refuse(up.status, data?.error?.message || 'models unavailable')
        const list = (data?.data || []).filter(m => m && MODEL.test(String(m.id)))
        return new Response(JSON.stringify({ data: list }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
      },
    },
  }
}
