import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api.js'
import { Button, Switch } from '../components/ui.jsx'
import { inviteLink } from '../lib/gymbros.ts'
import { averageActive, simulate, yearFor, monthlyRevenue } from '../lib/owner.ts'
import { N, s, eur, who, longDay, Head, Fig, Track, toast } from './owner-bits.jsx'
import { Line, useAction, subLine, planLine, Spans, SPAN } from './OwnerPerson.jsx'

// GymTrack: "Abonnements" in the owner's admin panel (Owner.jsx): when to open the sale, at what
// price, what it reserves, and who has access (netlify/pro-core.mjs). Closed, all stays free.

const post = (what, body) => api('/api/admin/pro' + what, { method: 'POST', body: JSON.stringify(body) })
const num = v => (String(v).trim() === '' ? null : Number(String(v).replace(',', '.')))
const FEATS = [
  ['coach', 'Coach IA', 'Quelques demandes gratuites par mois, bien plus avec l’abonnement'],
  ['stats', 'Stats avancées', 'Rapport de performance, équilibre des muscles, effort'],
  ['nutrition', 'Nutrition avancée', 'Repas estimés par le coach. Le journal et le scan restent gratuits'],
  ['ads', 'Sans pub', 'Pour le jour où il y aura des bannières'],
]
const STRIPE = {
  live: 'Relié, les cartes sont encaissées pour de vrai',
  test: 'En mode test : toi seul peux essayer. Il faudra les clés réelles pour ouvrir',
  '': 'Pour encaisser les cartes et Apple Pay. Les clés se mettent dans Netlify',
}

function Ready({ data, pro, act }) {
  const [ask, setAsk] = useState(false), [busy, run] = act
  const n = averageActive(data.people), members = data.people.length - 1
  const Check = ({ on, title, sub, k }) => <label className="ow-check"><input type="checkbox" checked={!!on} disabled={busy || !k} onChange={e => run(() => post('', { [k]: e.target.checked }))} /><span>{title}<small>{sub}</small></span></label>
  return <section className="ow-box">
    <h2>Quand ouvrir la vente</h2>
    <p className="ow-big"><b>{N(n)}</b> actif{s(n)} par jour sur {N(pro.goal)} visés</p>
    <Track part={n / pro.goal} />
    <p className="muted small">Moyenne des 7 derniers jours. Tu reçois une notification quand l’objectif est atteint.</p>
    <div className="ow-gap">
      <Check on={pro.month} title="Prix choisi" sub={pro.month ? eur(pro.month) + ' par mois' : 'À remplir plus bas'} />
      <Check on={pro.stripe === 'live'} title="Compte Stripe relié" sub={STRIPE[pro.stripe] || STRIPE['']} />
      <Check on={pro.licence} k="licence" title="Licence des images d’exercices" sub="L’actuelle interdit l’usage commercial : à demander à Gym visual" />
      <Check on={pro.status} k="status" title="Statut pour facturer" sub="Par exemple micro-entreprise, avec tes conditions de vente" />
    </div>
    {ask ? <div className="ow-act">
      <p><b>Ouvrir la vente à {eur(pro.month)} par mois ?</b></p>
      <p className="muted small">{members > 1 ? `Les ${members} membres verront` : 'Les membres verront'} un message la prochaine fois qu’ils ouvrent l’app. Les accès offerts ne voient aucun changement.</p>
      <Button variant="primary" disabled={busy} onClick={async () => { if (await run(() => post('', { open: true }), 'Vente ouverte')) setAsk(false) }}>Ouvrir la vente</Button>
      <Button disabled={busy} onClick={() => setAsk(false)}>Annuler</Button>
    </div> : <Button variant="primary" className="ow-gap" disabled={busy || pro.missing.length > 0} onClick={() => setAsk(true)}>Ouvrir la vente</Button>}
  </section>
}

function Simulator({ act }) {
  const [v, setV] = useState({ price: 4.99, active: 100, share: 5 }), [busy, run] = act
  const r = simulate(v), year = yearFor(v.price)
  const Slide = (k, label, min, max, step, tell) => <label className="ow-slide"><span>{label}<b>{tell}</b></span><input type="range" min={min} max={max} step={step} value={v[k]} onChange={e => setV({ ...v, [k]: Number(e.target.value) })} /></label>
  return <section className="ow-box">
    <h2>Trouver le bon prix</h2>
    <p className="muted">Bouge les curseurs pour voir ce que ça donne.</p>
    {Slide('price', 'Prix par mois', 1.99, 14.99, 0.5, eur(v.price))}
    {Slide('active', 'Personnes actives par jour', 20, 1000, 10, N(v.active))}
    {Slide('share', 'Part qui s’abonne', 1, 20, 1, v.share + ' %')}
    <div className="ow-sums">
      <div><span>{r.n} abonné{s(r.n)} à {eur(v.price)}</span><span>{eur(r.gross)}</span></div>
      <div><span>Frais Stripe</span><span>− {eur(r.fees)}</span></div>
      <div><span>Coach IA, environ</span><span>− {eur(r.coach)}</span></div>
      <div className="t"><span>Il te reste</span><span>{eur(r.left)} / mois</span></div>
    </div>
    <p className="muted small">Avant impôts, cotisations et hébergement. La part qui s’abonne est une hypothèse, pas une prévision.</p>
    <Button className="ow-gap" disabled={busy} onClick={() => run(() => post('', { month: v.price, year }), `Prix enregistré : ${eur(v.price)} par mois, ${eur(year)} par an`)}>Choisir ce prix</Button>
  </section>
}

