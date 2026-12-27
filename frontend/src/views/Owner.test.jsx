// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const api = vi.hoisted(() => vi.fn())
vi.mock('../lib/api.js', async real => ({ ...(await real()), api }))
const { default: Owner } = await import('./Owner.jsx')
const { useUI } = await import('../store/useUI.js')

const at = o => Array.from({ length: 30 }, (_, i) => o[29 - i] || 0)
const person = p => ({ joined: 5, last: 0, on: '', dev: '', app: false, push: false, total: 0, s: at({}), m: at({}), o: at({}), q: at({}), usd: at({}), tk: [0, 0, 0, 0], by: '', kids: 0, pend: 0, sc: 0, st: 'never', ...p })
const DATA = {
  me: 'a', support: 1, invites: { made: 4, used: 1 }, settings: { signups: true, invites: true, coach: true, maintenance: false, note: '', coach_budget: null },
  today: '2026-12-26', since: '2026-12-24', at: 1,
  score: { total: 42, parts: [{ k: 'start', max: 25, goal: .9, rate: .5, pts: 14 }, { k: 'steady', max: 30, goal: .7, rate: .5, pts: 21 }, { k: 'stay', max: 25, goal: .7, rate: null, pts: null }, { k: 'bring', max: 20, goal: .4, rate: 0, pts: 0 }] },
  people: [
    person({ id: 'a', h: 'CEO', name: 'A', on: 'train', total: 3, s: at({ 0: 1 }), m: at({ 0: 600 }), push: true, kids: 1, q: at({ 0: 2 }), usd: at({ 0: .0022 }), tk: [10, 38000, 0, 900], sc: 60, st: 'reg' }),
    person({ id: 'b', name: 'Vieux Compte', last: -1, by: 'a' }),
  ],
}
const fail = (status, code) => Object.assign(new Error(code), { status, data: { code } })

