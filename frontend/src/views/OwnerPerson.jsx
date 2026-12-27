import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api.js'
import { useUI } from '../store/useUI.js'
import { Button } from '../components/ui.jsx'
import { weeksOf, minutesADay, sumOf } from '../lib/owner.ts'
import { N, s, usd, eur, longDay, who, seen, DEVICE, Face, State, Fig, toast, failed } from './owner-bits.jsx'

// GymTrack: one account in the owner's admin panel (Owner.jsx): its figures, and what can be done
// about it. The server refuses every action on the owner's own account but the Coach's limit.

const LIMITS = [['', 'Normale (120 par jour)'], ['50', '50 par jour'], ['20', '20 par jour'], ['10', '10 par jour'], ['5', '5 par jour'], ['0', 'Coach coupé']]
const post = (what, body) => api('/api/admin/' + what, { method: 'POST', body: JSON.stringify(body) })

/** Runs one action: `busy` while it goes, a toast when it is done or refused. */
export function useAction(reload) {
  const [busy, setBusy] = useState(false)
  const run = async (fn, done) => {
    if (busy) return null
    setBusy(true)
    try { const r = await fn(); if (done) toast(done); reload(); return r || {} } catch (e) { toast(failed(e)); return null } finally { setBusy(false) }
  }
  return [busy, run]
}

/** How long access lasts: what it is called, and how it reads in a sentence. */
export const SPAN = { life: ['À vie', 'à vie'], '1m': ['1 mois', 'pendant 1 mois'], '3m': ['3 mois', 'pendant 3 mois'], '1y': ['1 an', 'pendant 1 an'] }
export const Spans = ({ value, onChange, life }) => <select className="input" value={value} onChange={e => onChange(e.target.value)} aria-label="Durée">{Object.keys(SPAN).filter(k => life || k !== 'life').map(k => <option key={k} value={k}>{SPAN[k][0]}</option>)}</select>
/** A card subscription, then access given or paid by hand, in two short lines. */
export const subLine = x => [x.status === 'trialing' ? 'Essai' : x.per === 'year' ? 'Par an' : 'Par mois',
  x.status === 'past_due' ? 'paiement refusé' : (x.ending ? 'finit le ' : x.status === 'trialing' ? 'payant le ' : 'renouvelé le ') + longDay(x.until)]
export const planLine = x => [x.kind === 'gift' ? 'Accès offert' : 'Payé à la main', x.until ? 'jusqu’au ' + longDay(x.until) : 'à vie']

/** What this account has, and giving, noting a payment, or taking back. */
export function ProBox({ p, reload, close }) {
  const [act, setAct] = useState(''), [span, setSpan] = useState('life'), [paid, setPaid] = useState(''), [how, setHow] = useState('Espèces')
  const [busy, run] = useAction(reload)
  const go = async (what, body, done) => { if (await run(() => post('pro/' + what, { uid: p.id, ...body }), done)) close() }
  const got = Number(paid.replace(',', '.')), back = <Button disabled={busy} onClick={() => setAct('')}>Annuler</Button>
  const lines = [p.sub && subLine(p.sub).join(', ') + `, ${eur(p.sub.eur)} par carte`, p.plan && planLine(p.plan).join(', ')].filter(Boolean)
  return <section className="ow-box ow-pro">
    <h4>Abonnement</h4>
    {lines.length ? lines.map(l => <p key={l}>{l}</p>) : <p className="muted">Gratuit</p>}
    {act === 'gift' && <div className="ow-act"><Spans value={span} onChange={setSpan} life /><Button variant="primary" disabled={busy} onClick={() => go('gift', { span, tell: true }, 'Accès offert')}>Offrir l’accès</Button>{back}<p className="muted small">{who(p)} reçoit un message.{p.sub && span === 'life' ? ' Sa carte ne sera plus débitée.' : ''}</p></div>}
    {act === 'paid' && <div className="ow-act">
      <input className="input" inputMode="decimal" value={paid} onChange={e => setPaid(e.target.value)} placeholder="Montant reçu, en euros" aria-label="Montant reçu, en euros" />
      <select className="input" value={how} onChange={e => setHow(e.target.value)} aria-label="Payé par">{['Espèces', 'Virement', 'Autre'].map(x => <option key={x}>{x}</option>)}</select>
      <Spans value={span === 'life' ? '1m' : span} onChange={setSpan} />
      <Button variant="primary" disabled={busy || !paid.trim() || !(got >= 0)} onClick={() => go('paid', { eur: got, how, span: span === 'life' ? '1m' : span }, 'Paiement noté')}>Enregistrer le paiement</Button>{back}
    </div>}
    {act === 'take' && <div className="ow-act"><p>Retirer l’accès de {who(p)} ?</p><Button variant="primary" disabled={busy} onClick={() => go('take', {}, 'Accès retiré')}>Retirer l’accès</Button>{back}</div>}
    {!act && <div className="ow-acts">
      {p.plan?.until !== null && <><Button onClick={() => setAct('gift')}>Offrir l’accès</Button><Button onClick={() => setAct('paid')}>Noter un paiement</Button></>}
      {p.plan && <Button onClick={() => setAct('take')}>Retirer l’accès</Button>}
    </div>}
  </section>
}

