// @vitest-environment happy-dom
// GymTrack: a private chat with someone who is not my gymbro any more, over a stand-in server.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ calls: [], answer: () => ({}) }))
vi.mock('../lib/api.js', async original => ({ ...(await original()), api: vi.fn(async (path, o = {}) => {
  const body = o.body ? JSON.parse(o.body) : undefined
  server.calls.push([o.method || 'GET', path, body])
  return server.answer(o.method || 'GET', path, body)
}) }))
vi.mock('../lib/realtime.js', async original => ({ ...(await original()), listen: () => () => {}, openChannel: () => Object.assign(() => {}, { send() {} }) }))
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useChat, chatError } from '../lib/chat.js'
import Chat from './Chat.jsx'
import ChatThread from './ChatThread.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
const open = async at => {
  await act(async () => root.render(<MemoryRouter initialEntries={[at]}><Routes><Route path="/chat" element={<Chat />} /><Route path="/chat/:id" element={<ChatThread />} /><Route path="*" element={<i />} /></Routes></MemoryRouter>))
  await settle()
}
const last = { id: 'm', c: 'c1', uid: 'u2', kind: 'text', body: 'Upper demain ?', data: {}, reactions: {}, created: '2026-12-24T10:00:00Z' }
const conv = more => ({ id: 'c1', kind: 'dm', name: '', at: last.created, unread: 0, members: [{ id: 'u2', name: 'yanis', profile: true }], last, ...more })
let now
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
  server.calls.length = 0
  server.answer = (m, p) => (p === '/api/chat' ? { convs: [now] } : p.startsWith('/api/chat/messages') ? { messages: [last], more: false } : p === '/api/social/follow' ? { rel: 'pending' } : {})
  useChat.setState({ me: 'me', convs: null, msgs: {} })
  useStore.setState({ user: { id: 'me', name: 'Ahmed' } })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); useStore.setState({ user: null }); useUI.setState({ sheets: [] }) })

it('between gymbros the conversation can be written in', async () => {
  now = conv()
  await open('/chat')
  expect(host.querySelector('.chat-row').textContent).toContain('Upper demain ?')
  await open('/chat/c1')
})

it('after that it stays to read, with a way to follow again and nowhere to write', async () => {
  now = conv({ shut: true, rel: '' })
  await open('/chat')
  expect(host.querySelector('.chat-row').textContent).toContain('Read only')
  await act(async () => root.unmount()); root = createRoot(host)
  await open('/chat/c1')
  expect(host.textContent).toContain('Upper demain ?')
  expect(host.querySelector('textarea, .chat-plus')).toBeFalsy()
  now = conv({ shut: true, rel: 'pending' })
  await act(async () => host.querySelector('.chat-shut .pf-follow').click()); await settle()
  expect(server.calls.filter(c => c[1] === '/api/social/follow').map(c => c[2])).toEqual([{ id: 'u2' }])
  expect(host.querySelector('.chat-shut .pf-follow').textContent).toBe('Requested')
})

it('a refusal from the server is said in words, and the list read again', async () => {
  now = conv({ shut: true, rel: '' })
  expect(chatError({ data: { code: 'not-gymbros' }, message: 'x' })).toBe('You are not gymbros any more.')
  await settle()
  expect(useChat.getState().convs[0].shut).toBe(true)
})