function Price({ pro, act }) {
  const typed = x => String(x ?? '').replace('.', ',')
  const now = { month: typed(pro.month), year: typed(pro.year), trial: pro.trial, free: pro.free }
  const [v, setV] = useState(now), [busy, run] = act
  const got = Object.fromEntries(Object.keys(now).map(k => [k, num(v[k])]))
  const bad = Object.values(got).some(x => x !== null && !(x >= 0)) || got.trial === null || got.free === null || (pro.open && got.month === null)
  const same = Object.keys(now).every(k => got[k] === num(now[k]))
  const Field = (k, label, mode) => <label>{label}<input className="input" inputMode={mode} value={v[k]} placeholder="À décider" onChange={e => setV({ ...v, [k]: e.target.value })} /></label>
  return <section className="ow-box">
    <h2>Prix</h2>
    <p className="muted">{pro.open ? 'Un changement vaut pour les nouveaux. Les abonnés gardent leur prix.' : 'Tu peux le changer jusqu’à l’ouverture.'}</p>
    <div className="ow-fields">
      {Field('month', 'Par mois, en euros', 'decimal')}{Field('year', 'Par an, en euros', 'decimal')}
      {Field('trial', 'Essai gratuit, en jours', 'numeric')}{Field('free', 'Demandes au coach gratuites, par mois', 'numeric')}
    </div>
    <Button variant="primary" className="ow-gap" disabled={busy || bad || same} onClick={() => run(() => post('', got), 'Prix enregistré')}>Enregistrer</Button>
  </section>
}

function Reserved({ pro, act: [busy, run] }) {
  return <section className="ow-box">
    <h2>Réservé aux abonnés</h2>
    <p className="muted">{pro.open ? 'Coupé : la fonction redevient gratuite pour tous.' : 'Préparé ici, sans effet tant que la vente est fermée.'}</p>
    {FEATS.map(([k, l, sub]) => <div key={k} className="ow-sw"><span>{l}<small>{sub}</small></span><Switch checked={pro.feats.includes(k)} disabled={busy} onChange={v => run(() => post('', { feats: v ? [...pro.feats, k] : pro.feats.filter(x => x !== k) }), 'Enregistré')} aria-label={l} /></div>)}
    <p className="muted small ow-gap">Toujours gratuit : séances, historique, records, gymbros et messages.</p>
  </section>
}

const letter = (name, span, code) => `Salut ${name}, rejoins-moi sur GymTrack pour suivre tes séances. Ton accès complet est offert ${SPAN[span][1]} : ${inviteLink(location.origin, code)}`
const copyLetter = async (...a) => { try { await navigator.clipboard.writeText(letter(...a)); toast('Message copié') } catch { toast('Copie impossible') } }

function Gifts({ data, pro, act, reload }) {
  const { people } = data, [busy, run] = act
  const [form, setForm] = useState(''), [uid, setUid] = useState(''), [name, setName] = useState(''), [span, setSpan] = useState('life'), [tell, setTell] = useState(true), [made, setMade] = useState(null)
  const given = people.filter(p => p.plan?.kind === 'gift')
  const free = people.filter(p => !p.me && p.plan?.until !== null).sort((a, b) => who(a).localeCompare(who(b)))
  const close = () => { setForm(''); setUid(''); setName(''); setMade(null) }
  return <section className="ow-box">
    <h2>Accès offerts</h2>
    {given.map(p => <Line key={p.id} p={p} people={people} reload={reload} v={p.plan.until ? longDay(p.plan.until) : 'À vie'} sub={p.plan.until ? 'dernier jour' : 'offert'} />)}
    {pro.waiting.map(w => <button key={w.code} type="button" className="ow-row" onClick={() => copyLetter(w.name, w.gift, w.code)}><span className="ow-av" aria-hidden="true">{w.name.slice(0, 2).toUpperCase()}</span><span className="grow">{w.name}<small>Pas encore inscrit. Touche pour copier l’invitation</small></span><span className="v">{SPAN[w.gift]?.[0]}<small>à l’inscription</small></span></button>)}
    {!given.length && !pro.waiting.length && !form && <p className="muted">Personne pour l’instant.</p>}
    {!form && <Button className="ow-gap" onClick={() => setForm('member')}>Offrir un accès</Button>}
    {form && <div className="ow-act">
      <div className="ow-seg">{[['member', 'Un membre'], ['friend', 'Pas encore inscrit']].map(([k, l]) => <button key={k} type="button" aria-pressed={form === k} onClick={() => { setForm(k); setMade(null) }}>{l}</button>)}</div>
      {made ? <>
        <p className="ow-body">{letter(...made)}</p>
        <Button variant="primary" onClick={() => copyLetter(...made)}>Copier le message</Button><Button onClick={close}>Terminé</Button>
        <p className="muted small">Le lien crée son compte avec l’accès déjà inclus. Il marche une seule fois.</p>
      </> : <>
        {form === 'member' ? <select className="input" value={uid} onChange={e => setUid(e.target.value)} aria-label="Compte"><option value="">Choisis un compte</option>{free.map(p => <option key={p.id} value={p.id}>{who(p)}</option>)}</select>
          : <input className="input" value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="Son prénom" aria-label="Son prénom" autoComplete="off" />}
        <Spans value={span} onChange={setSpan} life />
        {form === 'member' ? <>
          <div className="ow-sw"><span>Le prévenir<small>Un message GymTrack de la part du support</small></span><Switch checked={tell} onChange={setTell} aria-label="Le prévenir" /></div>
          <Button variant="primary" disabled={busy || !uid} onClick={async () => { if (await run(() => post('/gift', { uid, span, tell }), 'Accès offert')) close() }}>Offrir l’accès</Button>
        </> : <Button variant="primary" disabled={busy || !name.trim()} onClick={async () => { const r = await run(() => post('/invite', { name, span })); if (r?.code) setMade([name.trim(), span, r.code]) }}>Créer l’invitation</Button>}
        <Button disabled={busy} onClick={close}>Annuler</Button>
      </>}
    </div>}
  </section>
}

