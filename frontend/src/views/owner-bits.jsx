import { useUI } from '../store/useUI.js'

// GymTrack: what the pages of the owner's admin panel share (Owner.jsx, OwnerManage.jsx, OwnerPerson.jsx).

export const N = (n, d = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d })
export const pct = x => Math.round(x * 100) + ' %'
export const s = n => (n > 1 ? 's' : '')
// A question costs a tenth of a cent: small sums need their third decimal to be told apart.
export const usd = n => (n > 0 && n < 0.001 ? 'moins de 0,001 $' : N(n, n > 0 && n < 0.1 ? 3 : 2) + ' $')
export const mega = n => (n >= 1e6 ? N(n / 1e6, 1) + ' M' : n >= 1000 ? N(n / 1000) + ' k' : N(n))
export const dayOf = ago => { const d = new Date(); d.setDate(d.getDate() - ago); return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) }
export const isoDay = iso => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
export const who = p => p.h || p.name || 'Sans nom'
export const STATE = { loyal: ['Fidèle', 'var(--green)'], reg: ['Régulier', 'var(--label)'], risk: ['À risque', 'var(--orange)'], never: ['Jamais entraîné', 'var(--grey)'] }
export const DEVICE = { iphone: 'iPhone', android: 'Android', pc: 'Ordinateur' }
export const PARTS = {
  start: ['Démarrage', 'ont fait une 1re séance'], steady: ['Régularité', 'se sont entraînés cette semaine'],
  stay: ['Fidélité', 'encore là après 30 jours'], bring: ['Bouche-à-oreille', 'ont ramené au moins 1 pote'],
}
export const seen = p => (p.on === 'train' ? 'En séance' : p.on ? 'En ligne' : p.last < 0 ? 'Jamais revenu' : p.last === 0 ? 'Aujourd’hui' : p.last === 1 ? 'Hier' : `Il y a ${p.last} jours`)

export const eur = n => N(n, 2) + ' €'
export const longDay = iso => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })

export const toast = m => useUI.getState().toast(m)
/** What a refused action says. */
export const failed = e => (e?.data?.code === 'admin-locked' ? 'Le panneau est verrouillé : tape ton mot de passe.' : e?.data?.code === 'not-saved' ? 'Pas enregistré. Tous les SQL sont-ils passés dans Supabase ?' : e?.data?.code === 'card' ? 'Sa carte n’a pas pu être arrêtée, donc rien n’est supprimé. Réessaie.' : e?.status === 429 ? 'Trop de fois de suite. Réessaie plus tard.' : e?.data?.code === 'gone' ? 'Ce compte n’existe plus.' : 'Ça n’a pas marché. Réessaie.')
export const ago = iso => {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60e3))
  if (min < 60) return min < 2 ? 'à l’instant' : `il y a ${min} min`
  if (min < 1440) return `il y a ${Math.round(min / 60)} h`
  return min < 2880 ? 'hier' : new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

export const Face = ({ p }) => <span className={'ow-av' + (p.on ? ' on' : '')} aria-hidden="true">{who(p).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase()}</span>
export const State = ({ p }) => { const [l, c] = p.off ? ['Suspendu', 'var(--red)'] : STATE[p.st]; return <span className="ow-tag" style={{ '--c': c }}>{l}</span> }
export const Fig = ({ v, l, sub }) => <div><b>{v}</b><span>{l}</span>{sub && <em>{sub}</em>}</div>
export const Track = ({ part }) => <div className="ow-track"><i style={{ width: Math.max(0, Math.min(1, part || 0)) * 100 + '%' }} /></div>
export const Badge = ({ n }) => <span className={'ow-badge' + (n ? '' : ' none')}>{n}</span>
export const Head = ({ title, children, side }) => <div className="ow-top"><div><h1>{title}</h1>{children}</div>{side}</div>
