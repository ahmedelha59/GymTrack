// @vitest-environment happy-dom
// GymTrack: the feed, a post on its own and the activity list, over a stand-in for the server.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ calls: [], answer: () => ({}) }))
vi.mock('../lib/api.js', async original => ({ ...(await original()), api: vi.fn(async (path, o = {}) => {
  const body = o.body ? JSON.parse(o.body) : undefined
  server.calls.push([o.method || 'GET', path, body])
  return server.answer(o.method || 'GET', path, body)
}) }))
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useSocial, useFeed, forgetFeed } from '../lib/social.js'
import { todayISO } from '../lib/format.ts'
import { NEWS } from '../lib/gt-news.js'
import Feed from './Feed.jsx'
import Post from './Post.jsx'
import Activity from './Activity.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const ME = { handle: 'ahmed', bio: '', visibility: 'public', lifts: [] }
const at = Date.now() - 2 * 3600e3
const post = (id, uid, more = {}) => ({ id, uid, body: '', audience: 'all', at, re: {}, my: [], com: 0, data: { title: 'Legs', d: todayISO(), dur: 65, vol: 12400, sets: 19, unit: 'kg', prs: [], ...more.data }, ...more.top })
const SQUAT = { id: '0043', w: 180, u: 'kg', r: 1, up: 10 }
const BY = [{ id: 'y', handle: 'yanis' }, { id: 'me', handle: 'ahmed' }]
const LUCAS = { id: 'l', handle: 'lucas', rel: '', why: { k: 'via', n: 3, by: ['yanis', 'sarah'] } }
const page = (posts, more = {}) => ({ posts, by: BY, people: [LUCAS], me: ME, unread: 2, following: 1, requests: 0, more: false, ...more })
let host, root, before, where, visit = 0
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
function Sheets() { return useUI(s => s.sheets).map(x => <div key={x.id} className="sheet">{x.render(() => useUI.getState().closeSheet(x.id))}</div>) }
function Where() { where = useLocation().pathname + useLocation().search; return null }
const open = async to => {
  await act(async () => root.render(<MemoryRouter key={++visit} initialEntries={[to]}><Where /><Routes>
    <Route path="/home" element={<Feed />} /><Route path="/p/:id" element={<Post />} /><Route path="/activity" element={<Activity />} /><Route path="*" element={<i />} />
  </Routes><Sheets /></MemoryRouter>))
  await settle()
}
const btn = text => [...document.querySelectorAll('button')].reverse().find(b => b.textContent.trim() === text || b.getAttribute('aria-label') === text)
const click = async el => { expect(el).toBeTruthy(); await act(async () => el.click()); await settle() }
const sent = path => server.calls.filter(c => c[1] === path && c[0] === 'POST').map(c => c[2])
const reads = () => server.calls.filter(c => c[1].startsWith('/api/social/feed')).map(c => c[1])

beforeEach(() => {
  before = useStore.getState()
  localStorage.clear()
  server.calls.length = 0
  server.answer = () => ({})
  forgetFeed()
  useSocial.setState({ uid: '', me: undefined, posts: [], followers: 0, following: 0, requests: 0 })
  useUI.setState({ sheets: [] })
  useStore.setState({ S: { ...JSON.parse(JSON.stringify(DEF)), newsSeen: NEWS }, user: { id: 'me', name: 'Ahmed' }, ready: true })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); useStore.setState({ S: before.S, user: before.user, ready: before.ready }) })

