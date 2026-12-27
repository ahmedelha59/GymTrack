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
import { useSocial, warmMe, forgetFeed } from '../lib/social.js'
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
  it('opens on the showcase, first of the two parts; my space is one tap away', async () => {
    await open('/profile')
    const parts = () => [...host.querySelectorAll('.pf-part [role=tab]')].map(b => [b.querySelector('b').textContent, b.getAttribute('aria-selected')])
    expect(parts()).toEqual([['Showcase', 'true'], ['My space', 'false']])
    expect(host.querySelector('.pf-lifts')).toBeTruthy()
    await click(host.querySelectorAll('.pf-part [role=tab]')[1])
    expect(parts()[1][1]).toBe('true'); expect(host.querySelector('.my-space')).toBeTruthy()
  })

  it('signed out: my lifts and no call to the server', async () => {
    useStore.setState({ user: null })
    await open('/profile?part=show')
    expect(host.querySelector('.pf-lifts').textContent).toContain('120')
    expect(btn('Create an account')).toBeTruthy()
    expect(server.calls).toEqual([])
  })

  it('making one: private or public has to be chosen, then it is sent without my body weight', async () => {
    server.answer = (m, p, b) => (m === 'PUT' && p === '/api/social/me' ? { profile: { ...ME, ...b, stats: undefined } } : p.startsWith('/api/handle') ? { ok: true } : { profile: null })
    await open('/profile?part=show')
    await click(btn('Create my profile'))
    const field = document.querySelector('#pf-handle')
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Ahmed.Lift'); field.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { await new Promise(r => setTimeout(r, 450)) })
    await click(btn('Create my profile'))
    expect(document.querySelector('[role=alert]')).toBeTruthy()
    expect(sent('/api/social/me')).toEqual([])
    await click([...document.querySelectorAll('[role=radio]')][0])
    await click(btn('Create my profile'))
    const [b] = sent('/api/social/me')
    expect(b).toMatchObject({ handle: 'ahmed.lift', visibility: 'private' })
    expect(b.stats.best[0]).toMatchObject({ id: '0025', w: 120 })
    expect(JSON.stringify(b)).not.toContain('bodyweight')
    expect(host.querySelector('h1').textContent).toBe('ahmed.lift')
    expect(host.querySelector('.hd-founder')).toBe(null)
  })

  it('the founder’s says so', async () => {
    server.answer = () => ({ profile: { ...ME, handle: 'CEO' } })
    await open('/profile?part=show')
    expect(host.querySelector('.hd-founder').textContent).toBe('Founder')
  })

  it('opens at once as last seen, then follows the server; signing out forgets it', async () => {
    const answer = n => ({ profile: { ...ME, bio: 'Upper Lower', lifts: ['0025'] }, posts: [], followers: n, following: 10, requests: 0 })
    const counts = () => [...host.querySelectorAll('.pf-counts b')].map(b => b.textContent)
    let reply; server.answer = () => new Promise(r => { reply = () => r(answer(10)) })
    // The very first time: dashes hold the place, and no other name shows meanwhile.
    await open('/profile?part=show')
    expect(counts()).toEqual(['2', '–', '–'])
    expect(host.querySelector('h1').textContent.trim()).toBe('')
    reply(); await settle(); expect(counts()).toEqual(['2', '10', '10'])
    // The app started again: the server has not answered, and all is there.
    await act(async () => root.render(<i />))
    useSocial.setState({ uid: '', me: undefined, posts: null, followers: undefined, following: undefined })
    expect(warmMe('me')).toBe(true)
    server.answer = () => new Promise(r => { reply = () => r(answer(11)) })
    await open('/profile?part=show')
    expect(counts()).toEqual(['2', '10', '10'])
    expect(host.querySelector('h1').textContent).toBe('ahmed')
    expect(host.querySelector('.pf-bio').textContent).toBe('Upper Lower')
    reply(); await settle(); expect(counts()[1]).toBe('11')
    expect(warmMe('someone else')).toBe(false); expect(useSocial.getState().me).toBe(undefined)
    await act(async () => forgetFeed()); expect(warmMe('me')).toBe(false)
  })

  it('a tap on my face opens the picture sheet', async () => {
    await open('/profile?part=show')
    await act(async () => host.querySelector('.pf-who .av-edit-face').click())
    const sheet = [...document.querySelectorAll('.sheet')].at(-1)
    expect(sheet.textContent).toContain('Choose a photo')
    expect(sheet.textContent).toContain('Pick an icon')
    expect(sheet.querySelector('input[type=file]').accept).toBe('image/*')
  })
  it('offline: my numbers stay, with a word about the rest', async () => {
    server.answer = () => { throw new Error('down') }
    await open('/profile?part=show')
    expect(host.querySelector('.pf-lifts')).toBeTruthy()
    expect(host.querySelector('.pf-off')).toBeTruthy()
    expect(btn('Create my profile')).toBeFalsy()
  })

  it('publishes a workout with its records, and nothing else unless asked', async () => {
    server.answer = (m, p, b) => (p === '/api/social/post' ? { post: { id: 'p', uid: 'me', body: b.body, data: b.data, audience: b.audience, at: new Date().toISOString(), re: {}, my: [], com: 0 } } : { profile: ME, posts: [], followers: 3, following: 2, requests: 0 })
    await open('/profile?part=show')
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
  const card = { id: 'u2', handle: 'yanis', bio: '', rel: '', n: 10, followers: 1, following: 1 }
  it('private: only the card, and a follow is a request', async () => {
    let rel = ''
    server.answer = (m, p) => { if (p === '/api/social/follow') { rel = 'pending'; return { rel } } return p.startsWith('/api/social/profile') ? { ...card, rel, priv: true, full: false } : { profile: ME } }
    await open('/u/u2')
    expect(host.textContent).toContain('This profile is private')
    expect(host.querySelector('.pf-lifts')).toBeFalsy()
    await click(btn('Ask to follow'))
    expect(btn('Requested')).toBeTruthy()
  })

  it('public: our lifts side by side', async () => {
    const act8 = Array(8).fill(0)
    const stats = { n: 10, streak: 0, unit: 'kg', best: [{ id: '0025', w: 130, u: 'kg', r: 1 }], recs: [], act: { dur: act8, vol: act8, reps: act8 }, days: '0'.repeat(126) }
    server.answer = (m, p) => (p.startsWith('/api/social/profile') ? { ...card, full: true, stats, lifts: [], posts: [] } : { profile: ME })
    await open('/u/u2')
    expect([...host.querySelectorAll('.pf-vs-r b')].map(b => [b.textContent, b.className])).toEqual([['120 kg × 1', ''], ['130 kg × 1', 'w']])
    expect(btn('Challenge')).toBeFalsy()
  })

  it('following back makes us gymbros: said once, then we can write, train and challenge', async () => {
    let rel = ''
    server.answer = (m, p) => {
      if (p === '/api/social/follow') { rel = 'ok'; return { rel, gymbro: true } }
      if (p === '/api/social/unfollow') { rel = ''; return { rel } }
      if (p === '/api/gymbros') return { gymbros: [] }
      return p.startsWith('/api/social/profile') ? { ...card, rel, back: true, full: true, posts: [] } : { profile: ME }
    }
    await open('/u/u2')
    expect(host.querySelector('.pf-tags').textContent).toBe('Follows you')
    expect(host.querySelector('.gb-hint')).toBeTruthy()
    await click(btn('Follow back'))
    expect(document.querySelector('.gb-join h3').textContent).toBe('You are gymbros')
    await click(btn('Later'))
    expect(document.querySelector('.gb-join')).toBeFalsy()
    expect(host.querySelector('.pf-tags').textContent).toBe('Gymbro')
    expect(['Message', 'Train', 'Challenge'].map(x => !!btn(x))).toEqual([true, true, true])
    // Stopping says what it ends before it does.
    await click(btn('More')); await click([...document.querySelectorAll('.menu-item')].find(x => x.textContent.includes('Unfollow')))
    expect(document.body.textContent).toContain('You will not be gymbros any more.')
    expect(sent('/api/social/unfollow')).toEqual([])
    await click(btn('Unfollow'))
    expect(sent('/api/social/unfollow')).toEqual([{ id: 'u2' }])
    expect(btn('Message')).toBeFalsy()
  })
})

