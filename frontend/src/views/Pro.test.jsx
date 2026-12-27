// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const api = vi.hoisted(() => vi.fn())
vi.mock('../lib/api.js', async real => ({ ...(await real()), api }))
const { default: Pro } = await import('./Pro.jsx')
const { proWall, ProNews } = await import('../components/ProWall.jsx')
const { useStore } = await import('../store/useStore.js')
const { useUI } = await import('../store/useUI.js')
const { NEWS } = await import('../lib/gt-news.js')

const BASE = { open: true, feats: ['coach', 'stats'], locked: ['coach', 'stats'], used: 0, free: 10, plan: null, sub: null, month: 4.99, year: 39.99, trial: 7, buy: true }
const SUB = { status: 'active', per: 'month', eur: 4.99, until: '2027-01-04T12:00:00Z', ending: false }

describe('the subscription, for a member', () => {
  let box, root, posts, answer, went
  const text = () => box.textContent
  const find = label => [...box.querySelectorAll('button')].find(x => x.textContent.startsWith(label))
  const press = label => { expect(find(label), label).toBeTruthy(); return act(async () => find(label).click()) }
  const show = (d, at = '/pro') => { answer = d; return act(async () => root.render(<MemoryRouter key={JSON.stringify(d) + at} initialEntries={[at]}><Pro /></MemoryRouter>)) }
  beforeEach(() => {
    posts = []; went = []
    vi.spyOn(location, 'assign').mockImplementation(u => went.push(u))
    api.mockReset()
    api.mockImplementation(async (path, o) => { if (o?.method !== 'POST') return answer; posts.push([path, JSON.parse(o.body)]); return { url: 'https://checkout.stripe.com/x', ok: true } })
    box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
    useUI.setState({ sheets: [] })
  })
  afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.restoreAllMocks(); vi.useRealTimers(); useStore.setState({ config: null }) })

  it('closed: nothing to pay, nothing to buy', async () => {
    await show({ ...BASE, open: false, locked: [], month: undefined, year: undefined })
    expect(text()).toContain('GymTrack is free for now'); expect(find('Start')).toBeUndefined()
  })

  it('sends to Stripe for the price picked, saying what comes after the trial', async () => {
    await show(BASE)
    expect(text()).toContain('€39.99 a year. Stop before that')
    await press('Per month'); expect(text()).toContain('€4.99 a month. Stop before that')
    await press('Start the free trial')
    expect(posts[0]).toEqual(['/api/pro/checkout', { per: 'month', from: location.origin }]); expect(went).toEqual(['https://checkout.stripe.com/x'])
    await show({ ...BASE, trial: 0 }); expect(find('Subscribe')).toBeTruthy(); expect(text()).not.toContain('days free')
  })

  it('a gift: for life, and nothing to buy', async () => {
    await show({ ...BASE, locked: [], plan: { kind: 'gift', until: null } })
    expect(text()).toContain('Access for life'); expect(text()).toContain('founder'); expect(find('Per month')).toBeUndefined()
  })

  it('a card: renews, is stopped after a yes, and can be kept again', async () => {
    await show({ ...BASE, locked: [], sub: SUB })
    expect(text()).toContain('Renews on'); expect(find('Per month')).toBeUndefined()
    await press('Stop the subscription'); expect(posts).toEqual([]); expect(useUI.getState().sheets.length).toBe(1)
    await show({ ...BASE, locked: [], sub: { ...SUB, ending: true } }); await press('Keep the subscription')
    expect(posts).toEqual([['/api/pro/stop', { stop: false, from: location.origin }]])
    await show({ ...BASE, locked: [], sub: { ...SUB, status: 'past_due' } }); expect(box.querySelector('[role=alert]').textContent).toContain('declined')
  })

  it('back from Stripe: waits for its word before saying thank you', async () => {
    vi.useFakeTimers()
    await show(BASE, '/pro?paid=1')
    expect(text()).toContain('Confirming your payment'); expect(find('Start')).toBeUndefined()
    answer = { ...BASE, locked: [], sub: SUB }
    await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
    expect(text()).toContain('Renews on'); expect(text()).not.toContain('Confirming')
  })

  it('the wall stands only where the server says so', () => {
    expect(proWall('stats')).toBe(false)
    useStore.setState({ config: { pro: { locked: ['stats'] } } })
    expect(proWall('coach')).toBe(false); expect(proWall('stats')).toBe(true); expect(useUI.getState().sheets.length).toBe(1)
  })

  it('tells once that the sale is open, never during a workout', async () => {
    vi.useFakeTimers()
    const set = o => useStore.setState(s => ({ S: { ...s.S, newsSeen: NEWS, proSeen: undefined, active: null, ...o } }))
    const wait = async () => { await act(async () => root.render(<MemoryRouter><ProNews /></MemoryRouter>)); await act(async () => { await vi.advanceTimersByTimeAsync(1000) }); return useUI.getState().sheets.length }
    set({}); expect(await wait()).toBe(0)   // sale closed
    useStore.setState({ config: { pro: { locked: ['coach'] } } })
    set({ active: { id: 'w' } }); expect(await wait()).toBe(0)
    set({}); expect(await wait()).toBe(1); expect(useStore.getState().S.proSeen).toBe(true)
  })
})
