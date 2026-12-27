// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const api = vi.hoisted(() => vi.fn())
vi.mock('../lib/api.js', async real => ({ ...(await real()), api }))
const { default: Subscriptions } = await import('./OwnerPro.jsx')
const { ProBox } = await import('./OwnerPerson.jsx')
const { logText } = await import('./OwnerManage.jsx')
const { averageActive, simulate, yearFor, monthlyRevenue } = await import('../lib/owner.ts')

const at = o => Array.from({ length: 30 }, (_, i) => o[29 - i] || 0)
const person = p => ({ joined: 5, last: 0, on: '', name: p.id, total: 0, s: at({}), m: at({}), o: at({}), q: at({}), usd: at({}), tk: [0, 0, 0, 0], ...p })
const card = (status, per, eur, ending = false) => ({ status, per, eur, ending, until: '2027-01-04T12:00:00Z' })
const PEOPLE = [person({ id: 'boss', me: true, o: at({ 0: 9, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 }) }), person({ id: 'ana', o: at({ 1: 2, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 }) }), person({ id: 'leo', plan: { kind: 'gift', until: null } })]
const OFFER = { open: false, month: null, year: null, trial: 7, free: 10, feats: ['coach', 'stats', 'nutrition', 'ads'], licence: false, status: false, goal: 100, ready: true, stripe: '', missing: ['price', 'stripe', 'licence', 'status'], gone: 0, waiting: [{ code: 'K7M2ABCD', name: 'Nassim', gift: 'life' }] }

describe('the sums of a subscription', () => {
  it('averages full days, simulates and adds up', () => {
    expect(averageActive(PEOPLE)).toBe(2)   // today, still going, is not counted
    const r = simulate({ price: 4.99, active: 100, share: 5 })
    expect([r.n, r.gross.toFixed(2), r.fees.toFixed(2), r.left.toFixed(2)]).toEqual([5, '24.95', '1.80', '22.40'])
    expect(yearFor(4.99)).toBe(39.99)
    expect(monthlyRevenue([person({ id: 'a', sub: card('active', 'month', 4.99) }), person({ id: 'b', sub: card('active', 'year', 36) }), person({ id: 'c', sub: card('trialing', 'month', 4.99) }), PEOPLE[2]])).toBeCloseTo(7.99)
  })
  it('tells the log in words', () => {
    expect(logText({ action: 'pro', detail: { month: 4.99, feats: ['coach'], open: true } })).toBe('Abonnements : vente ouverte, 4,99 € par mois, réservé : coach')
    expect(logText({ action: 'pro-paid', detail: { who: 'ana', eur: 5, how: 'Espèces', span: '1m' } })).toBe('Paiement noté : 5,00 € (espèces) pendant 1 mois, ana')
  })
})

