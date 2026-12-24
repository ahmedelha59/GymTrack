// GymTrack: social profiles (docs/dev/SOCIAL_PROFILES.md): the calls to netlify/social-core.mjs and
// what this device knows of mine. `me` is undefined until asked, null while no profile is made.
import { create } from 'zustand'
import { api } from './api.js'
import { t } from './i18n.js'
import { isOn } from './modules.js'
import { socialStats } from './social-stats.ts'
import { todayISO } from './format.ts'

const post = (path, body) => api('/api/social/' + path, { method: 'POST', body: JSON.stringify(body || {}) })
const q = o => { const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString(); return s && '?' + s }

/** What a post can be given (netlify/social-core.mjs). */
export const POST_REACTIONS = ['💪', '🔥', '👏']

export const useSocial = create(() => ({ uid: '', me: undefined, posts: [], followers: 0, following: 0, requests: 0 }))

/* This device's note that the account has a profile: whether to send its numbers, the lifts picked
   for the top, and what was sent last. Without it an app that never made one asks nothing. */
const KEY = 'gt_social:'
const read = uid => { try { return JSON.parse(localStorage.getItem(KEY + uid)) || null } catch { return null } }
const write = (uid, v) => { try { v ? localStorage.setItem(KEY + uid, JSON.stringify(v)) : localStorage.removeItem(KEY + uid) } catch { /* private mode */ } }
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + ':' + s.length }

/** My numbers as others will see them: what a module switched off hides here stays hidden there. */
export function myStats(S, picks = []) {
  const s = socialStats(S, todayISO(), picks)
  if (!isOn(S, 'motivation')) s.streak = 0
  if (!isOn(S, 'strength')) delete s.level
  return s
}

export async function loadMe(uid) {
  const r = await api('/api/social/me')
  const me = r?.profile || null
  useSocial.setState({ uid, me, posts: r?.posts || [], followers: r?.followers || 0, following: r?.following || 0, requests: r?.requests || 0 })
  write(uid, me ? { ...(read(uid) || {}), picks: me.lifts || [] } : null)
  return me
}
export async function saveMe(uid, form, S) {
  const r = await api('/api/social/me', { method: 'PUT', body: JSON.stringify({ ...form, stats: myStats(S, form.lifts) }) })
  useSocial.setState({ uid, me: r.profile })
  write(uid, { picks: r.profile.lifts || [] })
  return r.profile
}
export async function dropMe(uid) {
  await api('/api/social/me', { method: 'DELETE' })
  write(uid, null)
  useSocial.setState({ me: null, posts: [], followers: 0, following: 0, requests: 0 })
}
let sending = ''
/** Sends my numbers when they changed since the last time. Quiet: tried again the next time. */
export async function syncStats(S, uid) {
  const had = uid ? read(uid) : null
  if (!had) return false
  const stats = myStats(S, had.picks || [])
  const key = hash(JSON.stringify(stats))
  if (had.sent === key || sending === key) return false
  sending = key
  try { await api('/api/social/stats', { method: 'PUT', body: JSON.stringify({ stats }) }) } catch { return false } finally { sending = '' }
  write(uid, { ...(read(uid) || had), sent: key })
  return true
}

export const loadPerson = id => api('/api/social/profile' + q({ u: id }))
export const loadPosts = async (id, before) => (await api('/api/social/posts' + q({ u: id, before })))?.posts || []
export const loadPeople = async (kind, u) => (await api('/api/social/people' + q({ kind, u })))?.people || []
export const find = text => api('/api/social/find' + q({ q: text }))
export const loadBlocked = async () => (await api('/api/social/blocked'))?.people || []
export const follow = async id => (await post('follow', { id }))?.rel || ''
export const unfollow = async id => (await post('unfollow', { id }), '')
export const accept = id => post('accept', { id })
export const refuse = id => post('refuse', { id })
export const block = id => post('block', { id })
export const unblock = id => post('unblock', { id })
export const report = body => post('report', body)
export const react = (id, emoji, on) => post('react', { id, emoji, on })
export const loadComments = async id => (await api('/api/social/comments' + q({ id })))?.comments || []
export const comment = (id, text) => post('comment', { id, text })
export const deleteComment = id => post('comment/delete', { id })
export async function publish(body) {
  const r = await post('post', body)
  useSocial.setState(s => ({ posts: [r.post, ...s.posts] }))
  return r.post
}
export async function deletePost(id) {
  await post('post/delete', { id })
  useSocial.setState(s => ({ posts: s.posts.filter(p => p.id !== id) }))
}

/** The server's refusal in the UI language. */
export function socialError(e) {
  switch (e?.data?.code) {
    case 'handle': return t('3 to 20 characters: letters, numbers, dots and underscores.')
    case 'taken': return t('This username is taken.')
    case 'already': return t('This workout is already on your profile.')
    case 'no-profile': return t('Create your profile')
    case 'too-many': return t('That is a lot for one day. Try again tomorrow.')
    case 'not-found': return t('This is not available any more.')
    default: return t('Could not reach GymTrack. Try again.')
  }
}
