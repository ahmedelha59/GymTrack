import { useCallback, useState } from 'react'
import CameraScan from './CameraScan.jsx'
import Icon from './Icon.jsx'
import { Button, Stepper, TextField } from './ui.jsx'
import { t, getLang } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.ts'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { withMeal } from '../lib/nutrition.ts'
import { isFoodBarcode, fetchProduct, portionOf, mealName, readRecent, rememberProduct } from '../lib/food-facts.ts'

// GymTrack: scan a food pack's barcode, see what is in it (Open Food Facts, lib/food-facts.ts),
// pick how much you ate and it lands in today's journal. The camera is components/CameraScan.jsx,
// the gym card scanner, held to product barcodes: it reads them in iOS Safari too.
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const NOVA = { 1: 'Unprocessed', 2: 'Processed culinary ingredient', 3: 'Processed', 4: 'Ultra-processed' }
const accept = c => isFoodBarcode(c && c.value)

function NutriScore({ grade }) {
  if (!grade) return null
  return <div className="fs-nutri" aria-label={'Nutri-Score ' + grade.toUpperCase()}>
    <span className="fs-nutri-t">Nutri-Score</span>
    <span className="fs-nutri-row" aria-hidden="true">
      {['a', 'b', 'c', 'd', 'e'].map(g => <span key={g} className={'fs-ns fs-ns-' + g + (g === grade ? ' on' : '')}>{g.toUpperCase()}</span>)}
    </span>
  </div>
}

function Nova({ group }) {
  if (!group) return null
  return <div className={'fs-nova fs-nova-' + group}>
    <span className="fs-nova-n">NOVA {group}</span>
    <span className="fs-nova-l">{t(NOVA[group])}</span>
  </div>
}

function ProductView({ product: pr, start, onAdd, onRescan }) {
  const [amount, setAmount] = useState(start || pr.serving || 100)
  const u = pr.unit
  const now = portionOf(pr.per100, amount)
  const quick = [
    [100, '100 ' + u],
    pr.serving && pr.serving !== 100 ? [pr.serving, t('Serving') + ' · ' + fmtNum(pr.serving) + ' ' + u] : null,
    pr.pack && pr.pack !== pr.serving && pr.pack !== 100 ? [pr.pack, t('Whole pack') + ' · ' + fmtNum(pr.pack) + ' ' + u] : null,
  ].filter(Boolean)
  const p100 = pr.per100
  const line = (label, v, unit = 'g', sub = false) => v == null ? null
    : <div className={'fs-line' + (sub ? ' sub' : '')}><span>{label}</span><span>{fmtNum(v)} {unit}</span></div>
  return <div className="food-scan">
    <div className="fs-head">
      {pr.img ? <img className="fs-img" src={pr.img} alt="" referrerPolicy="no-referrer" /> : <span className="fs-img fs-img-none"><Icon name="barcode" /></span>}
      <div className="fs-name">
        <h3>{pr.name}</h3>
        {pr.brand && <div className="small muted">{pr.brand}</div>}
      </div>
    </div>
    {(pr.nutri || pr.nova) && <div className="fs-scores"><NutriScore grade={pr.nutri} /><Nova group={pr.nova} /></div>}

    <div className="fs-amount">
      <div className="lbl2">{t('Quantity')}</div>
      <Stepper value={amount} step={10} min={0} max={5000} decimal={false} unit={u} onChange={setAmount} ariaLabel={t('Quantity')} />
      {quick.length > 1 && <div className="fs-quick">
        {quick.map(([n, label]) => <button key={n} type="button" className={'pill' + (n === amount ? ' on' : '')} onClick={() => setAmount(n)}>{label}</button>)}
      </div>}
    </div>

    <div className="fs-total">
      <div className="fs-kcal">{fmtNum(now.kcal)}<small> kcal</small></div>
      <div className="fs-macros">
        <span><b>{fmtNum(now.p)}</b> g<small>{t('Protein')}</small></span>
        <span><b>{fmtNum(now.c)}</b> g<small>{t('Carbs')}</small></span>
        <span><b>{fmtNum(now.f)}</b> g<small>{t('Fat')}</small></span>
      </div>
    </div>
    <Button variant="primary" icon="plus" onClick={() => onAdd(amount)} disabled={!(amount > 0)}>{t('Add to today')}</Button>

    <h4 className="sec">{t('Per 100 {0}', u)}</h4>
    <div className="sect-b fs-table">
      {line(t('Calories'), p100.kcal, 'kcal')}
      {line(t('Protein'), p100.p)}
      {line(t('Carbs'), p100.c)}
      {line(t('Sugars'), p100.sugar, 'g', true)}
      {line(t('Fat'), p100.f)}
      {line(t('Saturated fat'), p100.sat, 'g', true)}
      {line(t('Fibre'), p100.fiber)}
      {line(t('Salt'), p100.salt)}
    </div>
    {(pr.ingredients || pr.additives != null) && <details className="fs-ing">
      <summary>{t('Ingredients')}{pr.additives != null ? ' · ' + t('Additives: {0}', String(pr.additives)) : ''}</summary>
      {pr.ingredients && <p className="small muted">{pr.ingredients}</p>}
    </details>}
    <div className="row between fs-foot">
      <span className="small dim">{t('Data: Open Food Facts')}</span>
      <Button size="sm" variant="ghost" icon="barcode" onClick={onRescan}>{t('Scan again')}</Button>
    </div>
  </div>
}

