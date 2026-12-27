import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { keyFigures, byDay, funnel, pick, matches, minutesADay, sumOf } from '../lib/owner.ts'
import { N, s, pct, usd, mega, dayOf, isoDay, who, seen, PARTS, Face, State, Fig, Track, Head, Badge } from './owner-bits.jsx'
import { openPerson, Line } from './OwnerPerson.jsx'
import { Support, Referrals, Manage, Budget } from './OwnerManage.jsx'
import Subscriptions from './OwnerPro.jsx'
import './Owner.css'

// GymTrack: the owner's admin panel (docs/dev/ADMIN.md): overview, accounts, the Coach's
// cost, and the pages of OwnerManage.jsx. Only one person ever sees it, so its words are French, written here, and not in the packs.
// The server hides it from everyone else and asks for the password (netlify/admin-core.mjs).

/** One bar per day; the day pointed at, or touched, is told above it. */
function Bars({ days, value, tell, label }) {
  const [at, setAt] = useState(null)
  const max = Math.max(1, ...days.map(value)), cur = at != null && days[at] ? at : days.length - 1
  return <>
    <p className="ow-read">{tell(days[cur])}</p>
    <div className="ow-bars" role="img" aria-label={label}>
      {days.map((d, i) => <span key={d.ago} className={i === cur ? 'on' : ''} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}><i style={{ height: value(d) / max * 100 + '%' }} /></span>)}
    </div>
    <div className="ow-axis"><span>{dayOf(days[0].ago)}</span><span>aujourd’hui</span></div>
  </>
}

function Overview({ data, period, setPeriod, list, go }) {
  const { people, score } = data
  const k = keyFigures(people, period), days = byDay(people, period), steps = funnel(people)
  const never = people.filter(p => p.st === 'never').length, risk = people.filter(p => p.st === 'risk').length
  return <>
    <Head title="Vue d’ensemble" side={<div className="ow-seg">{[7, 30].map(d => <button key={d} type="button" aria-pressed={d === period} onClick={() => setPeriod(d)}>{d} jours</button>)}</div>}>
      <p className={'ow-live' + (k.here ? ' on' : '')}>{k.here ? `${k.here} en ligne` + (k.training ? `, dont ${k.training} en séance` : '') : 'Personne en ligne en ce moment'}</p>
    </Head>
    <div className="ow-two">
      <section className="ow-box ow-score">
        <h2>Score d’attractivité</h2>
        <div className="n">{score.total}<small>/ 100</small></div>
        {score.parts.map(x => <div key={x.k} className="part">
          <div><span>{x.rate == null ? `${PARTS[x.k][0]} : aucun compte n’a encore 30 jours` : `${PARTS[x.k][0]} : ${pct(x.rate)} ${PARTS[x.k][1]}`}</span><b>{x.pts == null ? '–' : `${x.pts} / ${x.max}`}</b></div>
          <Track part={x.pts == null ? 0 : x.pts / x.max} />
        </div>)}
      </section>
      <section className="ow-box">
        <h2>Personnes actives par jour</h2>
        <Bars days={days} value={d => d.people} label="Personnes actives, un bâton par jour" tell={d => <><b>{d.people} actif{s(d.people)}</b>, {d.workouts} séance{s(d.workouts)} le {dayOf(d.ago)}</>} />
        <details><summary>Voir en tableau</summary><table><thead><tr><th>Jour</th><th>Actifs</th><th>Séances</th></tr></thead><tbody>{[...days].reverse().map(d => <tr key={d.ago}><td>{dayOf(d.ago)}</td><td>{d.people}</td><td>{d.workouts}</td></tr>)}</tbody></table></details>
      </section>
    </div>
    <div className="ow-figs five">
      <Fig v={N(k.accounts)} l="comptes" sub={`+${k.fresh} en ${period} jours`} />
      <Fig v={N(k.active)} l={`actif${s(k.active)}`} sub={`sur ${period} jours`} />
      <Fig v={N(k.workouts)} l={`séance${s(k.workouts)} terminée${s(k.workouts)}`} />
      <Fig v={k.minutes == null ? '–' : k.minutes + ' min'} l="par jour et par personne" />
      <Fig v={usd(k.usd)} l="coach IA" sub={`${N(k.asks)} demande${s(k.asks)}`} />
    </div>
    <div className="ow-two">
      <section className="ow-box">
        <h2>À traiter</h2>
        <button type="button" className="ow-row" onClick={() => go('support')}><Badge n={data.support} /><span className="grow">Demandes de support ouvertes<small>À lire et à clore</small></span><Icon name="chevronRight" /></button>
        <button type="button" className="ow-row" onClick={() => list('never')}><Badge n={never} /><span className="grow">Jamais entraînés<small>Inscrits, mais aucune séance</small></span><Icon name="chevronRight" /></button>
        <button type="button" className="ow-row" onClick={() => list('risk')}><Badge n={risk} /><span className="grow">À risque<small>Plus vus depuis plus de 10 jours</small></span><Icon name="chevronRight" /></button>
      </section>
      <section className="ow-box">
        <h2>Où on perd du monde</h2>
        {['Comptes créés', '1re séance faite', '3 séances ou plus', 'Entraînés cette semaine'].map((l, i) => <div key={l} className="part">
          <div><span>{l}</span><b>{steps[i]} <small>{pct(steps[0] ? steps[i] / steps[0] : 0)}</small></b></div><Track part={steps[0] ? steps[i] / steps[0] : 0} />
        </div>)}
      </section>
    </div>
    <p className="ow-note">{data.since ? `Temps passé et présence mesurés depuis le ${isoDay(data.since)}. ` : 'Le temps passé se remplira à la première ouverture de l’app. '}Tu vois des nombres : jamais les messages privés, le poids, les repas ni les questions au coach.</p>
  </>
}

