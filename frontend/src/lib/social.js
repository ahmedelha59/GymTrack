// GymTrack: social profiles (docs/dev/SOCIAL_PROFILES.md): the calls to netlify/social-core.mjs and
// what this device knows of mine. `me` is undefined until asked, null while no profile is made.
import { create } from 'zustand'
import { api } from './api.js'
import { t } from './i18n.js'
import { isOn } from './modules.js'
import { socialStats } from './social-stats.ts'
import { todayISO } from './format.ts'
import { HANDLE_MIN } from './handle.js'

const post = (path, body) => api('/api/social/' + path, { method: 'POST', body: JSON.stringify(body || {}) })
const q = o => { const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString(); return s && '?' + s }

/** What a post can be given (netlify/social-core.mjs). */
export const POST_REACTIONS = ['💪', '🔥', '👏']

// The feed: posts newest first (null until read), their authors by id, people I may know, and how
// much is new under the bell. `off`: the last read failed and this is what was kept.
const NO_FEED = { uid: '', posts: null, by: {}, people: [], unread: 0, at: 0, more: false, off: false }
export const useFeed = create(() => ({ ...NO_FEED }))

// Mine. `posts` is null until read; a count is undefined until known.
const NO_ME = { uid: '', me: undefined, posts: null, followers: undefined, following: undefined, requests: 0 }
export const useSocial = create(() => ({ ...NO_ME }))

// My sessions done together, battles or not (lib/battles.ts); null until read.
export const useTogether = create(() => ({ uid: '', list: null, off: false }))
export async function loadTogether(uid) {
  if (!uid) return []
  if (useTogether.getState().uid !== uid) useTogether.setState({ uid, list: null, off: false })
  try {
    const list = (await api('/api/social/together'))?.sessions || []
    if (useTogether.getState().uid === uid) useTogether.setState({ list, off: false })
    return list
  } catch (e) { if (useTogether.getState().uid === uid) useTogether.setState({ off: true }); throw e }
}

/* This device's note that the account has a profile: whether to send its numbers, the lifts picked
   for the top, and what was sent last. Without it an app that never made one asks nothing. And the
   profile itself as last read (`kept`), so that it opens at once and is only brought up to date by
   the server's answer. */
const KEY = 'gt_social:'
const read = uid => { try { return JSON.parse(localStorage.getItem(KEY + uid)) || null } catch { return null } }
const write = (uid, v) => { try { v ? localStorage.setItem(KEY + uid, JSON.stringify(v)) : localStorage.removeItem(KEY + uid) } catch { /* private mode */ } }
const KEPT_POSTS = 10
useSocial.subscribe(s => {
  if (!s.uid || !s.me) return
  const { me, posts, followers, following, requests } = s
  write(s.uid, { ...(read(s.uid) || {}), picks: me.lifts || [], kept: { me, posts: posts && posts.slice(0, KEPT_POSTS), followers, following, requests } })
})
/** The profile as this device last saw it, before anything is asked. False when it never did. */
export function warmMe(uid) {
  if (useSocial.getState().uid === uid) return true
  const kept = read(uid)?.kept
  useSocial.setState({ ...NO_ME, ...(kept?.me ? { ...kept, uid } : {}) })
  return !!kept?.me
}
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
  if (!me) write(uid, null)
  return me
}
export async function saveMe(uid, form, S) {
  const r = await api('/api/social/me', { method: 'PUT', body: JSON.stringify({ ...form, stats: myStats(S, form.lifts) }) })
  // A profile just made has nobody and nothing yet.
  useSocial.setState(s => ({ ...(s.uid === uid && s.me ? {} : { ...NO_ME, posts: [], followers: 0, following: 0 }), uid, me: r.profile }))
  write(uid, { ...read(uid), sent: undefined })
  return r.profile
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

/* The last feed read, kept on this device so that Home has something to show offline. */
const FEED = 'gt_feed:'
const keepFeed = () => { const { uid, posts, by, people } = useFeed.getState(); try { localStorage.setItem(FEED + uid, JSON.stringify({ posts: (posts || []).slice(0, 20), by, people })) } catch { /* private mode, or full */ } }
/** Signed out: nothing of the account or of other people stays on the device. */
export function forgetFeed() {
  useFeed.setState({ ...NO_FEED })
  useSocial.setState({ ...NO_ME })
  useTogether.setState({ uid: '', list: null, off: false })
  people.clear()
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(FEED) || k.startsWith(KEY)) localStorage.removeItem(k) } catch { /* private mode */ }
}
const byId = list => Object.fromEntries((list || []).map(c => [c.id, c]))
/** Home's one call: the newest posts, or the page after the last one shown. */
export async function loadFeed(uid, { older = false } = {}) {
  const had = useFeed.getState()
  if (had.uid !== uid) {
    let kept = null
    try { kept = JSON.parse(localStorage.getItem(FEED + uid)) } catch { /* none */ }
    useFeed.setState({ ...NO_FEED, uid, ...(Array.isArray(kept?.posts) ? { posts: kept.posts, by: kept.by || {}, people: kept.people || [] } : {}) })
  }
  const last = older ? had.posts?.at(-1)?.at : 0
  try {
    const r = await api('/api/social/feed' + q({ before: last }))
    if (useFeed.getState().uid !== uid) return
    if (last) {
      useFeed.setState(s => ({ posts: [...s.posts, ...r.posts.filter(p => !s.posts.some(x => x.id === p.id))], by: { ...s.by, ...byId(r.by) }, more: !!r.more }))
      return
    }
    useFeed.setState({ posts: r.posts || [], by: byId(r.by), people: r.people || [], unread: r.unread || 0, more: !!r.more, at: Date.now(), off: false })
    keepFeed()
    const me = r.me || null, more = { me, requests: r.requests || 0, following: r.following || 0, followers: r.followers || 0 }
    useSocial.setState(s => (s.uid === uid ? more : { ...NO_ME, uid, ...more }))
    if (!me) write(uid, null)
  } catch (e) {
    if (!last && useFeed.getState().uid === uid) useFeed.setState({ off: true, at: Date.now() })
    throw e
  }
}
/** A post changed under the reader's hand (a reaction, a comment): wherever it shows. */
export function patchPost(id, patch) {
  const f = l => l && l.map(p => (p.id === id ? { ...p, ...patch } : p))
  useFeed.setState(s => ({ posts: f(s.posts) }))
  useSocial.setState(s => ({ posts: f(s.posts) }))
}
export const loadPost = id => api('/api/social/post' + q({ id }))
export const loadActivity = async () => (await api('/api/social/activity'))?.items || []
export async function markSeen() { useFeed.setState({ unread: 0 }); await post('seen') }
/** Someone's posts out of my feed ('feed'), or someone never proposed again ('suggest'). */
export async function hide(id, kind, on = true) {
  await post('hide', { id, kind, on })
  if (on) useFeed.setState(s => (kind === 'feed' ? { posts: s.posts && s.posts.filter(p => p.uid !== id) } : { people: s.people.filter(p => p.id !== id) }))
  keepFeed()
}

