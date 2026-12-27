import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api.js'
import { t, getLang } from '../lib/i18n.js'
import { fmtDate, isoOf } from '../lib/format.ts'
import { euros } from '../lib/pro.ts'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { confirmSheet } from '../sheets.jsx'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'

// GymTrack: the subscription, as a member sees it (netlify/pro-core.mjs). Cards are typed on
// Stripe's own page; this one only sends there, and says what the account has.

const FEATS = {
  coach: () => [t('AI Coach'), t('Up to 120 requests a day')],
  stats: () => [t('Advanced stats'), [t('Performance report'), t('Structural balance'), t('Effort')].join(', ')],
  nutrition: () => [t('Advanced nutrition'), t('Your meals estimated by the Coach')],
  ads: () => [t('No ads'), ''],
}
const day = iso => fmtDate(isoOf(new Date(iso)), true, true)
const post = (what, body = {}) => api('/api/pro/' + what, { method: 'POST', body: JSON.stringify({ ...body, from: location.origin }) })

function Mine({ d, act, busy }) {
  const { sub, plan } = d
  if (!sub) return <div className="card"><h2>{plan.until ? t('Access until {0}', day(plan.until)) : t('Access for life')}</h2>
    {plan.kind === 'gift' && <p className="muted">{t('A gift from the founder of GymTrack. You have everything, with nothing to pay.')}</p>}</div>
  const paying = sub.status !== 'trialing', until = day(sub.until)
  const stop = () => confirmSheet({
    title: t('Stop the subscription'), message: t('You keep everything until {0}, and nothing more is charged.', until), confirmText: t('Stop the subscription'), danger: true,
    onConfirm: () => act(() => post('stop', { stop: true })),
  })
  return <div className="card">
    <h2>{sub.ending ? t('Access until {0}', until) : paying ? t('Renews on {0}', until) : t('Free trial until {0}', until)}</h2>
    <p className="muted">{sub.per === 'year' ? t('{0} a year', euros(sub.eur, getLang())) : t('{0} a month', euros(sub.eur, getLang()))}</p>
    {sub.status === 'past_due' && <p className="pro-bad" role="alert">{t('The last payment was declined. Check your card.')}</p>}
    <Button disabled={busy} onClick={() => act(async () => { location.assign((await post('portal')).url) }, true)}>{t('Card and invoices')}</Button>
    {sub.ending ? <Button variant="primary" disabled={busy} onClick={() => act(() => post('stop', { stop: false }))}>{t('Keep the subscription')}</Button>
      : <Button variant="ghost" disabled={busy} onClick={stop}>{t('Stop the subscription')}</Button>}
  </div>
}

function Offer({ d, act, busy }) {
  const [per, setPer] = useState(d.year ? 'year' : 'month'), lang = getLang()
  const Choice = (k, label, sub, price) => <button type="button" className="pro-opt" aria-pressed={per === k} onClick={() => setPer(k)}><span>{label}{sub && <small>{sub}</small>}</span><b>{euros(price, lang)}</b></button>
  if (!d.month) return null
  return <>
    {d.year && Choice('year', t('Per year'), t('{0} a month', euros(d.year / 12, lang)), d.year)}
    {Choice('month', t('Per month'), '', d.month)}
    <Button variant="primary" className="pro-go" disabled={busy || !d.buy} onClick={() => act(async () => { location.assign((await post('checkout', { per })).url) }, true)}>{d.trial ? t('Start the free trial') : t('Subscribe')}</Button>
    {d.trial > 0 && <p className="muted small">{t('{0} days free, then {1}. Stop before that and you pay nothing.', d.trial, per === 'year' && d.year ? t('{0} a year', euros(d.year, lang)) : t('{0} a month', euros(d.month, lang)))}</p>}
    <p className="muted small">{t('You can stop whenever you like, on this page.')}</p>
  </>
}

export default function Pro() {
  const nav = useNavigate(), [q, setQ] = useSearchParams()
  const [d, setD] = useState(null), [bad, setBad] = useState(false), [busy, setBusy] = useState(false)
  const back = q.get('paid') === '1', toast = useUI(s => s.toast)
  const load = useCallback(() => api('/api/pro').then(r => { setD(r); setBad(false); return r }, () => { setBad(true); return null }), [])
  useEffect(() => { load() }, [load])
  // Back from Stripe: its word reaches the server a few seconds after the person does.
  useEffect(() => {
    if (!back) return
    let tries = 0
    const id = setInterval(async () => {
      const r = await load()
      if (!r?.sub && ++tries < 15) return
      clearInterval(id)
      if (r?.sub) { toast(t('Thank you! You have all of GymTrack Pro.')); useStore.getState().refreshConfig() }
      setQ({}, { replace: true })
    }, 2000)
    return () => clearInterval(id)
  }, [back, load, setQ, toast])
  const act = async (fn, leaving) => {
    if (busy) return
    setBusy(true)
    try { await fn(); if (!leaving) await load() } catch { toast(t('That did not work. Try again.')); load() } finally { setBusy(false) }
  }
  const has = d && (d.sub || d.plan)
  return <div className="narrow pro">
    <div className="hdr"><button className="iconbtn" data-back="/settings" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/settings'))} aria-label={t('Back')}><Icon name="chevronLeft" /></button><div className="grow"><h1>GymTrack Pro</h1></div></div>
    {!d ? <div className="empty">{bad ? <><p>{t('Could not load')}</p><Button onClick={load}>{t('Try again')}</Button></> : t('Loading…')}</div> : <>
      {back && !d.sub && <div className="card" role="status">{t('Confirming your payment…')}</div>}
      {!d.open && !has && !d.owner && <div className="card">{t('GymTrack is free for now. There is nothing to pay.')}</div>}
      {!d.open && d.owner && <div className="card muted">{/* Only the owner reads this one, so it is French like their panel (views/Owner.jsx). */}Aperçu : la vente est fermée, toi seul vois cette page.{!d.month && ' Choisis un prix pour voir les formules.'}</div>}
      {has && <Mine d={d} act={act} busy={busy} />}
      {(d.open || has || d.owner) && <ul className="pro-feats">{d.feats.map(f => { const [title, sub] = FEATS[f](); return <li key={f}><Icon name="check" /><span>{title}{sub && <small>{sub}</small>}</span></li> })}</ul>}
      {!d.sub && !(d.plan && !d.plan.until) && !back && <Offer d={d} act={act} busy={busy} />}
      {d.open && !has && <p className="muted small">{t('Your workouts, history, records and gymbros stay free.')}</p>}
    </>}
  </div>
}