const FILTERS = [['all', 'Tous'], ['on', 'En ligne'], ['loyal', 'Fidèles'], ['reg', 'Réguliers'], ['risk', 'À risque'], ['never', 'Jamais entraînés'], ['off', 'Suspendus']]
const ORDERS = [['sc', 'Meilleur score'], ['s', 'Plus de séances'], ['t', 'Plus de temps'], ['q', 'Plus de coach'], ['kids', 'Plus de parrainés'], ['last', 'Vus récemment'], ['new', 'Plus récents']]
const PAGE = 100

function People({ people, filter, setFilter, reload }) {
  const [words, setWords] = useState(''), [order, setOrder] = useState('sc'), [max, setMax] = useState(PAGE)
  const rows = useMemo(() => pick(people, { filter, words, order }), [people, filter, words, order])
  return <>
    <Head title="Utilisateurs"><p className="muted">Touche un compte pour voir sa fiche et agir.</p></Head>
    <div className="ow-tools">
      <input className="input" type="search" value={words} onChange={e => setWords(e.target.value)} placeholder="Pseudo ou nom" aria-label="Chercher un compte" autoComplete="off" />
      <select className="input" value={order} onChange={e => setOrder(e.target.value)} aria-label="Trier">{ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <div className="ow-chips">{FILTERS.map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} {people.filter(p => matches(p, k)).length}</button>)}</div>
    </div>
    <section className="ow-box">
      <div className="ow-u ow-uh" aria-hidden="true"><span /><span>Compte</span><span className="l">État</span><span>Séances 30 j</span><span>Min / jour</span><span>Coach</span><span>Parrainés</span><span>Score</span></div>
      {rows.slice(0, max).map(p => {
        const n = sumOf(p.s), mins = minutesADay([p], 30)
        return <button key={p.id} type="button" className="ow-u" onClick={() => openPerson(p, people, reload)}>
          <Face p={p} /><span>{who(p)}<small>{seen(p)}</small></span>
          <span className="d l"><State p={p} /></span><span className="d">{n}</span><span className="d">{mins ?? '–'}</span><span className="d">{sumOf(p.q)}</span><span className="d">{p.kids}</span><span className="d"><b>{p.sc}</b></span>
          <span className="m"><b>{p.sc}</b><small>{n} séance{s(n)}</small></span>
        </button>
      })}
      {!rows.length && <p className="muted">Aucun compte ne correspond.</p>}
      {rows.length > max && <Button onClick={() => setMax(max + PAGE)}>Voir la suite</Button>}
    </section>
  </>
}