// The profiles opened since the app started: opened again, one shows at once while it is read anew.
const people = new Map()
export const seenPerson = id => people.get(id) || null
export async function loadPerson(id) {
  try { const p = await api('/api/social/profile' + q({ u: id })); people.set(id, p); return p } catch (e) { if (e?.status) people.delete(id); throw e }
}
export const loadPosts = async (id, before) => (await api('/api/social/posts' + q({ u: id, before })))?.posts || []
export const loadPeople = async (kind, u) => (await api('/api/social/people' + q({ kind, u })))?.people || []
export const find = text => api('/api/social/find' + q({ q: text }))
export const loadBlocked = async () => (await api('/api/social/blocked'))?.people || []
/** Gymbros: I follow them and they follow me. `rel` is what I am to them, `back` that they follow me. */
export const isGymbro = p => p?.rel === 'ok' && !!p.back
/** { rel: 'ok' | 'pending', gymbro?: true }: `gymbro` when this makes us follow each other. */
export const follow = async id => (await post('follow', { id })) || {}
export const unfollow = async id => (await post('unfollow', { id }), '')
export const accept = id => post('accept', { id })
export const refuse = id => post('refuse', { id })
export async function block(id) {
  await post('block', { id })
  useFeed.setState(s => ({ posts: s.posts && s.posts.filter(p => p.uid !== id), people: s.people.filter(p => p.id !== id) }))
  keepFeed()
}
/** My name in someone's post: yes, or taken out of it. Its author can take a name out of theirs too. */
export async function tagPost(id, yes) {
  await post('tag', { id, yes })
  if (yes) return
  const uid = useSocial.getState().uid
  const f = l => l && l.filter(p => p.id !== id || p.uid === uid).map(p => (p.id === id ? { ...p, with: undefined, ask: undefined, duo: undefined } : p))
  useSocial.setState(s => ({ posts: f(s.posts) }))
  patchPost(id, { with: undefined, ask: undefined, duo: undefined })
}
export const unblock = id => post('unblock', { id })
export const report = body => post('report', body)
export const react = (id, emoji, on) => post('react', { id, emoji, on })
export const loadComments = async id => (await api('/api/social/comments' + q({ id })))?.comments || []
export const comment = (id, text) => post('comment', { id, text })
export const deleteComment = id => post('comment/delete', { id })
export async function publish(body) {
  const r = await post('post', body)
  useSocial.setState(s => ({ posts: [r.post, ...(s.posts || [])] }))
  if (body.pid) useTogether.setState(s => ({ list: s.list && s.list.map(x => (x.id === body.pid ? { ...x, sent: true } : x)) }))
  const { uid, me } = useSocial.getState()
  useFeed.setState(s => (s.uid === uid && s.posts ? { posts: [r.post, ...s.posts], by: { ...s.by, [uid]: { id: uid, handle: me?.handle || '' } } } : {}))
  return r.post
}
export async function deletePost(id) {
  await post('post/delete', { id })
  useSocial.setState(s => ({ posts: s.posts && s.posts.filter(p => p.id !== id) }))
  useFeed.setState(s => ({ posts: s.posts && s.posts.filter(p => p.id !== id) }))
}

/** The server's refusal in the UI language. */
export function socialError(e) {
  switch (e?.data?.code) {
    case 'handle': return t('At least {0} characters. Letters, numbers, dots and underscores.', HANDLE_MIN)
    case 'reserved': return t('This username is reserved.')
    case 'taken': return t('This username is taken.')
    case 'already': return t('This workout is already on your profile.')
    case 'no-profile': return t('Create your profile')
    case 'too-many': return t('That is a lot for one day. Try again tomorrow.')
    case 'not-found': return t('This is not available any more.')
    default: return t('Could not reach GymTrack. Try again.')
  }
}