export function Actions({ p, reload, close }) {
  const nav = useNavigate()
  const [act, setAct] = useState(''), [text, setText] = useState(''), [name, setName] = useState(''), [code, setCode] = useState('')
  const [busy, run] = useAction(reload)
  const go = async (what, body, done) => { if (await run(() => post(what, { uid: p.id, ...body }), done)) close() }
  const letter = `Salut ! Voici ton code pour choisir un nouveau mot de passe GymTrack : ${code}\n\nSur la page de connexion, touche « Se connecter avec un mot de passe », puis « Tu as un code de réinitialisation de ton administrateur ? ». Il marche pendant 24 h.`
  const back = <Button onClick={() => setAct('')} disabled={busy}>Annuler</Button>
  if (act === 'write') return <div className="ow-act">
    <h4>Écrire à {who(p)}</h4>
    <textarea className="input" rows="4" maxLength={4000} value={text} onChange={e => setText(e.target.value)} placeholder="Ton message" aria-label="Ton message" autoFocus />
    <p className="muted small">Il arrive dans ses messages, de la part du support GymTrack{p.push ? ', avec une notification' : ''}.</p>
    <Button variant="primary" disabled={busy || !text.trim()} onClick={() => go('write', { text }, 'Message envoyé')}>Envoyer</Button>{back}
  </div>
  if (act === 'limit') return <div className="ow-act">
    <h4>Demandes au coach</h4>
    <div className="ow-pick">{LIMITS.map(([v, l]) => <button key={v} type="button" disabled={busy} aria-pressed={v === (p.lim == null ? '' : String(p.lim))} onClick={() => go('limit', { day: v === '' ? null : Number(v) }, 'Limite enregistrée')}>{l}</button>)}</div>
    {back}
  </div>
  if (act === 'reset') return <div className="ow-act">
    <h4>Nouveau mot de passe</h4>
    {code ? <>
      <p className="ow-code">{code}</p>
      <p className="muted small">Envoie-le à {who(p)} par WhatsApp ou de vive voix. Il marche une seule fois, pendant 24 h, et ne se réaffichera pas.</p>
      <Button variant="primary" onClick={async () => { try { await navigator.clipboard.writeText(letter); toast('Message copié') } catch { toast('Copie impossible : recopie le code') } }}>Copier le message à envoyer</Button>
      <Button onClick={close}>Terminé</Button>
    </> : <>
      <p className="muted small">Crée un code à usage unique. Avec lui, {who(p)} choisit son nouveau mot de passe, que tu ne vois jamais. Ses autres appareils seront déconnectés.</p>
      <Button variant="primary" disabled={busy} onClick={async () => { const r = await run(() => post('reset', { uid: p.id })); if (r?.code) setCode(r.code) }}>Créer le code</Button>{back}
    </>}
  </div>
  if (act === 'off') return <div className="ow-act">
    <h4>Suspendre {who(p)} ?</h4>
    <p className="muted small">Son compte est déconnecté et ne peut plus se reconnecter. Rien n’est effacé, tu peux le rétablir quand tu veux.</p>
    <Button variant="primary" disabled={busy} onClick={() => go('suspend', { off: true }, 'Compte suspendu')}>Suspendre</Button>{back}
  </div>
  if (act === 'delete') return <div className="ow-act">
    <h4>Supprimer {who(p)} ?</h4>
    <p className="muted small">Séances, records et messages partent pour toujours, et ça ne s’annule pas. Écris son pseudo pour confirmer.</p>
    <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder={who(p)} aria-label="Pseudo à recopier" autoComplete="off" autoCapitalize="none" autoFocus />
    <Button variant="primary" disabled={busy || name.trim().toLowerCase() !== who(p).toLowerCase()} onClick={() => go('delete', { name }, 'Compte supprimé')}>Supprimer pour toujours</Button>{back}
  </div>
  return <div className="ow-acts">
    {p.h && <Button onClick={() => { close(); nav('/u/' + p.id) }}>Voir son profil</Button>}
    {!p.me && <Button onClick={() => setAct('write')}>Écrire</Button>}
    <Button onClick={() => setAct('limit')}>Limiter le coach</Button>
    {!p.me && <>
      <Button onClick={() => setAct('reset')}>Nouveau mot de passe</Button>
      {p.off ? <Button disabled={busy} onClick={() => go('suspend', { off: false }, 'Compte rétabli')}>Rétablir</Button> : <Button onClick={() => setAct('off')}>Suspendre</Button>}
      <Button className="ow-del" onClick={() => setAct('delete')}>Supprimer</Button>
    </>}
  </div>
}

