import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api.js'
import { Button, Switch } from '../components/ui.jsx'
import { referrals, audience, monthUsd } from '../lib/owner.ts'
import { s, pct, usd, eur, who, Head, Fig, ago, failed, toast } from './owner-bits.jsx'
import { Line, openPerson, useAction, SPAN } from './OwnerPerson.jsx'

// GymTrack: the pages of the owner's admin panel (Owner.jsx) that act on the whole app: support,
// referrals, and "Gestion" (switches, announcements, the log of what was done).

const post = (what, body) => api('/api/admin/' + what, { method: 'POST', body: JSON.stringify(body) })
/** A list the server gives for one page: read when it opens, and again by `load`. */
function useList(what) {
  const [list, setList] = useState(null), [err, setErr] = useState('')
  const load = useCallback(() => api('/api/admin/' + what).then(r => { setList(r.list || []); setErr('') }, e => setErr(failed(e))), [what])
  useEffect(() => { load() }, [load])
  return [list, err, load]
}

export function Referrals({ data, reload }) {
  const { people, invites } = data
  const top = referrals(people), open = people.reduce((n, p) => n + p.pend, 0)
  return <>
    <Head title="Parrainage"><p className="muted">Qui ramène du monde, et si ces personnes s’entraînent.</p></Head>
    <div className="ow-figs four">
      <Fig v={invites.made} l={`invitation${s(invites.made)} créée${s(invites.made)}`} />
      <Fig v={invites.used} l={`acceptée${s(invites.used)}`} sub={invites.made ? pct(invites.used / invites.made) + ' du total' : ''} />
      <Fig v={open} l="en attente" />
      <Fig v={top.length} l={`parrain${s(top.length)}`} sub={`sur ${people.length} comptes`} />
    </div>
    <section className="ow-box">
      <h2>Meilleurs parrains</h2>
      {top.slice(0, 30).map(({ p, kids, train }) => <Line key={p.id} p={p} people={people} reload={reload} v={`${kids} parrainé${s(kids)}`} sub={train ? `${train} s’entraîne${train > 1 ? 'nt' : ''}` : 'aucun ne s’entraîne'} />)}
      {!top.length && <p className="muted">Personne n’a encore ramené quelqu’un.</p>}
    </section>
  </>
}

const TOPIC = { bug: 'Bug', question: 'Question', idea: 'Idée', proposal: 'Proposition', thanks: 'Merci', report: 'Signalement' }
const REASON = { spam: 'spam', abuse: 'insultes ou harcèlement', fake: 'faux compte', other: 'autre' }
// A report is written in English by the server (social-core.mjs): said in French here.
const bodyOf = x => (x.topic === 'report' ? x.body.replace(/^Report \([a-z]+\): /, `Motif : ${REASON[x.info?.reason] || 'autre'}. Compte : `) : x.body)
function Request({ x, people, reload, again }) {
  const nav = useNavigate()
  const [text, setText] = useState(''), [busy, run] = useAction(() => { reload(); again() })
  const p = people.find(u => u.id === x.uid), i = x.info || {}
  const tech = [i.platform, i.installed === true ? 'app installée' : i.installed === false ? 'dans le navigateur' : '', i.version ? 'v' + i.version : ''].filter(Boolean).join(', ')
  const target = people.find(u => u.id === i.target)
  return <section className="ow-box ow-req">
    <div className="ow-reqh"><h2>{TOPIC[x.topic] || x.topic}, {p ? who(p) : 'compte supprimé'}</h2><span className="ow-tag" style={{ '--c': x.done ? 'var(--green)' : 'var(--red)' }}>{x.done ? 'Traité' : 'Ouvert'}</span></div>
    <p className="ow-body">{bodyOf(x)}</p>
    <p className="muted small">{[ago(x.at), tech].filter(Boolean).join(', ')}</p>
    {!x.done && <textarea className="input" rows="2" maxLength={4000} value={text} onChange={e => setText(e.target.value)} placeholder="Ta réponse" aria-label={'Ta réponse à ' + (p ? who(p) : '')} />}
    <div className="ow-acts">
      {x.done ? <Button disabled={busy} onClick={() => run(() => post('support', { id: x.id, done: false }), 'Demande rouverte')}>Rouvrir</Button>
        : <Button variant="primary" disabled={busy} onClick={() => run(() => post('support', { id: x.id, text }), text.trim() ? 'Réponse envoyée' : 'Demande close')}>{text.trim() ? 'Répondre et clore' : 'Clore'}</Button>}
      {x.c && <Button onClick={() => nav('/chat/' + x.c)}>Conversation</Button>}
      {p && <Button onClick={() => openPerson(p, people, reload)}>Voir le compte</Button>}
      {target && <Button onClick={() => openPerson(target, people, reload)}>Compte signalé</Button>}
    </div>
  </section>
}
export function Support({ data, reload }) {
  const [list, err, again] = useList('support')
  return <>
    <Head title="Support"><p className="muted">Ta réponse part dans les messages GymTrack de la personne.</p></Head>
    {err && <p className="ow-err" role="alert">{err}</p>}
    {list && !list.length && <section className="ow-box"><p className="muted">Aucune demande pour l’instant.</p></section>}
    <div className="ow-reqs">{(list || []).map(x => <Request key={x.id} x={x} people={data.people} reload={reload} again={again} />)}</div>
  </>
}

