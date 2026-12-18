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

export function NutritionCard({ S }) {
  const day = todayISO()
  const tg = targetsFor(S)
  const tot = totalsOf(mealsOn(S, day))
  const set = !!S?.nutrition?.phase
  return <div className="card tap-host nutrition-card" data-tour="home-nutrition">
    <CardHead icon="apple" tint="var(--red)" eyebrow={set ? phaseLabel(tg.phase) : null} title={t('Nutrition')}
      sub={set ? null : t('Pick your phase to get your calories and protein')}
      open={{ onClick: nutritionSheet, haspopup: 'dialog' }} action={<Icon name="chevronRight" className="chev" />} />
    {set && <div className="card-head-indent">
      <Line label={t('Calories')} value={tot.kcal} target={tg.kcal} unit="kcal" />
      <Line label={t('Protein')} value={tot.p} target={tg.protein} unit="g" />
    </div>}
  </div>
}

function MealForm({ day }) {
  const [text, setText] = useState('')
  const [kcal, setKcal] = useState('')
  const [p, setP] = useState('')
  const [busy, setBusy] = useState(false)
  const coach = gymtrackCoachOn()
  const estimate = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    const r = await estimateMeal(text, { lang: getLang() })
    setBusy(false)
    if ('error' in r) {
      toast(r.error === 'signed-out' ? t('Sign in to use the coach') : r.error === 'offline' ? t('No connection. Type the numbers yourself.') : t('The coach could not estimate it. Type the numbers yourself.'))
      return
    }
    setText(r.t); setKcal(String(r.kcal)); setP(String(r.p))
  }
  const add = () => {
    const k = Math.round(Number(kcal)), g = Math.round(Number(p) * 10) / 10
    if (!text.trim()) { toast(t('Name the meal first')); return }
    if (!(k >= 0) || !(g >= 0) || kcal === '' || p === '') { toast(t('Enter the calories and protein')); return }
    update(s => { s.food = withMeal(s.food, day, { id: newId(), t: text.trim(), kcal: k, p: g, at: Date.now() }) })
    setText(''); setKcal(''); setP('')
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
  const lang = getLang()
  const addIdea = m => {
    update(s => { s.food = withMeal(s.food, day, { id: newId(), t: ideaName(m, lang), kcal: m.kcal, p: m.p, at: Date.now() }) })
    toast(t('Meal added'))
  }
  return <div className="nutrition-sheet">
    <h3>{t('Nutrition')}</h3>
    <Line label={t('Calories')} value={tot.kcal} target={tg.kcal} unit="kcal" />
    <Line label={t('Protein')} value={tot.p} target={tg.protein} unit="g" />
    {tg.kcal && <div className="small dim" style={{ marginTop: 4 }}>
      {tot.kcal <= tg.kcal ? t('{0} kcal left today', fmtNum(tg.kcal - tot.kcal)) : t('{0} kcal over today', fmtNum(tot.kcal - tg.kcal))}
      {left != null && left > 0 ? ' · ' + t('{0} g protein to go', fmtNum(Math.round(left))) : ''}
    </div>}
    <h4 className="sec">{t('Add a meal')}</h4>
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