export function PersonSheet({ p, people, reload, close }) {
  const week = weeksOf(p), max = Math.max(1, ...week), mins = minutesADay([p], 30), asks = sumOf(p.q)
  const from = people.find(x => x.id === p.by), kids = people.filter(x => x.by === p.id)
  return <div className="ow-sheet">
    <div className="ow-who"><Face p={p} /><div className="grow"><h3>{who(p)}</h3><div className="muted small">{[p.h && p.name.toLowerCase() !== p.h.toLowerCase() ? p.name : '', seen(p).toLowerCase()].filter(Boolean).join(', ')}</div></div><State p={p} /></div>
    <div className="ow-figs">
      <Fig v={p.sc + ' / 100'} l="score" />
      <Fig v={N(sumOf(p.s))} l={`séance${s(sumOf(p.s))} en 30 jours`} sub={`${N(p.total)} au total`} />
      <Fig v={mins == null ? '–' : mins + ' min'} l="par jour dans l’app" sub={mins == null ? 'pas encore mesuré' : ''} />
      <Fig v={N(asks)} l={`demande${s(asks)} au coach`} sub={p.lim === 0 ? 'coach coupé' : [asks ? usd(sumOf(p.usd)) : '', p.lim ? `limite ${p.lim} / jour` : ''].filter(Boolean).join(', ')} />
      <Fig v={N(p.kids)} l={`parrainé${s(p.kids)}`} sub={p.pend ? `${p.pend} invitation${s(p.pend)} en attente` : ''} />
      <Fig v={p.joined + ' j'} l="depuis l’inscription" sub={from ? 'invité par ' + who(from) : ''} />
    </div>
    <h4>Séances par semaine</h4>
    <div className="ow-weeks">{week.map((n, i) => <div key={i}><b>{n}</b><i style={{ height: n / max * 48 + 2 }} /><span>{i === 3 ? 'cette sem.' : 'S-' + (3 - i)}</span></div>)}</div>
    {kids.length > 0 && <p className="muted small">A ramené {kids.map(who).join(', ')}.</p>}
    <p className="muted small">{p.dev ? `${DEVICE[p.dev]}, ${p.app ? 'app installée' : 'dans le navigateur'}. ` : ''}{p.push ? 'Notifications activées.' : 'Pas de notifications.'}</p>
    {!p.me && <ProBox p={p} reload={reload} close={close} />}
    <Actions p={p} reload={reload} close={close} />
  </div>
}
export const openPerson = (p, people, reload) => useUI.getState().openSheet(close => <PersonSheet p={p} people={people} reload={reload} close={close} />)

export const Line = ({ p, people, reload, v, sub }) => <button type="button" className="ow-row" onClick={() => openPerson(p, people, reload)}>
  <Face p={p} /><span className="grow">{who(p)}<small>{seen(p)}</small></span><span className="v">{v}<small>{sub}</small></span>
</button>