function FoodScan({ close, day, initial }) {
  const [stage, setStage] = useState(initial ? 'product' : 'scan')
  const [product, setProduct] = useState(initial?.product || null)
  const [start, setStart] = useState(initial?.amount || null)
  const [err, setErr] = useState(null)
  const [typed, setTyped] = useState('')
  const lookup = useCallback(async code => {
    // A product scanned before opens at once, with the amount you had then.
    const seen = readRecent().find(r => r.product.code === code)
    if (seen) { setProduct(seen.product); setStart(seen.amount); setStage('product'); return }
    setStage('load')
    const r = await fetchProduct(code, getLang())
    if ('product' in r) { setProduct(r.product); setStart(null); setStage('product') }
    else { setErr(r.error); setStage('missing') }
  }, [])
  const onFound = useCallback(code => { lookup(code.value) }, [lookup])
  const typedOk = isFoodBarcode(typed)
  const add = amount => {
    const m = portionOf(product.per100, amount)
    useStore.getState().update(s => { s.food = withMeal(s.food, day, { id: newId(), t: mealName(product, amount), ...m, at: Date.now() }) })
    rememberProduct(product, amount)
    useUI.getState().toast(t('Meal added'))
    close()
  }

  if (stage === 'scan') return <CameraScan title={t('Scan a product')} hint={t('Point the camera at the barcode')} accept={accept} onFound={onFound} onCancel={close} hiRes
    importPhoto onImportError={() => useUI.getState().toast(t('No barcode found in that photo'))}>
    <form className="fs-type" onSubmit={e => { e.preventDefault(); if (typedOk) lookup(typed) }}>
      <TextField inputMode="numeric" value={typed} maxLength={14} placeholder={t('Or type the barcode')} aria-label={t('Or type the barcode')}
        onChange={e => setTyped(e.target.value.replace(/\D/g, ''))} />
      <Button type="submit" variant="tinted" disabled={!typedOk}>{t('Look up')}</Button>
    </form>
  </CameraScan>
  if (stage === 'load') return <div className="food-scan fs-wait">
    <h3>{t('Scan a product')}</h3>
    <div className="muted">{t('Looking up the product…')}</div>
  </div>
  if (stage === 'missing') return <div className="food-scan">
    <h3>{t('Product not found')}</h3>
    <div className="muted small" style={{ margin: '4px 0 16px', lineHeight: 1.5 }}>
      {err === 'offline' ? t('No connection. Try again or add the meal by hand.') : t('This barcode is not in Open Food Facts yet. Add the meal by hand.')}
    </div>
    <Button variant="primary" icon="barcode" onClick={() => setStage('scan')} style={{ marginBottom: 8 }}>{t('Scan again')}</Button>
    <Button variant="tinted" onClick={close}>{t('Cancel')}</Button>
  </div>
  return <ProductView product={product} start={start} onAdd={add} onRescan={() => setStage('scan')} />
}

/** Opens the scanner; `initial` ({ product, amount }) opens a product already known instead. */
export const foodScanSheet = (initial, day = todayISO()) =>
  useUI.getState().openSheet(close => <FoodScan close={close} day={day} initial={initial} />)
