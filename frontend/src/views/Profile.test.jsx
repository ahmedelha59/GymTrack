// @vitest-environment happy-dom
// GymTrack: the profile screens over a stand-in for the server (lib/api.js).
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ calls: [], answer: () => ({}) }))
vi.mock('../lib/api.js', async original => ({ ...(await original()), api: vi.fn(async (path, o = {}) => {
  const body = o.body ? JSON.parse(o.body) : undefined
  server.calls.push([o.method || 'GET', path, body])
  return server.answer(o.method || 'GET', path, body)
}) }))
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useSocial } from '../lib/social.js'
import Profile from './Profile.jsx'
import Person from './Person.jsx'
import People from './People.jsx'
import { publishSheet } from '../components/PublishSheet.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const set = (w, r) => ({ w, r, done: true })
const WORKOUTS = [
  { id: 'a', d: '2026-12-08', name: 'Upper', start: 1, end: 3600001, prs: [], entries: [{ id: '0025', sets: [set(100, 5)] }] },
  { id: 'b', d: '2026-12-15', name: 'Upper', start: 9e8, end: 9e8 + 36e5, prs: ['0025'], entries: [{ id: '0025', sets: [set(120, 1)] }] },
]
const ME = { handle: 'ahmed', bio: '', visibility: 'private', lifts: [] }
let host, root, before
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
function Sheets() { return useUI(s => s.sheets).map(x => <div key={x.id} className="sheet">{x.render(() => useUI.getState().closeSheet(x.id))}</div>) }
const open = async at => {
  await act(async () => root.render(<MemoryRouter initialEntries={[at]}><Routes>
    <Route path="/profile" element={<Profile />} /><Route path="/u/:id" element={<Person />} /><Route path="/people" element={<People />} /><Route path="*" element={<i />} />
  </Routes><Sheets /></MemoryRouter>))
  await settle()
}
const btn = text => [...document.querySelectorAll('button')].reverse().find(b => b.textContent.trim() === text || b.getAttribute('aria-label') === text)
const click = async el => { expect(el).toBeTruthy(); await act(async () => el.click()); await settle() }
const sent = path => server.calls.filter(c => c[1] === path && c[0] !== 'GET').map(c => c[2])

beforeEach(() => {
  before = useStore.getState()
  localStorage.clear()
  server.calls.length = 0
  useSocial.setState({ uid: '', me: undefined, posts: [], followers: 0, following: 0, requests: 0 })
  useUI.setState({ sheets: [] })
  useStore.setState({ S: { ...JSON.parse(JSON.stringify(DEF)), workouts: WORKOUTS }, user: { id: 'me', name: 'Ahmed' } })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); useStore.setState({ S: before.S, user: before.user }) })

describe('my profile', () => {
  it('signed out: my lifts and no call to the server', async () => {
    useStore.setState({ user: null })
    await open('/profile')
    expect(host.querySelector('.pf-lifts').textContent).toContain('120')
    expect(btn('Create an account')).toBeTruthy()
    expect(server.calls).toEqual([])
  })

  it('making one: private or public has to be chosen, then it is sent without my body weight', async () => {
    server.answer = (m, p, b) => (m === 'PUT' && p === '/api/social/me' ? { profile: { ...ME, ...b, stats: undefined } } : { profile: null })
    await open('/profile')
    await click(btn('Create my profile'))
    await click(btn('Create my profile'))
    expect(document.querySelector('[role=alert]')).toBeTruthy()
    expect(sent('/api/social/me')).toEqual([])
    await click([...document.querySelectorAll('[role=radio]')][0])
    await click(btn('Create my profile'))
    const [b] = sent('/api/social/me')
    expect(b).toMatchObject({ handle: 'ahmed', visibility: 'private' })
    expect(b.stats.best[0]).toMatchObject({ id: '0025', w: 120 })
    expect(JSON.stringify(b)).not.toContain('bodyweight')
    expect(host.querySelector('h1').textContent).toBe('ahmed')
  })

  it('offline: my numbers stay, with a word about the rest', async () => {
    server.answer = () => { throw new Error('down') }
    await open('/profile')
    expect(host.querySelector('.pf-lifts')).toBeTruthy()
    expect(host.querySelector('.pf-off')).toBeTruthy()
    expect(btn('Create my profile')).toBeFalsy()
  })

  it('publishes a workout with its records, and nothing else unless asked', async () => {
    server.answer = (m, p, b) => (p === '/api/social/post' ? { post: { id: 'p', uid: 'me', body: b.body, data: b.data, audience: b.audience, at: new Date().toISOString(), re: {}, my: [], com: 0 } } : { profile: ME, posts: [], followers: 3, following: 2, requests: 0 })
    await open('/profile')
    await act(async () => { await publishSheet('b') })
    await settle()
    await click([...document.querySelectorAll('.sheet button')].find(b => b.textContent === 'Publish'))
    const [b] = sent('/api/social/post')
    expect(b).toMatchObject({ wid: 'b', audience: 'all', data: { prs: [{ id: '0025', w: 120, r: 1, up: 20 }] } })
    expect('ex' in b.data).toBe(false)
    expect(host.querySelector('.pf-post').textContent).toContain('120 kg × 1')
  })
})

describe('someone else', () => {
  const card = { id: 'u2', handle: 'yanis', bio: '', rel: '', gymbro: false, n: 10, followers: 1, following: 1 }
  it('private: only the card, and a follow is a request', async () => {
    let rel = ''
    server.answer = (m, p) => { if (p === '/api/social/follow') { rel = 'pending'; return { rel } } return p.startsWith('/api/social/profile') ? { ...card, rel, priv: true, full: false } : { profile: ME } }
    await open('/u/u2')
    expect(host.textContent).toContain('This profile is private')
    expect(host.querySelector('.pf-lifts')).toBeFalsy()
    await click(btn('Ask to follow'))
    expect(btn('Requested')).toBeTruthy()
  })

  it('public: our lifts side by side; challenging only between gymbros', async () => {
    const act8 = Array(8).fill(0)
    const stats = { n: 10, streak: 0, unit: 'kg', best: [{ id: '0025', w: 130, u: 'kg', r: 1 }], recs: [], act: { dur: act8, vol: act8, reps: act8 }, days: '0'.repeat(126) }
    let gymbro = false
    server.answer = (m, p) => (p.startsWith('/api/social/profile') ? { ...card, gymbro, full: true, stats, lifts: [], posts: [] } : { profile: ME })
    await open('/u/u2')
    expect([...host.querySelectorAll('.pf-vs-r b')].map(b => [b.textContent, b.className])).toEqual([['120 kg × 1', ''], ['130 kg × 1', 'w']])
    expect(btn('Challenge')).toBeFalsy()
  })
})

it('finding people: accepting a request takes it off the list', async () => {
  server.answer = (m, p) => (p === '/api/social/find' ? { requests: [{ id: 'r', handle: 'mehdi', rel: '' }], people: [] } : { profile: ME, requests: 1 })
  await open('/people')
  await click(btn('Accept'))
  expect(sent('/api/social/accept')).toEqual([{ id: 'r' }])
  expect(host.textContent).not.toContain('mehdi')
})
