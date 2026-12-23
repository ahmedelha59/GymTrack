// GymTrack: the first launch of a new profile, in three short screens (design audit 2026-12):
// the goal (it sets the nutrition phase), the kind of programme (it makes and follows one, with
// its routines named and empty), and installing the app with its notifications. The 1-minute tour
// is offered at the end instead of up front. Every screen can be skipped; nothing is required.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { IosSteps } from './InstallOffer.jsx'
import { typeCopy, trName } from './ProgramList.jsx'
import { makeProgram, createProgram, follow, monthsAfter } from '../lib/gt-programs.js'
import { isInstalled, phoneOf, canPromptInstall, promptInstall } from '../lib/install-offer.js'
import { pushSupported, enablePush } from '../lib/push.js'
import { todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

const GOALS = [
  { id: 'muscle', phase: 'bulk', icon: 'dumbbell', label: () => t('Build muscle') },
  { id: 'fat', phase: 'cut', icon: 'flame', label: () => t('Lose fat') },
  { id: 'strength', phase: 'maintain', icon: 'trophy', label: () => t('Get stronger') },
  { id: 'fit', phase: 'maintain', icon: 'heart', label: () => t('Stay in shape') },
]
const TYPES = ['ul', 'ppl', 'split', 'full', 'hyrox', 'custom']

/** The goal a profile picked: the nutrition phase it sets, and the goal kept for the coach. */
export function applyGoal(s, id) {
  const g = GOALS.find(x => x.id === id)
  if (!g) return
  s.gtGoal = g.id
  s.nutrition = { ...(s.nutrition || {}), phase: g.phase }
}

export default function Welcome({ onTour, onDone }) {
  const cardRef = useRef(null)
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [step, setStep] = useState(0)
  const [type, setType] = useState(null)
  const [push, setPush] = useState(() => (typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'on' : ''))
  const [err, setErr] = useState('')
  useEffect(() => { cardRef.current?.focus() }, [step])
  const phone = phoneOf()
  const installed = isInstalled()
  const next = () => {
    if (step === 1 && type) {
      const made = makeProgram(type, { name: typeCopy(type).name, end: monthsAfter(todayISO(), 6), tr: type === 'split' ? trName : x => x })
      update(s => { createProgram(s, made); follow(s, made.prog.id) })
    }
    setStep(step + 1)
  }
  const turnOnPush = async () => {
    setErr('')
    try { await enablePush(); setPush('on') } catch (e) { setErr(e?.message || t('Could not turn on notifications.')) }
  }
  const dots = <div className="welcome-dots" aria-hidden="true">{[0, 1, 2].map(i => <span key={i} className={i === step ? 'on' : ''} />)}</div>
  return <div className="tour-card tour-center welcome-card" ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="welcome-t">
    {dots}
    {step === 0 && <>
      <h2 id="welcome-t">{t('What is your goal?')}</h2>
      <p className="welcome-sub">{t('It sets your calories and protein. You can change it later.')}</p>
      <div className="welcome-grid" role="radiogroup" aria-labelledby="welcome-t">
        {GOALS.map(g => <button key={g.id} type="button" role="radio" aria-checked={S.gtGoal === g.id}
          className={'welcome-goal' + (S.gtGoal === g.id ? ' on' : '')} onClick={() => update(s => applyGoal(s, g.id))}>
          <Icon name={g.icon} /><span>{g.label()}</span>
        </button>)}
      </div>
    </>}
    {step === 1 && <>
      <h2 id="welcome-t">{t('How do you train?')}</h2>
      <p className="welcome-sub">{t('We prepare the days of your programme. You add your exercises in Programme.')}</p>
      <div className="list menu-list welcome-types" role="radiogroup" aria-labelledby="welcome-t">
        {TYPES.map(k => { const c = typeCopy(k); return <button key={k} type="button" role="radio" aria-checked={type === k}
          className={'item menu-item' + (type === k ? ' accent' : '')} onClick={() => setType(type === k ? null : k)}>
          <div className="grow"><div className="tt">{c.name}</div><div className="ss">{c.about}</div></div>
          <span className={'menu-on' + (type === k ? ' is-on' : '')}><Icon name="check" /></span>
        </button> })}
      </div>
    </>}
    {step === 2 && <>
      <h2 id="welcome-t">{installed ? t('Turn on notifications') : t('Install the app')}</h2>
      {!installed && phone === 'ios' && <><p className="welcome-sub">{t('In Safari, add GymTrack to your Home Screen. It opens full screen and can send you notifications.')}</p><IosSteps /></>}
      {!installed && phone === 'android' && <>
        <p className="welcome-sub">{t('Add GymTrack to your Home Screen. It opens full screen and can send you notifications.')}</p>
        {canPromptInstall() ? <Button variant="tinted" icon="plus" onClick={() => promptInstall()}>{t('Install the app')}</Button>
          : <p className="welcome-sub">{t('In Chrome, tap ⋮ then “Add to Home screen”.')}</p>}
      </>}
      {!installed && !phone && <p className="welcome-sub">{t('On your phone, open GymTrack in the browser and add it to your Home Screen.')}</p>}
      {pushSupported() && <div className="welcome-push">
        <p className="welcome-sub">{t('Reminders before a workout, the rest timer, your gymbros’ messages.')}</p>
        {push === 'on' ? <div className="welcome-ok"><Icon name="check" />{t('Notifications are on')}</div>
          : <Button variant="tinted" icon="bell" onClick={turnOnPush}>{t('Turn on notifications')}</Button>}
        {err && <p className="welcome-err">{err}</p>}
      </div>}
      {!pushSupported() && phone === 'ios' && !installed && <p className="welcome-sub">{t('Once it is installed, turn on notifications in Settings.')}</p>}
    </>}
    <div className="tour-acts">
      {step < 2 ? <>
        <Button onClick={() => setStep(step + 1)}>{t('Skip')}</Button>
        <Button variant="primary" onClick={next}>{t('Continue')}</Button>
      </> : <>
        <Button onClick={onTour}>{t('1-minute tour')}</Button>
        <Button variant="primary" onClick={onDone}>{t('Let’s go')}</Button>
      </>}
    </div>
  </div>
}