describe('the subscriptions page of the panel', () => {
  let box, root, posts
  const text = () => box.textContent.replace(/\s/g, ' ')
  const find = label => [...box.querySelectorAll('button')].filter(x => x.textContent === label).pop()
  const press = async label => { const b = find(label); expect(b, label).toBeTruthy(); await act(async () => b.click()) }
  const fill = async (el, v) => act(async () => { Object.getOwnPropertyDescriptor((el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement).prototype, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
  const show = async (pro, people = PEOPLE) => act(async () => root.render(<MemoryRouter><Subscriptions data={{ people, pro }} reload={() => {}} /></MemoryRouter>))
  beforeEach(() => {
    posts = []
    api.mockReset()
    api.mockImplementation(async (path, o) => { posts.push([path.replace('/api/admin/', ''), JSON.parse(o.body)]); return { ok: true, code: 'ABCD2345' } })
    box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
  })
  afterEach(async () => { await act(async () => root.unmount()); box.remove() })

  it('says so when the SQL was not run', async () => { await show({ ...OFFER, ready: false }); expect(text()).toContain('SQL 0016') })

  it('closed: cannot be opened until all is there, then only after a second yes', async () => {
    await show(OFFER)
    expect(text()).toContain('2 actifs par jour sur 100 visés')
    expect(find('Ouvrir la vente').disabled).toBe(true)
    await act(async () => box.querySelectorAll('.ow-check input')[2].click())
    expect(posts).toEqual([['pro', { licence: true }]])
    await show({ ...OFFER, month: 4.99, year: 39.99, stripe: 'live', missing: [] })
    await press('Ouvrir la vente')
    expect(posts.length).toBe(1); expect(text()).toContain('Ouvrir la vente à 4,99 € par mois ?')
    await press('Ouvrir la vente')
    expect(posts[1]).toEqual(['pro', { open: true }])
  })

  it('takes a price from the simulator or typed, and what is reserved', async () => {
    await show(OFFER)
    await press('Choisir ce prix')
    expect(posts.pop()).toEqual(['pro', { month: 4.99, year: 39.99 }])
    await fill(box.querySelector('.ow-fields input'), '3,5'); await press('Enregistrer')
    expect(posts.pop()).toEqual(['pro', { month: 3.5, year: null, trial: 7, free: 10 }])
    await act(async () => box.querySelector('[aria-label="Sans pub"]').click())
    expect(posts.pop()).toEqual(['pro', { feats: ['coach', 'stats', 'nutrition'] }])
  })

  it('gives access to a member, and to a friend with no account', async () => {
    await show(OFFER)
    expect(text()).toContain('Nassim'); expect(text()).toContain('À vie')
    await press('Offrir un accès')
    const [who] = box.querySelectorAll('.ow-act select')
    expect([...who.options].map(o => o.value)).toEqual(['', 'ana'])   // not the owner, nor who has it for life
    await fill(who, 'ana'); await press('Offrir l’accès')
    expect(posts.pop()).toEqual(['pro/gift', { uid: 'ana', span: 'life', tell: true }])
    await press('Offrir un accès'); await press('Pas encore inscrit')
    await fill(box.querySelector('[aria-label="Son prénom"]'), 'Sam'); await press('Créer l’invitation')
    expect(posts.pop()).toEqual(['pro/invite', { name: 'Sam', span: 'life' }])
    expect(text()).toContain('Salut Sam'); expect(text()).toContain('offert à vie'); expect(text()).toContain('ABCD2345')
  })

  it('open: what comes in, who pays, and closing after a second yes', async () => {
    await show({ ...OFFER, open: true, month: 4.99, stripe: 'live', missing: [], gone: 1 }, [...PEOPLE, person({ id: 'tom', sub: card('past_due', 'month', 4.99) }), person({ id: 'eva', sub: card('trialing', 'year', 39.99) })])
    for (const x of ['Vente ouverte', '4,99 €', '1 abonné payant', '1 essai en cours', 'paiement refusé', 'payant le 4 janvier']) expect(text().replace(/(\d)(abonné|essai)/g, '$1 $2')).toContain(x)
    await press('Fermer la vente'); expect(posts).toEqual([])
    await press('Oui, fermer la vente'); expect(posts).toEqual([['pro', { open: false }]])
  })

  it('on a person: notes a payment, and takes access back', async () => {
    const see = p => act(async () => root.render(<MemoryRouter><ProBox key={p.id} p={p} reload={() => {}} close={() => {}} /></MemoryRouter>))
    await see(PEOPLE[1]); expect(text()).toContain('Gratuit')
    await press('Noter un paiement'); await fill(box.querySelector('input'), '4,99'); await press('Enregistrer le paiement')
    expect(posts.pop()).toEqual(['pro/paid', { uid: 'ana', eur: 4.99, how: 'Espèces', span: '1m' }])
    await see(PEOPLE[2]); expect(text()).toContain('Accès offert, à vie'); expect(find('Noter un paiement')).toBeUndefined()
    await press('Retirer l’accès'); await press('Retirer l’accès')
    expect(posts.pop()).toEqual(['pro/take', { uid: 'leo' }])
  })
})
