import { useState } from 'react'
import CardHead from './CardHead.jsx'
import Icon from './Icon.jsx'
import { Button, Row, Segmented, TextField } from './ui.jsx'
import { t, getLang } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.ts'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { targetsFor, mealsOn, totalsOf, withMeal, withoutMeal, PHASES } from '../lib/nutrition.ts'
import { ideasFor, ideaName } from '../lib/meal-ideas.ts'
import { estimateMeal } from '../lib/nutrition-estimate.ts'
import { gymtrackCoachOn } from '../lib/coach-gymtrack.js'
import { proWall } from './ProWall.jsx'
import { foodScanSheet } from './FoodScan.jsx'
import { readRecent, portionOf } from '../lib/food-facts.ts'

// GymTrack: calories and protein for today against the targets of your phase (lib/nutrition.ts,
// from the knowledge base), the meals you logged, and ideas from your ebooks (lib/meal-ideas.ts).
// A meal is typed in words and the coach estimates it; the numbers stay yours to correct.
const update = (...a) => useStore.getState().update(...a)
const toast = msg => useUI.getState().toast(msg)
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const phaseLabel = ph => (ph === 'bulk' ? t('Bulk') : ph === 'cut' ? t('Cut') : t('Maintain'))

function Bar({ value, target }) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0
  const over = target && value > target * 1.05
  return <div className="nutri-bar" aria-hidden="true">
    <span style={{ width: pct + '%', background: over ? 'var(--orange)' : 'var(--acc)' }} />
  </div>
}

function Line({ label, value, target, unit }) {
  return <div className="nutri-line">
    <div className="row between small">
      <span>{label}</span>
      <span className="muted">{fmtNum(Math.round(value))}{target ? ' / ' + fmtNum(target) : ''} {unit}</span>
    </div>
    <Bar value={value} target={target} />
  </div>
}

/** The day's calories as a ring (design audit 2026-12: the number and its target in little room). */
function Ring({ value, target, icon = 'apple', className = '' }) {
  const r = 20, c = 2 * Math.PI * r
  const p = target ? Math.min(1, value / target) : 0
  const over = target && value > target * 1.05
  return <svg className={'nutri-ring ' + className} viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r={r} className="nutri-ring-bg" />
    <circle cx="24" cy="24" r={r} className="nutri-ring-fg" style={{ stroke: over ? 'var(--orange)' : 'var(--acc)' }}
      strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 24 24)" />
    <foreignObject x="12" y="12" width="24" height="24"><div className="nutri-ring-i"><Icon name={icon} /></div></foreignObject>
  </svg>
}

export function NutritionCard({ S }) {
  const day = todayISO()
  const tg = targetsFor(S)
  const tot = totalsOf(mealsOn(S, day))
  const set = !!S?.nutrition?.phase
  if (!set) return <div className="card tap-host nutrition-card" data-tour="home-nutrition">
    <CardHead icon="apple" tint="var(--red)" title={t('Nutrition')} sub={t('Pick your phase to get your calories and protein')}
      open={{ onClick: nutritionSheet, haspopup: 'dialog' }} action={<Icon name="chevronRight" className="chev" />} />
  </div>
  // GymTrack: one compact card, the ring and the two numbers that matter, + to log a meal.
  return <div className="card tap-host nutrition-card nutri-mini" data-tour="home-nutrition">
    <button type="button" className="tap-main nutri-mini-main" onClick={nutritionSheet} aria-haspopup="dialog"
      aria-label={t('Nutrition') + ', ' + fmtNum(Math.round(tot.kcal)) + (tg.kcal ? ' / ' + fmtNum(tg.kcal) : '') + ' kcal'}>
      <Ring value={tot.kcal} target={tg.kcal} />
      <span className="nutri-mini-t">
        <span className="lbl2">{t('Today')} · {phaseLabel(tg.phase)}</span>
        <span className="nutri-mini-k"><b>{fmtNum(Math.round(tot.kcal))}</b>{tg.kcal ? <span className="muted"> / {fmtNum(tg.kcal)} kcal</span> : ' kcal'}</span>
        <span className="small muted">{t('Protein')} {fmtNum(Math.round(tot.p))}{tg.protein ? ' / ' + fmtNum(tg.protein) : ''} g</span>
      </span>
    </button>
    <button type="button" className="iconbtn nutri-mini-add" onClick={nutritionSheet} aria-label={t('Log a meal')}><Icon name="plus" /></button>
  </div>
}

