// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const m = vi.hoisted(() => ({ api: vi.fn(), leave: vi.fn() }))
vi.mock('../lib/api.js', async orig => ({ ...await orig(), api: (...a) => m.api(...a) }))
vi.mock('./ServerSync.jsx', () => ({ leaveServer: (...a) => m.leave(...a) }))

import HandleGate, { HandleField, useNeedsHandle } from './Handle.jsx'
import { useStore } from '../store/useStore.js'
import { useSocial } from '../lib/social.js'

let host, root
const show = async el => { await act(async () => { root.render(el) }) }
const wait = ms => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const type = async v => {
  const el = host.querySelector('input')
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const say = () => host.querySelector('.hd-say').textContent
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear(); m.api.mockReset(); m.leave.mockReset()
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); useSocial.setState({ uid: '', me: undefined }) })

describe('the username field', () => {
  function Field({ own, onOk }) {
    const [v, setV] = React.useState(own || '')
    return <HandleField value={v} onChange={setV} onOk={onOk} own={own} />
  }
  it('says what is wrong without asking the server, then asks once typing stops', async () => {
    const ok = vi.fn(); m.api.mockResolvedValue({ ok: true })
    await show(<Field onOk={ok} />)
    await type('mehdi'); expect(say()).toBe('2 more characters')
    await type('mehdi-lift'); expect(say()).toBe('Only letters, numbers, dots and underscores.')
    await type('ceo.fit'); expect(say()).toBe('This username is reserved.')
    await wait(1000); expect(m.api).not.toHaveBeenCalled()
    await type('Mehdi Lif'); await wait(100); await type('Mehdi Lift')
    expect(say()).toBe('Checking…'); expect(ok).toHaveBeenLastCalledWith(false)
    await wait(400)
    expect(m.api.mock.calls).toEqual([['/api/handle?h=mehdi.lift']])
    expect(say()).toBe('Available'); expect(ok).toHaveBeenLastCalledWith(true)
  })
  it('offers free ones for one that is taken', async () => {
    m.api.mockImplementation(async p => p.endsWith('=mehdi.lift') ? { code: 'taken', free: ['mehdi.lift42', 'mehdi.lift.gym'] } : { ok: true })
    const ok = vi.fn(); await show(<Field onOk={ok} />)
    await type('mehdi.lift'); await wait(400)
    expect(say()).toBe('Taken. Try:'); expect(ok).toHaveBeenLastCalledWith(false)
    await act(async () => host.querySelector('.hd-free button').click()); await wait(400)
    expect(host.querySelector('input').value).toBe('mehdi.lift42')
    expect(ok).toHaveBeenLastCalledWith(true)
  })
  it('takes mine as it is, and lets the server decide when it cannot be asked', async () => {
    const ok = vi.fn(); await show(<Field own="CEO" onOk={ok} />)
    expect(ok).toHaveBeenLastCalledWith(true); expect(m.api).not.toHaveBeenCalled()
    m.api.mockRejectedValue(new Error('offline'))
    await type('mehdi.lift'); await wait(400); expect(ok).toHaveBeenLastCalledWith(true)
  })
})

describe('an account without a username', () => {
  const Probe = () => <i>{String(useNeedsHandle())}</i>
  const signedIn = (active = null) => useStore.setState(s => ({ ready: true, user: { id: 'u1', name: 'Mehdi' }, S: { ...s.S, active } }))
  afterEach(() => useStore.setState(s => ({ ready: false, user: null, S: { ...s.S, active: null } })))

  it('is asked for one once the server said so, but never during a workout', async () => {
    m.api.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ profile: null })
    signedIn(); await show(<Probe />)
    expect(host.textContent).toBe('false')
    await act(async () => { window.dispatchEvent(new Event('online')) }); await wait(0)
    expect(host.textContent).toBe('true')
    await act(async () => signedIn({ id: 'w' })); expect(host.textContent).toBe('false')
    await act(async () => signedIn()); expect(host.textContent).toBe('true')
  })
  it('saves it as a private profile; signing out is the only other way', async () => {
    signedIn(); useSocial.setState({ uid: 'u1', me: null })
    m.api.mockImplementation(async (p, o) => p.startsWith('/api/handle') ? { ok: true } : { profile: { ...JSON.parse(o.body), n: 0 } })
    await show(<HandleGate />)
    const [go, out] = ['button[type=submit]', '.hd-out'].map(q => host.querySelector(q))
    expect(host.querySelectorAll('button')).toHaveLength(2)
    expect(go.disabled).toBe(true)
    await type('mehdi.lift'); await wait(400); expect(go.disabled).toBe(false)
    await act(async () => go.click()); await wait(0)
    const put = m.api.mock.calls.find(c => c[1]?.method === 'PUT')
    expect(put[0]).toBe('/api/social/me')
    expect(JSON.parse(put[1].body)).toMatchObject({ handle: 'mehdi.lift', visibility: 'private' })
    expect(useSocial.getState().me.handle).toBe('mehdi.lift')
    await act(async () => out.click()); expect(m.leave.mock.calls[0][0]).toBe('signout')
  })
})