describe('the owner\'s admin panel', () => {
  let box, root, open, posts
  const text = () => box.textContent
  const press = async label => { const b = [...box.querySelectorAll('button')].find(x => x.textContent.startsWith(label) || x.getAttribute('aria-label') === label); expect(b, label).toBeTruthy(); await act(async () => b.click()) }
  const show = async () => { await act(async () => root.render(<MemoryRouter><Owner /></MemoryRouter>)) }
  beforeEach(() => {
    open = false
    posts = []
    api.mockReset()
    api.mockImplementation(async (path, o) => {
      if (path === '/api/admin/open') { if (JSON.parse(o.body).password !== 'right') throw fail(403, 'current-wrong'); open = true; return { open } }
      if (path === '/api/admin/close') { open = false; return { open } }
      if (!open) throw fail(403, 'admin-locked')
      if (o?.method === 'POST') { posts.push([path.split('/').pop(), JSON.parse(o.body)]); return { code: 'ABCDE-FGHJK', sent: 1, of: 1 } }
      if (path === '/api/admin/support') return { list: [{ id: 'r1', uid: 'b', topic: 'bug', body: 'Ça plante', info: {}, done: false, at: '2026-12-26T10:00:00Z', c: '' }] }
      if (path === '/api/admin/log') return { list: [{ id: 1, at: '2026-12-26T10:00:00Z', action: 'limit', detail: { who: 'Vieux Compte', day: 5 } }] }
      return DATA
    })
    box = document.body.appendChild(document.createElement('div'))
    root = createRoot(box)
  })
  afterEach(async () => { await act(async () => root.unmount()); box.remove() })
  const type = async v => {
    const i = box.querySelector('input[type=password]')
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => box.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  }

  it('asks for the password, says when it is wrong, and shows no figure before it is right', async () => {
    await show()
    expect(text()).toContain('Tape le mot de passe')
    expect(text()).not.toContain('Score')
    await type('nope')
    expect(box.querySelector('[role=alert]').textContent).toBe('Ce n’est pas le bon mot de passe.')
    await type('right')
    expect(text()).toContain('42/ 100')
    expect(text()).toContain('1 en ligne, dont 1 en séance')
    expect(text()).toContain('Fidélité : aucun compte n’a encore 30 jours')
    await press('Verrouiller le panneau')
    expect(text()).toContain('Tape le mot de passe')
    expect(text()).not.toContain('CEO')
  })

  it('lists the accounts, filters them, and opens one', async () => {
    open = true
    await show()
    await press('1Jamais entraînés')
    expect(box.querySelectorAll('button.ow-u')).toHaveLength(1)
    expect(text()).toContain('Vieux CompteJamais revenu')
    await press('Tous 2')
    expect(box.querySelectorAll('button.ow-u')).toHaveLength(2)
    const sheet = vi.spyOn(useUI.getState(), 'openSheet').mockImplementation(() => {})
    await act(async () => box.querySelector('button.ow-u').click())
    expect(sheet).toHaveBeenCalledTimes(1)
  })

  it('tells what the Coach cost, small sums included', async () => {
    open = true
    await show()
    await press('Coach IA')
    expect(text()).toContain('0,002 $')
    expect(text()).toContain('2 demandes')
    expect(text()).toContain('39 k')
  })

  const put = async (sel, v) => { const i = box.querySelector(sel); await act(async () => { Object.getOwnPropertyDescriptor(i.constructor.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })) }) }

  it('answers a support request and closes it', async () => {
    open = true
    await show()
    await press('Support')
    expect(text()).toContain('Bug, Vieux Compte')
    await put('textarea', 'Corrigé')
    await press('Répondre et clore')
    expect(posts).toEqual([['support', { id: 'r1', text: 'Corrigé' }]])
  })

  it('sends an announcement only after a second tap, and says who gets it', async () => {
    open = true
    await show()
    await press('Gestion')
    expect(text()).toContain('1 personne la recevra')
    expect(text()).toContain('Limite du coach à 5 par jour, Vieux Compte')
    await put('textarea', 'La V2 est là')
    await press('Préparer l’envoi')
    expect(posts).toEqual([])
    await press('Envoyer à 1 personne')
    expect(posts).toEqual([['announce', { text: 'La V2 est là', to: 'all' }]])
  })

  it('asks before closing the app to the members', async () => {
    open = true
    await show()
    await press('Gestion')
    await press('Mode maintenance')
    expect(posts).toEqual([])
    await press('Fermer l’app aux membres')
    expect(posts).toEqual([['settings', { maintenance: true, note: '' }]])
    await press('Inscriptions ouvertes')
    expect(posts[1]).toEqual(['settings', { signups: false }])
  })

  it('deletes an account only once its name is typed, and offers nothing of the kind on one\'s own', async () => {
    const { PersonSheet } = await import('./OwnerPerson.jsx')
    const sheet = async p => { await act(async () => root.render(<MemoryRouter><PersonSheet p={p} people={DATA.people} reload={() => {}} close={() => {}} /></MemoryRouter>)) }
    open = true
    await sheet({ ...DATA.people[0], me: true })
    expect([...box.querySelectorAll('.ow-acts button')].map(b => b.textContent)).toEqual(['Voir son profil', 'Limiter le coach'])
    await sheet(DATA.people[1])
    await press('Supprimer')
    await press('Supprimer pour toujours')
    expect(posts).toEqual([])
    await put('.ow-act input', 'vieux compte')
    await press('Supprimer pour toujours')
    expect(posts).toEqual([['delete', { uid: 'b', name: 'vieux compte' }]])
  })

  it('shows a reset code once it is made', async () => {
    const { PersonSheet } = await import('./OwnerPerson.jsx')
    open = true
    await act(async () => root.render(<MemoryRouter><PersonSheet p={DATA.people[1]} people={DATA.people} reload={() => {}} close={() => {}} /></MemoryRouter>))
    await press('Nouveau mot de passe')
    expect(text()).not.toContain('ABCDE-FGHJK')
    await press('Créer le code')
    expect(text()).toContain('ABCDE-FGHJK')
  })

  it('says what is missing when the figures cannot be read', async () => {
    api.mockImplementation(async () => { throw fail(503, 'no-figures') })
    await show()
    expect(text()).toContain('0014')
  })
})