function Payers({ people, reload }) {
  const list = people.filter(p => p.sub || p.plan?.kind === 'hand')
  return <section className="ow-box">
    <h2>Abonnés</h2>
    {list.map(p => { const [v, sub] = p.sub ? subLine(p.sub) : planLine(p.plan); return <Line key={p.id} p={p} people={people} reload={reload} v={v} sub={sub} /> })}
    {!list.length && <p className="muted">Personne pour l’instant.</p>}
  </section>
}

export default function Subscriptions({ data, reload }) {
  const nav = useNavigate(), act = useAction(reload), [busy, run] = act, [shut, setShut] = useState(false)
  const pro = data.pro, { people } = data
  if (!pro?.ready) return <><Head title="Abonnements" /><section className="ow-box"><p>Il manque le SQL 0016 dans Supabase. Tout reste gratuit en attendant.</p></section></>
  const subs = people.filter(p => p.sub), trials = subs.filter(p => p.sub.status === 'trialing').length, rev = monthlyRevenue(people)
  const rest = <><Price key={[pro.month, pro.year, pro.trial, pro.free].join()} pro={pro} act={act} /><Reserved pro={pro} act={act} /></>
  const page = <Button size="sm" onClick={() => nav('/pro')}>Voir la page des membres</Button>
  if (!pro.open) return <>
    <Head title="Abonnements" side={page}><p className="muted">Tout est gratuit, la vente est fermée.</p></Head>
    <div className="ow-two">
      <Ready data={data} pro={pro} act={act} />
      <Simulator act={act} />
      {rest}
      <Gifts data={data} pro={pro} act={act} reload={reload} />
      {people.some(p => p.sub || p.plan?.kind === 'hand') && <Payers people={people} reload={reload} />}
      <section className="ow-box"><h2>Le jour de l’ouverture</h2><p className="muted">Chaque membre voit un message, garde toutes ses données et choisit : rester en gratuit ou s’abonner. Les accès offerts ne voient aucun changement.</p></section>
    </div>
  </>
  return <>
    <Head title="Abonnements" side={page}><p className="ow-live on">Vente ouverte</p></Head>
    <div className="ow-figs four">
      <Fig v={eur(rev)} l="par mois, par carte" sub="avant frais et impôts" />
      <Fig v={subs.length - trials} l={`abonné${s(subs.length - trials)} payant${s(subs.length - trials)}`} />
      <Fig v={trials} l={`essai${s(trials)} en cours`} />
      <Fig v={pro.gone} l={`départ${s(pro.gone)} ce mois-ci`} />
    </div>
    <div className="ow-two">
      <Payers people={people} reload={reload} />
      <Gifts data={data} pro={pro} act={act} reload={reload} />
      {rest}
      <section className="ow-box">
        <h2>Fermer la vente</h2>
        <p className="muted">Plus personne ne peut s’abonner et tout redevient gratuit. Les cartes déjà abonnées continuent d’être débitées : chacun peut arrêter la sienne.</p>
        {shut ? <div className="ow-act"><Button variant="primary" disabled={busy} onClick={async () => { if (await run(() => post('', { open: false }), 'Vente fermée')) setShut(false) }}>Oui, fermer la vente</Button><Button onClick={() => setShut(false)}>Annuler</Button></div>
          : <Button className="ow-gap" onClick={() => setShut(true)}>Fermer la vente</Button>}
      </section>
    </div>
  </>
}