it('finding people: accepting a request takes it off the list', async () => {
  server.answer = (m, p) => (p === '/api/social/find' ? { requests: [{ id: 'r', handle: 'mehdi', rel: '' }], people: [] } : { profile: ME, requests: 1 })
  await open('/people')
  await click(btn('Accept'))
  expect(sent('/api/social/accept')).toEqual([{ id: 'r' }])
  expect(host.textContent).not.toContain('mehdi')
})

it('my followers: a gymbro gets a message, someone I do not follow a follow back', async () => {
  const people = [{ id: 'g', handle: 'sarah', bio: 'Upper lower', rel: 'ok', back: true }, { id: 'n', handle: 'Karim', bare: true, rel: 'ok', back: true }, { id: 'f', handle: 'lucas', rel: '', back: true }]
  server.answer = (m, p) => (p.startsWith('/api/social/people') ? { people } : p === '/api/chat/dm' ? { id: 'c1' } : { profile: ME, posts: [], followers: 3, following: 2, requests: 0 })
  await open('/profile?part=show')
  await click([...host.querySelectorAll('.pf-counts button')][1])
  const rows = [...document.querySelectorAll('.sheet .pf-person')].map(r => [r.querySelector('b').textContent, !!r.querySelector('.gb-tag'), r.querySelector('.pf-follow').textContent])
  expect(rows).toEqual([['sarah', true, 'Message'], ['Karim', true, 'Message'], ['lucas', false, 'Follow back']])
  await click(document.querySelector('.sheet .pf-follow'))
  expect(sent('/api/chat/dm')).toEqual([{ to: 'g' }])
})