/** GymTrack: Home's "Today's intake" card: the calories in a ring and in figures, then protein,
    carbs and fat each against its target. The card opens Nutrition; + is one tap to log a meal. */
export function TodayIntake({ S }) {
  const tg = targetsFor(S)
  const tot = totalsOf(mealsOn(S, todayISO()))
  const macro = (label, v, target) => <div className="intake-m">
    <span className="intake-ml">{label}</span>
    <span className="intake-mv"><b>{fmtNum(Math.round(v))}</b><span>{target ? ' / ' + fmtNum(target) : ''} g</span></span>
    <Bar value={v} target={target} />
  </div>
  return <div className="card tap-host intake nutrition-card" data-tour="home-nutrition">
    <div className="intake-top">
      <Ring value={tot.kcal} target={tg.kcal} icon="utensils" className="intake-ring" />
      <button type="button" className="tap-main intake-main" onClick={nutritionSheet} aria-haspopup="dialog"
        aria-label={t('Today’s intake') + ', ' + fmtNum(Math.round(tot.kcal)) + (tg.kcal ? ' / ' + fmtNum(tg.kcal) : '') + ' kcal'}>
        <span className="intake-t">{t('Today’s intake')}<Icon name="chevronRight" /></span>
        <span className="intake-k"><b>{fmtNum(Math.round(tot.kcal))}</b><span>{tg.kcal ? ' / ' + fmtNum(tg.kcal) : ''} kcal</span></span>
      </button>
      <button type="button" className="iconbtn intake-add" onClick={nutritionSheet} aria-label={t('Log a meal')}><Icon name="plus" /></button>
    </div>
    <div className="intake-macros">
      {macro(t('Protein'), tot.p, tg.protein)}
      {macro(t('Carbs'), tot.c, tg.carbs)}
      {macro(t('Fat'), tot.f, tg.fat)}
    </div>
  </div>
}

/** GymTrack: Home's food tile: the calories eaten today against the day's target in a ring, the
    protein under it. A tap opens Nutrition; with no phase chosen yet the target is the estimate. */
export function NutritionTile({ S }) {
  const tg = targetsFor(S)
  const tot = totalsOf(mealsOn(S, todayISO()))
  const set = !!S?.nutrition?.phase
  const pct = tg.kcal ? Math.round((tot.kcal / tg.kcal) * 100) : 0
  return <div className="tile tile-food nutrition-card" data-tour="home-nutrition" role="button" tabIndex={0}
    onClick={nutritionSheet} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); nutritionSheet() } }} aria-haspopup="dialog"
    aria-label={t('Nutrition') + ', ' + fmtNum(Math.round(tot.kcal)) + (tg.kcal ? ' / ' + fmtNum(tg.kcal) : '') + ' kcal'}>
    <div className="tile-top">
      <Ring value={tot.kcal} target={tg.kcal} />
      {tg.kcal ? <span className="tile-pct">{pct}%</span> : null}
    </div>
    <div className="tile-txt">
      <div className="lbl2">{set ? t('Nutrition') + ' · ' + phaseLabel(tg.phase) : t('Nutrition')}</div>
      <div className="tile-v">{fmtNum(Math.round(tot.kcal))}<small>{tg.kcal ? ' / ' + fmtNum(tg.kcal) : ''} kcal</small></div>
      <div className="small muted tile-sub">{t('Protein')} {fmtNum(Math.round(tot.p))}{tg.protein ? ' / ' + fmtNum(tg.protein) : ''} g</div>
    </div>
  </div>
}