const TOKENS = ['Questions et données', 'Base de connaissances, relue', 'Base de connaissances, mise en mémoire', 'Réponses']
function Coach({ data, reload }) {
  const { people } = data
  const k = keyFigures(people, 30), days = byDay(people, 30)
  const tk = [0, 1, 2, 3].map(i => people.reduce((n, p) => n + p.tk[i], 0)), all = tk.reduce((a, b) => a + b, 0), max = Math.max(1, ...tk)
  const top = people.filter(p => sumOf(p.q) > 0).sort((a, b) => sumOf(b.usd) - sumOf(a.usd) || sumOf(b.q) - sumOf(a.q)).slice(0, 8)
  return <>
    <Head title="Coach IA"><p className="muted">Ce que ta clé Claude consomme, sur 30 jours.</p></Head>
    <div className="ow-figs four">
      <Fig v={usd(k.usd)} l="dépensés" sub="au tarif de Claude" />
      <Fig v={mega(all)} l="tokens" />
      <Fig v={N(k.asks)} l={`demande${s(k.asks)}`} />
      <Fig v={N(people.filter(p => sumOf(p.q) > 0).length)} l="personnes l’utilisent" sub={`sur ${people.length}`} />
    </div>
    {!k.asks ? <section className="ow-box"><h2>Rien à montrer pour l’instant</h2><p className="muted">Le compteur démarre avec la prochaine question posée au coach. Ce qui a été consommé avant se voit dans la console Claude.</p></section>
      : <div className="ow-two">
        <section className="ow-box"><h2>Demandes par jour</h2><Bars days={days} value={d => d.asks} label="Demandes au coach, un bâton par jour" tell={d => <><b>{d.asks} demande{s(d.asks)}</b> le {dayOf(d.ago)}, {usd(d.usd)}</>} /></section>
        <section className="ow-box"><h2>Où partent les tokens</h2>{TOKENS.map((l, i) => <div key={l} className="part"><div><span>{l}</span><b>{mega(tk[i])}</b></div><Track part={tk[i] / max} /></div>)}</section>
        <section className="ow-box"><h2>Plus gros utilisateurs</h2>{top.map(p => <Line key={p.id} p={p} people={people} reload={reload} v={usd(sumOf(p.usd))} sub={`${sumOf(p.q)} demande${s(sumOf(p.q))}`} />)}</section>
        <Budget data={data} reload={reload} />
      </div>}
    {!k.asks && <div className="ow-gap"><Budget data={data} reload={reload} /></div>}
  </>
}

function Door({ onOpen }) {
  const [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const submit = async e => {
    e.preventDefault()
    if (busy || !pw) return
    setBusy(true); setErr('')
    try { await api('/api/admin/open', { method: 'POST', body: JSON.stringify({ password: pw }) }); onOpen() } catch (x) {
      setErr(x.data?.code === 'current-wrong' ? 'Ce n’est pas le bon mot de passe.' : x.status === 429 ? `Trop d’essais. Réessaie dans ${Math.ceil((x.data?.retryAfter || 60) / 60)} min.` : 'Impossible de vérifier pour le moment. Réessaie.')
      setPw('')
    } finally { setBusy(false) }
  }
  return <form className="ow-door" onSubmit={submit}>
    <span className="ow-lock"><Icon name="lock" /></span>
    <h1>Panneau admin</h1>
    <p className="muted">Tape le mot de passe de ton compte. Le panneau reste ouvert 2 heures sur cet appareil.</p>
    <input className="input" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} placeholder="Mot de passe" aria-label="Mot de passe" autoFocus />
    {err && <p className="ow-err" role="alert">{err}</p>}
    <Button type="submit" variant="primary" disabled={busy || !pw}>{busy ? 'Vérification…' : 'Ouvrir'}</Button>
  </form>
}