const SWITCHES = [['signups', 'Inscriptions ouvertes', 'Coupé : personne ne peut créer de compte'], ['invites', 'Invitations par les membres', 'Coupé : toi seul peux inviter'], ['coach', 'Coach IA', 'Coupé : plus de coach pour tout le monde']]
const TO = [['all', 'Tout le monde'], ['never', 'Jamais entraînés'], ['risk', 'À risque'], ['reg', 'Réguliers'], ['loyal', 'Fidèles']]
const TO_NAME = Object.fromEntries(TO)
const PRO = { coach: 'coach', stats: 'stats', nutrition: 'nutrition', ads: 'sans pub' }
const spanOf = d => SPAN[d.span]?.[1] || ''
const proText = d => [
  'open' in d && (d.open ? 'vente ouverte' : 'vente fermée'), 'month' in d && (d.month ? eur(d.month) + ' par mois' : 'prix par mois retiré'), 'year' in d && (d.year ? eur(d.year) + ' par an' : 'prix par an retiré'),
  'trial' in d && `essai de ${d.trial} jour${s(d.trial)}`, 'free' in d && `${d.free} demandes gratuites`, d.feats && 'réservé : ' + (d.feats.map(f => PRO[f]).join(', ') || 'rien'),
  'licence' in d && `licence ${d.licence ? 'cochée' : 'décochée'}`, 'status' in d && `statut ${d.status ? 'coché' : 'décoché'}`,
].filter(Boolean).join(', ')
const NAMES = { signups: 'inscriptions', invites: 'invitations', coach: 'coach', maintenance: 'maintenance' }
/** A line of the log, in words. */
export function logText({ action, detail: d = {} }) {
  const w = d.who || ''
  switch (action) {
    case 'open': return 'Panneau ouvert'
    case 'refused': return 'Mauvais mot de passe à l’entrée'
    case 'write': return 'Message envoyé à ' + w
    case 'limit': return d.day == null ? 'Limite du coach retirée, ' + w : d.day === 0 ? 'Coach coupé, ' + w : `Limite du coach à ${d.day} par jour, ${w}`
    case 'suspend': return 'Compte suspendu, ' + w
    case 'restore': return 'Compte rétabli, ' + w
    case 'reset': return 'Code de nouveau mot de passe, ' + w
    case 'delete': return 'Compte supprimé, ' + w
    case 'support-answer': return 'Support : réponse à ' + w
    case 'support-done': return 'Support clos, ' + w
    case 'support-open': return 'Support rouvert, ' + w
    case 'pro': return 'Abonnements : ' + proText(d)
    case 'pro-gift': return `Accès offert ${spanOf(d)}, ${w}`
    case 'pro-take': return 'Accès retiré, ' + w
    case 'pro-paid': return `Paiement noté : ${eur(d.eur)} (${d.how.toLowerCase()}) ${spanOf(d)}, ${w}`
    case 'pro-invite': return `Invitation avec accès offert ${spanOf(d)}, ${w}`
    case 'announce': return `Annonce à ${d.sent} personne${s(d.sent)} (${(TO_NAME[d.to] || '').toLowerCase()}) : ${d.text}`
    case 'settings': return 'Réglages : ' + [...Object.keys(NAMES).filter(k => k in d).map(k => `${NAMES[k]} ${d[k] ? 'activé' : 'coupé'}`.replace(/^(inscriptions|invitations) (.*)/, '$1 $2es').replace('maintenance activé', 'maintenance activée').replace('maintenance coupé', 'maintenance coupée')), ...('coach_budget' in d ? [d.coach_budget == null ? 'budget du coach retiré' : `budget du coach à ${usd(d.coach_budget)}`] : [])].join(', ')
    default: return action
  }
}

