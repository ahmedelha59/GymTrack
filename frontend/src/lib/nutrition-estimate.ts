// GymTrack: a meal's calories and protein estimated by the coach's model, through the server's
// relay (netlify/coach-proxy.mjs adds the Claude key; the page never holds it). One short call,
// numbers only; the answer is read by parseEstimate (lib/nutrition.ts), and the person corrects it.
import { GYMTRACK_MODEL, relayBase } from './coach-gymtrack.js'
import { estimatePrompt, parseEstimate, type Estimate } from './nutrition.ts'

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>

/** The text blocks of a Messages API answer, joined. */
export function answerText(data: unknown): string {
  const content = (data as { content?: unknown })?.content
  if (!Array.isArray(content)) return ''
  return content.filter(b => b && (b as { type?: unknown }).type === 'text').map(b => String((b as { text?: unknown }).text ?? '')).join('\n')
}

export async function estimateMeal(meal: string, { lang = 'fr', fetchImpl = globalThis.fetch as unknown as FetchLike, base = relayBase() } = {}): Promise<Estimate | { error: string }> {
  const text = String(meal || '').trim()
  if (!text) return { error: 'empty' }
  let r
  try {
    r = await fetchImpl(base + '/v1/messages', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-gt-for': 'meal' },
      body: JSON.stringify({ model: GYMTRACK_MODEL, max_tokens: 1500, messages: [{ role: 'user', content: estimatePrompt(text, lang) }] }),
    })
  } catch { return { error: 'offline' } }
  if (!r.ok) return { error: r.status === 401 ? 'signed-out' : r.status === 402 ? 'pro' : 'server' }
  let data
  try { data = await r.json() } catch { return { error: 'server' } }
  return parseEstimate(answerText(data), text) || { error: 'unreadable' }
}