it('shows the posts read in one call, the record big, and people to follow with a reason', async () => {
  server.answer = (m, p) => (p === '/api/social/feed' ? page([post('p1', 'y', { data: { prs: [SQUAT] } })]) : { rel: 'ok' })
  await open('/home')
  expect(reads()).toEqual(['/api/social/feed'])
  // My numbers go up once; nothing else is asked.
  expect(server.calls.filter(c => c[1].startsWith('/api/social')).map(c => c[1])).toEqual(['/api/social/feed', '/api/social/stats'])
  expect(host.querySelector('.pf-prs').textContent).toContain('180 kg × 1')
  expect(host.querySelector('.pf-prs em').textContent).toBe('+10 kg')
  expect(host.querySelector('.fd-pc').textContent).toContain('Followed by yanis, sarah and 1 other')
  expect(btn('Activity (2)')).toBeTruthy()
  expect(host.textContent).toContain('You are up to date')
  await click(host.querySelector('.fd-pc .pf-follow'))
  expect(sent('/api/social/follow')).toEqual([{ id: 'l' }])
  expect(host.querySelector('.fd-pc .pf-follow').textContent).toBe('You follow them')
  await click(btn('Do not suggest lucas again'))
  expect(sent('/api/social/hide')).toEqual([{ id: 'l', kind: 'suggest', on: true }])
  expect(host.querySelector('.fd-pc')).toBeFalsy()
})

it('coming back within a minute reads nothing again; the next page starts after the last post', async () => {
  server.answer = (m, p) => (p.includes('before') ? { posts: [post('p9', 'y')], by: BY, more: false } : page(Array.from({ length: 20 }, (_, i) => post('p' + i + 'x', 'y')), { more: true }))
  await open('/home'); await open('/x'); await open('/home')
  expect(reads()).toEqual(['/api/social/feed'])
  await click(btn('Older posts'))
  expect(reads()[1]).toBe('/api/social/feed?before=' + at)
  expect(host.querySelectorAll('.pf-post').length).toBe(21)
  expect(btn('Older posts')).toBeFalsy()
})

it('nobody followed yet: a word, people to start with, and my own posts below', async () => {
  server.answer = () => page([post('p1', 'me', { top: { wid: 'w' } })], { following: 0 })
  await open('/home')
  expect(host.textContent).toContain('Your feed fills up with your friends')
  expect(host.textContent).toContain('Start with them')
  expect(host.querySelectorAll('.pf-post').length).toBe(1)
  expect(host.textContent).not.toContain('You are up to date')
})

it('offline: the last feed read is still there, and nothing of it is left once signed out', async () => {
  server.answer = () => page([post('p1', 'y')])
  await open('/home')
  useFeed.setState({ uid: '', posts: null, at: 0 })
  server.answer = () => { throw new Error('down') }
  await open('/x'); await open('/home')
  expect(host.querySelectorAll('.pf-post').length).toBe(1)
  expect(host.textContent).toContain('You are offline')
  await act(async () => useStore.setState({ user: null })); await settle()
  expect(host.querySelector('.pf-post')).toBeFalsy()
  expect(btn('Create an account')).toBeTruthy()
  expect(Object.keys(localStorage).filter(k => k.startsWith('gt_feed'))).toEqual([])
})

it('today’s session goes from Done to Publish, and leaves once it is published', async () => {
  const w = { id: 'w1', d: todayISO(), name: 'Upper 2', start: 1, end: 2, prs: ['0025'], entries: [{ id: '0025', sets: [{ w: 100, r: 5, done: true }] }] }
  useStore.setState({ S: { ...useStore.getState().S, workouts: [w], routines: [{ id: 'r', name: 'x', ex: [] }] } })
  server.answer = (m, p, b) => (p === '/api/social/post' ? { post: post('new', 'me', { top: { wid: b.wid }, data: b.data }) } : page([]))
  await open('/home')
  expect(host.querySelector('.fd-day').textContent).toBe('Upper 2Done, 1 record beatenPublish')
  await click(btn('Publish'))
  await click([...document.querySelectorAll('.sheet button')].find(b => b.textContent === 'Publish'))
  expect(sent('/api/social/post')[0]).toMatchObject({ wid: 'w1' })
  expect(host.querySelector('.fd-day')).toBeFalsy()
  expect(host.querySelector('.pf-post').textContent).toContain('100 kg × 5')
})

