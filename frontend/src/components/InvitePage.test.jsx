// @vitest-environment happy-dom
// GymTrack: Settings → Refer a friend, over a stand-in for the server.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ calls: [], invites: [] }))
vi.mock('../lib/api.js', async original => ({ ...(await original()), api: vi.fn(async (path, o = {}) => {
  const body = o.body ? JSON.parse(o.body) : undefined
  server.calls.push([path, body])
  if (path === '/api/gymbros/invites') return { invites: server.invites }
  if (path === '/api/gymbros') return { gymbros: [{ id: 'k', name: 'karim_b', handle: 'karim_b' }] }
  if (path === '/api/gymbros/invite') { server.invites = [{ code: 'TEST2CDE', name: body.name, at: Date.now() }, ...server.invites]; return { code: 'TEST2CDE', name: body.name } }
  return {}
}) }))
import { useUI } from '../store/useUI.js'
import { useGymbros } from '../lib/gymbros-api.js'
import InvitePage from './InvitePage.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
function Sheets() { return useUI(s => s.sheets).map(x => <div key={x.id} className="sheet">{x.render(() => useUI.getState().closeSheet(x.id))}</div>) }
beforeEach(async () => {
  server.calls.length = 0
  server.invites = [{ code: 'AAAA2222', name: 'Karim', at: 1, used: true, by: 'karim_b', uid: 'k' }, { code: 'BBBB2222', name: 'Paul', at: 1, used: true }]
  useUI.setState({ sheets: [] }); useGymbros.setState({ list: null, invites: null })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  await act(async () => root.render(<MemoryRouter><InvitePage /><Sheets /></MemoryRouter>)); await settle()
})
afterEach(async () => { await act(async () => root.unmount()); host.remove() })

it('counts who signed up, and says who is a gymbro still', () => {
  expect(host.querySelector('.gb-hero b').textContent).toBe('2')
  expect([...host.querySelectorAll('.gb-row')].map(r => [r.querySelector('b').textContent, !!r.querySelector('.gb-tag'), r.tagName])).toEqual([['Karim', true, 'BUTTON'], ['Paul', false, 'DIV']])
})

it('an invite by first name: its message is ready to share, then it waits in the list', async () => {
  const input = host.querySelector('input')
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ' Rayan '); input.dispatchEvent(new Event('input', { bubbles: true })) })
  await act(async () => host.querySelector('form button').click()); await settle()
  expect(server.calls.find(c => c[0] === '/api/gymbros/invite')[1]).toEqual({ name: 'Rayan' })
  const sheet = host.querySelector('.sheet').textContent
  expect(sheet).toContain('Hi Rayan!'); expect(sheet).toContain('?invite=TEST2CDE')
  expect(host.querySelector('.gb-row b').textContent).toBe('Rayan')
})