function MealForm({ day }) {
  const [text, setText] = useState('')
  const [kcal, setKcal] = useState('')
  const [p, setP] = useState('')
  const [c, setC] = useState('')
  const [f, setF] = useState('')
  const [busy, setBusy] = useState(false)
  const coach = gymtrackCoachOn()
  const estimate = async () => {
    if (!text.trim() || busy || proWall('nutrition')) return
    setBusy(true)
    const r = await estimateMeal(text, { lang: getLang() })
    setBusy(false)
    if ('error' in r) {
      // The page did not know yet that this is for subscribers: it does now.
      if (r.error === 'pro') { await useStore.getState().refreshConfig(); if (proWall('nutrition') || proWall('coach')) return }
      toast(r.error === 'signed-out' ? t('Sign in to use the coach') : r.error === 'offline' ? t('No connection. Type the numbers yourself.') : t('The coach could not estimate it. Type the numbers yourself.'))
      return
    }
    setText(r.t); setKcal(String(r.kcal)); setP(String(r.p)); setC(r.c != null ? String(r.c) : ''); setF(r.f != null ? String(r.f) : '')
  }
  const add = () => {
    const k = Math.round(Number(kcal)), g = Math.round(Number(p) * 10) / 10
    if (!text.trim()) { toast(t('Name the meal first')); return }
    if (!(k >= 0) || !(g >= 0) || kcal === '' || p === '') { toast(t('Enter the calories and protein')); return }
    // carbs and fat are optional: an empty field adds nothing
    const gr = v => Math.round(Number(v) * 10) / 10 || 0
    update(s => { s.food = withMeal(s.food, day, { id: newId(), t: text.trim(), kcal: k, p: g, c: gr(c), f: gr(f), at: Date.now() }) })
    setText(''); setKcal(''); setP(''); setC(''); setF('')
    toast(t('Meal added'))
  }
  return <div className="sect-b nutri-form">
    <label className="lrow-t" htmlFor="nutri-meal">{t('What did you eat?')}</label>
    <TextField id="nutri-meal" value={text} maxLength={400} placeholder={t('200 g chicken, rice, broccoli')}
      onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && coach) estimate() }} />
    {coach && <Button size="sm" variant="ghost" icon="sparkles" disabled={busy || !text.trim()} onClick={estimate}>{busy ? t('Estimating…') : t('Estimate with the coach')}</Button>}
    <div className="row" style={{ gap: 8, marginTop: 8 }}>
      <label className="nutri-num">kcal
        <TextField inputMode="numeric" value={kcal} onChange={e => setKcal(e.target.value.replace(/[^\d]/g, ''))} aria-label={t('Calories')} /></label>
      <label className="nutri-num">{t('Protein')} (g)
        <TextField inputMode="decimal" value={p} onChange={e => setP(e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))} aria-label={t('Protein')} /></label>
    </div>
    <div className="row" style={{ gap: 8, marginTop: 8 }}>
      <label className="nutri-num">{t('Carbs')} (g)
        <TextField inputMode="decimal" value={c} onChange={e => setC(e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))} aria-label={t('Carbs')} /></label>
      <label className="nutri-num">{t('Fat')} (g)
        <TextField inputMode="decimal" value={f} onChange={e => setF(e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))} aria-label={t('Fat')} /></label>
    </div>
    <Button variant="primary" onClick={add} style={{ marginTop: 10 }}>{t('Add the meal')}</Button>
  </div>
}

function Targets({ st }) {
  const cfg = st.nutrition || {}
  const tg = targetsFor(st)
  const setCfg = patch => update(s => { s.nutrition = { ...(s.nutrition || {}), phase: (s.nutrition || {}).phase || tg.phase, ...patch } })
  const num = (key, label, hint) => <label className="nutri-num">{label}
    <TextField inputMode="numeric" value={cfg[key] ?? ''} placeholder={hint ? String(hint) : ''}
      onChange={e => { const v = e.target.value.replace(/[^\d]/g, ''); setCfg({ [key]: v ? Number(v) : undefined }) }} aria-label={label} /></label>
  return <>
    <h4 className="sec">{t('Your phase')}</h4>
    <Segmented value={cfg.phase || null} onChange={v => setCfg({ phase: v })}
      options={PHASES.map(ph => ({ value: ph, label: phaseLabel(ph) }))} />
    <div className="small dim" style={{ margin: '8px 0 12px' }}>
      {tg.kg
        ? t('From your last weigh-in ({0} kg): maintenance about {1} kcal. Bulk adds about 250 kcal, a cut takes off about 300. Protein: 1.8 to 2.2 g per kg.', fmtNum(tg.kg), fmtNum(tg.maint))
        : t('Log your weight to get targets from it, or type your own below.')}
    </div>
    <div className="row" style={{ gap: 8 }}>
      {num('maint', t('Your maintenance'), tg.from === 'estimate' ? tg.maint : null)}
      {num('kcal', t('Calories target'), cfg.kcal ? null : tg.kcal)}
      {num('protein', t('Protein target') + ' (g)', cfg.protein ? null : tg.protein)}
    </div>
    <div className="small dim" style={{ marginTop: 6 }}>{t('Your maintenance is what you eat over a week while your weight stays the same. Empty fields follow the estimate.')}</div>
  </>
}

