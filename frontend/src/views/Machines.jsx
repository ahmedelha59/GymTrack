// GymTrack: machines by brand (/machines, /machines/<brand>), from the Exercises screen: the
// brands and the machines you use, then one brand's ranges and machines.
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { fmtNum, exerciseNameText, capFirst } from '../lib/format.ts'
import { EXIDX } from '../lib/exercises.ts'
import { brandsOf, searchMachines, labelParts, myBrands, myMachines } from '../lib/machines.ts'
import { useMachines, MachineRow, ownMachineSheet, chooseMachineSheet, exOf, exName, lastText } from '../components/Machines.jsx'
import MachineDiagram from '../components/MachineDiagram.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Row, SearchField, Switch } from '../components/ui.jsx'
import { useAutoMore } from '../lib/use-auto-more.js'

export default function Machines() {
  const nav = useNavigate()
  const { brand } = useParams()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const list = useMachines()
  const [q, setQ] = useState('')
  const [range, setRange] = useState(null)
  const [bp, setBp] = useState('')
  const [shown, setShown] = useState(40)
  const [allBrands, setAllBrands] = useState(false)
  const moreRef = useAutoMore(() => setShown(s => s + 40))
  const mine = myBrands(S)
  const back = () => ((window.history.state?.idx || 0) > 0 ? nav(-1) : nav(brand ? '/machines' : '/library'))
  const own = (list || []).filter(m => m.b === brand)
  const partOf = m => EXIDX[m.ex[0]]?.bp
  const pool = brand ? own.filter(m => range == null || m.s === range) : list || []
  const parts = [...new Set((brand ? pool : []).map(partOf))].filter(Boolean)
  const found = (q.trim() ? searchMachines(pool, q, { mine, used: myMachines(S).map(m => m.label), names: exName }) : brand ? pool : []).filter(m => !bp || partOf(m) === bp)
  const ranges = [...new Set(own.map(m => m.s))].filter(Boolean)
  const inGym = mine.includes(brand)
  const reset = f => v => { f(v); setShown(40) }

  const head = <>
    <div className="hdr lib-hdr"><button type="button" className="iconbtn" data-back={brand ? '/machines' : '/library'} onClick={back} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div className="grow"><h1>{brand || t('Machines by brand')}</h1></div></div>
    <div style={{ marginBottom: 12 }}><SearchField value={q} onChange={e => reset(setQ)(e.target.value)} onClear={() => reset(setQ)('')}
      placeholder={brand ? t('Name on the machine') : t('Brand or name on the machine')} aria-label={brand ? t('Name on the machine') : t('Brand or name on the machine')} /></div>
  </>
  const missing = <Button style={{ marginTop: 12 }} icon="plus" onClick={() => ownMachineSheet({ brand: brand || '' })}>{t('My machine is not listed')}</Button>
  const rows = <>
    <div className="list">{found.slice(0, shown).map(m => <MachineRow key={m.label} m={m} sub={brand ? [m.s, exerciseNameText(EXIDX[m.ex[0]])].filter(Boolean).join(' · ') : undefined} />)}
      {!found.length && <div className="empty">{t('No match')}</div>}</div>
    {found.length > shown && <Button ref={moreRef} style={{ marginTop: 8 }} onClick={() => setShown(s => s + 40)}>{t('Show more')}</Button>}
    {missing}
  </>
  if (!list) return <>{head}<div className="empty">{t('Loading…')}</div></>

  if (brand) return <>
    {head}
    {ranges.length > 1 && <div className="chips" style={{ marginBottom: 8 }}>
      <button type="button" className={'chip nocap' + (range == null ? ' on' : '')} aria-pressed={range == null} onClick={() => reset(setRange)(null)}>{t('All ranges')}</button>
      {ranges.map(r => <button key={r} type="button" className={'chip nocap' + (range === r ? ' on' : '')} aria-pressed={range === r} onClick={() => { reset(setRange)(range === r ? null : r); setBp('') }}>{r}</button>)}</div>}
    {parts.length > 1 && <div className="chips" style={{ marginBottom: 10 }}>{parts.map(p =>
      <button key={p} type="button" className={'chip' + (bp === p ? ' on' : '')} aria-pressed={bp === p} onClick={() => reset(setBp)(bp === p ? '' : p)}>{capFirst(t(p))}</button>)}</div>}
    <div className="sect-b" style={{ marginBottom: 14 }}><Row title={t('In my gym')} subtitle={t('This brand comes first everywhere')}>
      <Switch checked={inGym} aria-label={t('In my gym')} onChange={v => update(s => { s.machineBrands = v ? [...new Set([...myBrands(s), brand])] : myBrands(s).filter(b => b !== brand) })} /></Row></div>
    {rows}
  </>

  const brands = brandsOf(list, mine)
  const used = myMachines(S).filter(u => exOf(S, u.exId)).slice(0, 12)
  return <>
    {head}
    {q.trim() ? rows : <>
      {used.length > 0 && <><h4 className="sec">{t('My machines')}</h4>
        <div className="list" style={{ marginBottom: 16 }}>{used.map(u => {
          const m = list.find(x => x.label === u.label), p = labelParts(u.label), last = lastText(S, u.exId, u.label)
          return <button key={u.exId + u.label} type="button" className="item" onClick={() => chooseMachineSheet(exOf(S, u.exId))}>
            <span className="mch-th">{m ? <MachineDiagram kind={m.d} load={m.load} /> : <Icon name="machine" />}</span>
            <span className="grow" style={{ textAlign: 'start' }}><span className="tt">{p.name}</span><span className="ss" style={{ display: 'block' }}>{p.from}</span></span>
            {last && <span className="tag nocap">{last.text}</span>}</button>
        })}</div></>}
      <h4 className="sec">{t('Brands')}</h4>
      <div className="mch-brands">{brands.slice(0, allBrands ? undefined : 8).map(x =>
        <button key={x.b} type="button" className={'mch-brand' + (x.mine ? ' mine' : '')} onClick={() => nav('/machines/' + encodeURIComponent(x.b))}>
          <b>{x.b}</b><span>{x.mine ? t('In my gym') : t('{0} machines', fmtNum(x.n))}</span></button>)}</div>
      {!allBrands && brands.length > 8 && <Button onClick={() => setAllBrands(true)}>{t('Show all')} ({brands.length})</Button>}
      {missing}
    </>}
  </>
}