it('a whole workout goes into my routines, without its weights', async () => {
  const ex = [['0025', 80], ['0043', 120], ['0032', 140], ['0031', 30]].map(([id, w]) => ({ id, w, u: 'kg', r: 8, sets: 4 }))
  server.answer = () => page([post('p1', 'y', { data: { title: 'Upper 1', ex } })])
  await open('/home')
  expect(host.querySelectorAll('.pf-ex li').length).toBe(3)
  expect(btn('and 1 other exercise')).toBeTruthy()
  await click(btn('Add to my routines'))
  const r = useStore.getState().S.routines.at(-1)
  expect([r.name, r.ex.map(e => [e.id, e.sets, e.reps])]).toEqual(['Upper 1 · yanis', ex.map(e => [e.id, 4, 8])])
  expect(r.ex.some(e => [80, 120, 140].includes(e.weight))).toBe(false)
  await click(btn('Open the routine'))
  expect(where).toBe('/plan/r/' + r.id)
})

it('a post on its own: who reacted, a comment, and a reaction the feed remembers', async () => {
  const comments = []
  server.answer = (m, p, b) => {
    if (p === '/api/social/comment') { comments.push({ id: 'c1', body: b.text, at: Date.now(), by: BY[1], del: true }); return { id: 'c1' } }
    if (p.startsWith('/api/social/post?')) return { post: post('p1', 'y', { top: { com: comments.length } }), by: BY[0], comments, n: 3, who: [{ id: 'k', handle: 'karim', emoji: ['👏'] }, { id: 's', handle: 'sarah', emoji: ['💪', '🔥'] }] }
    return p.startsWith('/api/social/feed') ? page([post('p1', 'y')]) : { ok: true }
  }
  await open('/home'); await open('/x'); await open('/p/p1')
  expect(host.querySelector('.fd-who').textContent).toContain('karim and 1 other')
  await click(host.querySelector('.fd-who'))
  expect(document.querySelector('.sheet').textContent).toContain('💪 🔥')
  const field = host.querySelector('#pf-com-t')
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Propre'); field.dispatchEvent(new Event('input', { bubbles: true })) })
  await act(async () => { host.querySelector('.pf-com-f').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await settle()
  expect(host.querySelector('.pf-com').textContent).toContain('Propre')
  await click(btn('React 🔥'))
  expect(sent('/api/social/react')).toEqual([{ id: 'p1', emoji: '🔥', on: true }])
  expect(useFeed.getState().posts[0]).toMatchObject({ com: 1, my: ['🔥'], re: { '🔥': 1 } })
})

it('activity: what is new is marked once, a request is answered in place, a post opens', async () => {
  const items = [
    { k: 'request', at: at - 9e8, n: 1, by: [{ id: 'n', handle: 'nora', rel: '' }] },
    { k: 'react', at: Date.now(), n: 3, emoji: '💪', by: [{ id: 's', handle: 'sarah' }], post: { id: 'p1', title: 'Legs', lift: SQUAT }, nw: true },
    { k: 'passed', at: Date.now() - 3 * 864e5, n: 1, by: [{ id: 'm', handle: 'mehdi' }], lift: { id: '0025', w: 122.5, u: 'kg', r: 1 }, post: { id: 'p2' }, gymbro: true },
  ]
  server.answer = (m, p) => (p === '/api/social/activity' ? { items } : p.startsWith('/api/social/post?') ? { post: post('p1', 'me'), by: BY[1], comments: [], n: 0, who: [] } : { ok: true })
  await open('/activity')
  expect(sent('/api/social/seen').length).toBe(1)
  expect(host.querySelectorAll('.fd-act.nw').length).toBe(1)
  expect(host.textContent).toContain('sarah and 2 others')
  expect(host.textContent).toMatch(/122[.,]5 kg × 1/)
  expect(btn('Challenge')).toBeTruthy()
  await click(btn('Accept'))
  expect(sent('/api/social/accept')).toEqual([{ id: 'n' }])
  expect(btn('Follow back')).toBeTruthy()
  await click(host.querySelector('.fd-chip'))
  expect(where).toBe('/p/p1')
})
