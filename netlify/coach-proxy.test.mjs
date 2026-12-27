import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanMessagesBody, makeCoachProxy, withKnowledge } from './coach-proxy.mjs'
import { KNOWLEDGE } from './knowledge.mjs'

const req = (body, method = 'POST') => new Request('https://gymtraack.netlify.app/api/coach/claude/v1/messages', {
  method, headers: { 'content-type': 'application/json', 'x-api-key': 'from-the-page' }, body: body == null ? undefined : JSON.stringify(body),
})
const user = { user: { id: 'u1' } }
const MSG = { model: 'claude-sonnet-5-5', max_tokens: 99999, messages: [{ role: 'user', content: 'hi' }], stream: true }

test('the body keeps the Messages API fields and caps max_tokens', () => {
  const out = cleanMessagesBody({ ...MSG, system: 'sys', temperature: 0.2, metadata: { x: 1 }, tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 9 }, { type: 'bash_20250124' }] })
  assert.deepEqual(out, {
    model: 'claude-sonnet-5-5', max_tokens: 16000, messages: MSG.messages, system: 'sys', stream: true, temperature: 0.2,
    tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 3 }],
  })
  assert.equal(cleanMessagesBody({ ...MSG, max_tokens: 2000 }).max_tokens, 2000)
})

test('only Claude models and a real message list go out', () => {
  assert.equal(cleanMessagesBody({ ...MSG, model: 'gpt-5' }), 'model not allowed')
  assert.equal(cleanMessagesBody({ ...MSG, model: 'claude-x/../../admin' }), 'model not allowed')
  assert.equal(cleanMessagesBody({ ...MSG, messages: [] }), 'messages required')
  assert.equal(cleanMessagesBody(null), 'body must be an object')
})

test('signed in, the key from the environment replaces whatever the page sent, and the stream comes back as is', async () => {
  const sent = []
  const fetchImpl = async (url, init) => {
    sent.push({ url, init })
    return new Response('event: message_start\ndata: {}\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }
  const { routes, enabled } = makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'sk-ant-server' }, fetchImpl })
  assert.equal(enabled, true)
  const res = await routes['POST /api/coach/claude/v1/messages'](req(MSG), user)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/event-stream')
  assert.equal(await res.text(), 'event: message_start\ndata: {}\n\n')
  assert.equal(sent[0].url, 'https://api.anthropic.com/v1/messages')
  assert.equal(sent[0].init.headers['x-api-key'], 'sk-ant-server')
  assert.equal(JSON.parse(sent[0].init.body).max_tokens, 16000)
})

test('nobody signed in, no key, or a bad body: nothing reaches Anthropic', async () => {
  const fetchImpl = async () => { throw new Error('must not call') }
  const on = makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl }).routes['POST /api/coach/claude/v1/messages']
  assert.equal((await on(req(MSG), { user: null })).status, 401)
  assert.equal((await on(req({ ...MSG, model: 'gpt-5' }), user)).status, 400)
  const off = makeCoachProxy({ env: {}, fetchImpl })
  assert.equal(off.enabled, false)
  assert.equal((await off.routes['POST /api/coach/claude/v1/messages'](req(MSG), user)).status, 503)
})

test('the model list keeps Claude models only', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ data: [{ id: 'claude-sonnet-5-5' }, { id: 'weird id' }] }), { status: 200 })
  const list = async env => (await makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'k', ...env }, fetchImpl }).routes['GET /api/coach/claude/v1/models'](req(null, 'GET'), user)).json()
  assert.deepEqual(await list({ COACH_MODELS: 'claude-haiku-5-5, claude-sonnet-5-5' }), { data: [{ id: 'claude-sonnet-5-5' }] })
  assert.deepEqual(await list({}), { data: [] })
})

