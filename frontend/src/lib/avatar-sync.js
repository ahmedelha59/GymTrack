// GymTrack: your profile picture, for your gymbros. The picture itself stays in the device's media
// store (lib/avatar.js); what the chat shows others is a copy on the server
// (netlify/profile-core.mjs), sent here whenever the picture changes: a photo as a small data URL,
// a built-in icon by its id, or nothing.
import { avatarOf } from './avatar.js'
import { api } from './api.js'
import { mediaStore } from './media-store.js'

const SENT = 'gt_av_sent:'

/** What the server should hold for this profile: a key to compare, and the body to send. */
export function avatarTarget(S) {
  const a = avatarOf(S)
  if (a?.type === 'photo') return { key: 'p:' + a.m.hash, hash: a.m.hash }
  if (a?.type === 'preset') return { key: 's:' + a.id, body: { preset: a.id } }
  return { key: 'none', body: {} }
}

export async function blobToDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return `data:${blob.type || 'image/webp'};base64,${btoa(bin)}`
}

/**
 * Sends the picture when it differs from what was last sent for this account. Quiet on failure:
 * it is tried again the next time the app opens or the picture changes.
 */
export async function syncAvatar(S, uid, { store = mediaStore, call = api, storage = globalThis.localStorage } = {}) {
  if (!uid) return false
  const target = avatarTarget(S)
  let last = null
  try { last = storage?.getItem(SENT + uid) } catch {}
  if (last === target.key) return false
  let body = target.body
  if (target.hash) {
    const rec = await store.get(target.hash).catch(() => null)
    if (!rec?.blob) return false
    body = { photo: await blobToDataUrl(rec.blob.type ? rec.blob : new Blob([rec.blob], { type: rec.mime || 'image/webp' })) }
  }
  try {
    await call('/api/profile/avatar', { method: 'PUT', body: JSON.stringify(body) })
    try { storage?.setItem(SENT + uid, target.key) } catch {}
    return true
  } catch { return false }
}