const TABS = [['home', 'Vue d’ensemble'], ['people', 'Utilisateurs'], ['coach', 'Coach IA'], ['refs', 'Parrainage'], ['support', 'Support'], ['pro', 'Abonnements'], ['manage', 'Gestion']]
export default function Owner() {
  const nav = useNavigate()
  // 'wait' until the server has answered, 'locked' for the password, 'open', or 'error'.
  const [door, setDoor] = useState('wait'), [why, setWhy] = useState('')
  const [data, setData] = useState(null), [tab, setTab] = useState('home'), [period, setPeriod] = useState(30), [filter, setFilter] = useState('all')
  const alive = useRef(true)
  const load = useCallback(async () => {
    try {
      const d = await api('/api/admin/data')
      if (alive.current) { setData({ ...d, people: d.people.map(p => (p.id === d.me ? { ...p, me: true } : p)) }); setDoor('open'); setWhy('') }
    } catch (e) {
      if (!alive.current) return
      if (e.data?.code === 'admin-locked') { setData(null); setDoor('locked') } else {
        setWhy(e.data?.code === 'no-figures' ? 'Le SQL du panneau (0014) n’est pas encore passé dans Supabase.' : 'Le serveur ne répond pas. Vérifie ta connexion.')
        setDoor(d => (d === 'open' ? 'open' : 'error'))
      }
    }
  }, [])
  useEffect(() => {
    alive.current = true
    document.body.classList.add('owner')
    load()
    return () => { alive.current = false; document.body.classList.remove('owner') }
  }, [load])
  // Live: read again every minute while it is looked at, and on coming back to it.
  useEffect(() => {
    if (door !== 'open') return
    const again = () => { if (document.visibilityState !== 'hidden') load() }
    const id = setInterval(again, 60e3)
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', again) }
  }, [door, load])
  const tabs = useRef(null)
  // On a phone the tabs scroll sideways: the one in use is brought into view.
  useEffect(() => { tabs.current?.querySelector('[aria-current]')?.scrollIntoView?.({ inline: 'center', block: 'nearest' }) }, [tab, door])
  const go = k => { setTab(k); window.scrollTo(0, 0) }
  const shut = async () => { try { await api('/api/admin/close', { method: 'POST', body: '{}' }) } catch {} setData(null); setDoor('locked') }
  return <div className={'ow' + (door === 'open' ? '' : ' shut')} lang="fr">
    <nav className="ow-nav" aria-label="Panneau admin">
      <div className="ow-bar"><button type="button" className="ow-out" data-back="/home" onClick={() => nav('/home')} aria-label="Retour à l’app"><Icon name="chevronLeft" /></button><b>GymTrack</b><span>Admin</span>
        {door === 'open' && <button type="button" className="ow-out end" onClick={shut} aria-label="Verrouiller le panneau"><Icon name="lock" /></button>}</div>
      {door === 'open' && <div className="ow-tabs" ref={tabs}>{TABS.map(([k, l]) => <button key={k} type="button" aria-current={tab === k ? 'page' : undefined} onClick={() => { if (k === 'people') setFilter('all'); go(k) }}>{l}{k === 'support' && data?.support > 0 && <Badge n={data.support} />}</button>)}</div>}
    </nav>
    <main className="ow-main">
      {door === 'locked' && <Door onOpen={load} />}
      {door === 'error' && <div className="ow-door"><h1>Panneau admin</h1><p className="muted">{why}</p><Button onClick={() => { setDoor('wait'); load() }}>Réessayer</Button></div>}
      {door === 'open' && data && <>
        {why && <p className="ow-err" role="status">{why} Les chiffres affichés datent du dernier chargement.</p>}
        {tab === 'home' && <Overview data={data} period={period} setPeriod={setPeriod} list={f => { setFilter(f); go('people') }} go={go} />}
        {tab === 'people' && <People people={data.people} filter={filter} setFilter={setFilter} reload={load} />}
        {tab === 'coach' && <Coach data={data} reload={load} />}
        {tab === 'refs' && <Referrals data={data} reload={load} />}
        {tab === 'support' && <Support data={data} reload={load} />}
        {tab === 'pro' && <Subscriptions data={data} reload={load} />}
        {tab === 'manage' && <Manage data={data} reload={load} />}
      </>}
    </main>
  </div>
}