function NutritionSheet() {
  const st = useStore(s => s.S)
  const day = todayISO()
  const meals = mealsOn(st, day)
  const tot = totalsOf(meals)
  const tg = targetsFor(st)
  const left = tg.protein ? tg.protein - tot.p : null
  const ideas = ideasFor(tg.phase, left).slice(0, 8)
  const recent = readRecent()
  const lang = getLang()
  const addIdea = m => {
    update(s => { s.food = withMeal(s.food, day, { id: newId(), t: ideaName(m, lang), kcal: m.kcal, p: m.p, at: Date.now() }) })
    toast(t('Meal added'))
  }
  return <div className="nutrition-sheet">
    <h3>{t('Nutrition')}</h3>
    <Line label={t('Calories')} value={tot.kcal} target={tg.kcal} unit="kcal" />
    <Line label={t('Protein')} value={tot.p} target={tg.protein} unit="g" />
    <Line label={t('Carbs')} value={tot.c} target={tg.carbs} unit="g" />
    <Line label={t('Fat')} value={tot.f} target={tg.fat} unit="g" />
    {tg.kcal && <div className="small dim" style={{ marginTop: 4 }}>
      {tot.kcal <= tg.kcal ? t('{0} kcal left today', fmtNum(tg.kcal - tot.kcal)) : t('{0} kcal over today', fmtNum(tot.kcal - tg.kcal))}
      {left != null && left > 0 ? ' · ' + t('{0} g protein to go', fmtNum(Math.round(left))) : ''}
    </div>}
    <h4 className="sec">{t('Add a meal')}</h4>
    {/* GymTrack: a pack's barcode gives its macros (components/FoodScan.jsx, Open Food Facts). */}
    <Button variant="primary" icon="barcode" className="nutri-scan" onClick={() => foodScanSheet(null, day)}>{t('Scan a product')}</Button>
    {recent.length > 0 && <>
      <div className="lbl2 nutri-recent-t">{t('Recent products')}</div>
      <div className="sect-b">
        {recent.slice(0, 6).map(r => { const m = portionOf(r.product.per100, r.amount)
          return <Row key={r.product.code} title={r.product.name}
            subtitle={fmtNum(r.amount) + ' ' + r.product.unit + ' · ' + fmtNum(m.kcal) + ' kcal · ' + fmtNum(m.p) + ' g ' + t('protein')}>
            <Button size="sm" variant="ghost" icon="plusCircle" aria-label={t('Add {0}', r.product.name)} onClick={() => foodScanSheet(r, day)} />
          </Row> })}
      </div>
    </>}
    <MealForm day={day} />
    <h4 className="sec">{t('Today')}</h4>
    <div className="sect-b">
      {meals.length ? meals.map(m => <Row key={m.id} title={m.t} subtitle={fmtNum(m.kcal) + ' kcal · ' + fmtNum(m.p) + ' g ' + t('protein')}>
        <Button size="sm" variant="ghost" icon="trash" aria-label={t('Remove {0}', m.t)} onClick={() => update(s => { s.food = withoutMeal(s.food, day, m.id) })} />
      </Row>) : <div className="small dim" style={{ padding: 12 }}>{t('No meals logged today.')}</div>}
    </div>
    <h4 className="sec">{t('Meal ideas')}</h4>
    <div className="small dim" style={{ marginBottom: 6 }}>{t('From your programmes. The numbers are rough: correct them after adding if needed.')}</div>
    <div className="sect-b">
      {ideas.map(m => <Row key={m.id} title={ideaName(m, lang)} subtitle={fmtNum(m.kcal) + ' kcal · ' + fmtNum(m.p) + ' g ' + t('protein')}>
        <Button size="sm" variant="ghost" icon="plusCircle" aria-label={t('Add {0}', ideaName(m, lang))} onClick={() => addIdea(m)} />
      </Row>)}
    </div>
    <Targets st={st} />
  </div>
}

export const nutritionSheet = () => useUI.getState().openSheet(() => <NutritionSheet />)