function Announce({ people, reload }) {
  const [text, setText] = useState(''), [to, setTo] = useState('all'), [ready, setReady] = useState(false)
  const [busy, run] = useAction(reload)
  const n = audience(people, to).length
  const send = async () => {
    const r = await run(() => post('announce', { text, to }))
    if (r) { toast(`Annonce reçue par ${r.sent} personne${s(r.sent)} sur ${r.of}`); setText(''); setReady(false) }
  }
  return <section className="ow-box">
    <h2>Envoyer une annonce</h2>
    <p className="muted">Une notification à ceux qui les ont activées.</p>
    <textarea className="input" rows="3" maxLength={180} value={text} disabled={ready} onChange={e => setText(e.target.value)} placeholder="Ex. : la nouvelle version est là" aria-label="Texte de l’annonce" />
    <select className="input" value={to} disabled={ready} onChange={e => setTo(e.target.value)} aria-label="Destinataires">{TO.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
    <p className="muted small">{n ? `${n} personne${s(n)} la recevr${n > 1 ? 'ont' : 'a'}.` : 'Personne ici n’a activé les notifications.'}</p>
    {ready ? <><p><b>L’envoyer maintenant ? Une notification partie ne se rattrape pas.</b></p><Button variant="primary" disabled={busy} onClick={send}>{busy ? 'Envoi…' : `Envoyer à ${n} personne${s(n)}`}</Button><Button disabled={busy} onClick={() => setReady(false)}>Modifier</Button></>
      : <Button variant="primary" disabled={!text.trim() || !n} onClick={() => setReady(true)}>Préparer l’envoi</Button>}
  </section>
}

/** The month's ceiling for the Coach: past it, the Coach answers nobody until the 1st. */
export function Budget({ data, reload }) {
  const now = data.settings.coach_budget, spent = monthUsd(data.people, data.today)
  const [v, setV] = useState(now == null ? '' : String(now)), [busy, run] = useAction(reload)
  const n = v.trim() === '' ? null : Number(v.replace(',', '.'))
  const bad = n !== null && !(n >= 0)
  return <section className="ow-box">
    <h2>Limites</h2>
    <p className="muted">Chaque personne a droit à 30 demandes toutes les 10 minutes et 120 par jour. Tu peux baisser ce chiffre dans sa fiche.</p>
    <p className="ow-gap"><b>{usd(spent)}</b> dépensés ce mois-ci{now == null ? ', sans budget maximum' : ` sur ${usd(now)}`}</p>
    <div className="ow-inline"><input className="input" inputMode="decimal" value={v} onChange={e => setV(e.target.value)} placeholder="Pas de limite" aria-label="Budget par mois, en dollars" /><Button variant="primary" disabled={busy || bad || n === now} onClick={() => run(() => post('settings', { coach_budget: n }), 'Budget enregistré')}>Enregistrer</Button></div>
    <p className="muted small">Budget par mois, en dollars. Une fois atteint, le coach s’arrête pour tout le monde jusqu’au 1er du mois suivant.</p>
  </section>
}

export function Manage({ data, reload }) {
  const set = data.settings
  const [log, err, again] = useList('log')
  const [busy, run] = useAction(() => { reload(); again() })
  const [note, setNote] = useState(set.note), [ask, setAsk] = useState(false)
  const change = (body, done) => run(() => post('settings', body), done)
  return <>
    <Head title="Gestion"><p className="muted">Ce qui touche toute l’app. Un changement prend jusqu’à 30 secondes.</p></Head>
    <div className="ow-two">
      <section className="ow-box">
        <h2>Ouvertures</h2>
        {SWITCHES.map(([k, l, sub]) => <div key={k} className="ow-sw"><span>{l}<small>{sub}</small></span><Switch checked={set[k]} disabled={busy} onChange={v => change({ [k]: v }, 'Enregistré')} aria-label={l} /></div>)}
        <div className="ow-sw"><span>Mode maintenance<small>{set.maintenance ? 'L’app est fermée aux membres' : 'Ferme l’app aux membres, sauf pendant une séance'}</small></span><Switch checked={set.maintenance} disabled={busy} onChange={v => (v ? setAsk(true) : change({ maintenance: false }, 'App rouverte'))} aria-label="Mode maintenance" /></div>
        {ask && !set.maintenance && <div className="ow-act">
          <input className="input" value={note} maxLength={200} onChange={e => setNote(e.target.value)} placeholder="Message affiché, ex. : retour à 18 h" aria-label="Message de maintenance" />
          <Button variant="primary" disabled={busy} onClick={async () => { if (await change({ maintenance: true, note }, 'App fermée aux membres')) setAsk(false) }}>Fermer l’app aux membres</Button>
          <Button onClick={() => setAsk(false)}>Annuler</Button>
        </div>}
      </section>
      <Announce people={data.people} reload={() => { reload(); again() }} />
      <section className="ow-box">
        <h2>Journal de tes actions</h2>
        {err && <p className="ow-err" role="alert">{err}</p>}
        {(log || []).slice(0, 30).map(x => <div key={x.id} className="ow-log">{logText(x)}<small>{new Date(x.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>)}
        {log && !log.length && <p className="muted">Rien pour l’instant.</p>}
      </section>
      <section className="ow-box">
        <h2>Ce que ce panneau ne montre pas</h2>
        <p className="muted">Les messages privés, le poids, les mensurations, les repas et les questions au coach. Tu vois des nombres, et les demandes que les gens envoient au support.</p>
      </section>
    </div>
  </>
}