test('the owner pays for the models they chose only, for a question of a normal size, and Anthropic\'s words about the account stay here', async () => {
  let sent = null, status = 200
  const fetchImpl = async (u, init) => { sent = JSON.parse(init.body); return new Response('{"error":{"message":"credit balance too low, key sk-ant-1"}}', { status }) }
  const ask = body => makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl }).routes['POST /api/coach/claude/v1/messages'](req(body), user)
  assert.equal((await ask({ ...MSG, model: 'claude-opus-5-5' })).status, 200)
  assert.equal(sent.model, 'claude-haiku-5-5')
  sent = null
  assert.equal((await ask({ ...MSG, messages: [{ role: 'user', content: 'x'.repeat(700 * 1024) }] })).status, 413)
  assert.equal(sent, null)
  status = 401
  const no = await ask(MSG)
  assert.equal(no.status, 503)
  assert.doesNotMatch(await no.text(), /credit|sk-ant/)
})

test('the knowledge base goes first in the system prompt, cached, whatever shape the prompt has', () => {
  const kb = { type: 'text', text: 'KB', cache_control: { type: 'ephemeral' } }
  assert.deepEqual(withKnowledge(undefined, 'KB'), [kb])
  assert.deepEqual(withKnowledge('sys', 'KB'), [kb, { type: 'text', text: 'sys' }])
  const blocks = [{ type: 'text', text: 'coach', cache_control: { type: 'ephemeral' } }]
  assert.deepEqual(withKnowledge(blocks, 'KB'), [kb, ...blocks])
  assert.equal(withKnowledge('sys', ''), 'sys')
})

test('the relay sends the knowledge base, unless COACH_KNOWLEDGE=off', async () => {
  assert.ok(KNOWLEDGE.length > 1000, 'the built knowledge base is not empty')
  const bodies = []
  const fetchImpl = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }) }
  const on = makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl })
  await on.routes['POST /api/coach/claude/v1/messages'](req({ ...MSG, system: 'coach' }), user)
  assert.equal(bodies[0].system[0].text, KNOWLEDGE)
  assert.equal(bodies[0].system[1].text, 'coach')
  const off = makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'k', COACH_KNOWLEDGE: 'off' }, fetchImpl })
  await off.routes['POST /api/coach/claude/v1/messages'](req({ ...MSG, system: 'coach' }), user)
  assert.equal(bodies[1].system, 'coach')
})

test('what an answer used of the key is counted, streamed or not, and the answer itself is untouched', async () => {
  const sse = 'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"cache_read_input_tokens":38000,"cache_creation_input_tokens":0,"output_tokens":1}}}\n\n' +
    'data: {"type":"content_block_delta","delta":{"text":"é, the \\"usage\\" word"}}\n\nevent: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":900}}\n\n'
  const run = async (text, stream, read = r => r.text(), status = 200) => {
    const used = []
    const bytes = new TextEncoder().encode(text)
    // In small pieces, cut anywhere: a line, or a letter, may come in two.
    const body = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); if (stream !== 'open') c.close() } })
    const { routes } = makeCoachProxy({ env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl: async () => new Response(body, { status }), onUse: async (...a) => { used.push(a) } })
    const res = await routes['POST /api/coach/claude/v1/messages'](req(MSG), user)
    return { got: await read(res), used }
  }
  const a = await run(sse, true)
  assert.equal(a.got, sse)
  assert.deepEqual(a.used, [['u1', 'claude-haiku-5-5', { input_tokens: 12, cache_read_input_tokens: 38000, cache_creation_input_tokens: 0, output_tokens: 900 }]])
  const whole = '{"content":[{"text":"hi"}],"usage":{"input_tokens":5,"output_tokens":7}}'
  const b = await run(whole, false)
  assert.equal(b.got, whole)
  assert.deepEqual(b.used[0][2], { input_tokens: 5, output_tokens: 7 })
  // The reader leaves halfway: what was used by then still counts, once.
  const c = await run(sse, 'open', async r => { const rd = r.body.getReader(); for (let i = 0; i < 30; i++) await rd.read(); await rd.cancel() })
  assert.equal(c.used.length, 1)
  assert.equal(c.used[0][2].input_tokens, 12)
  // An error answer, or no figures in it: nothing to count.
  assert.equal((await run('{"error":{"message":"overloaded"}}', false, r => r.text(), 529)).used.length, 0)
})
