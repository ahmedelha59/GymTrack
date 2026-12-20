// GymTrack: after sign-in, a sheet that offers to put the app on the home screen (lib/install-offer.js).
// Android: Chrome's own install dialog behind one button. iPhone: Safari allows no such button,
// so the sheet shows the two taps, with the icons Safari draws. Settings → Install the app keeps
// the full guide.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useTour } from '../lib/tour.js'
import { Button } from './ui.jsx'
import { MOBILE } from '../lib/mobile.js'
import { offerDue } from '../lib/tour-offer.js'
import { offerKind, isInstalled, phoneOf, canPromptInstall, promptInstall, onInstallChange, readSeen, markSeen, shownThisVisit, markShownThisVisit } from '../lib/install-offer.js'
import { t } from '../lib/i18n.js'

function Step({ n, children }) {
  return <li className="inst-step"><span className="inst-n">{n}</span><div className="grow">{children}</div></li>
}

/**
 * The iPhone steps, each with a picture of Safari at that moment (public/install, taken on iOS 26
 * in French). Shared with Settings → Install the app.
 */
export function IosSteps() {
  const shot = (n, alt) => <img className="inst-shot" src={`./install/ios-${n}.jpg`} alt={alt} loading="lazy" decoding="async" />
  return <ol className="inst-steps">
    <Step n="1"><div>{t('In Safari, tap ••• at the bottom right, then Share.')}</div><div className="muted small">{t('On older iPhones, the Share button is right in the bottom bar.')}</div>{shot(1, t('Share in Safari’s menu'))}</Step>
    <Step n="2"><div>{t('Tap See more (the arrow).')}</div>{shot(2, t('See more in the share sheet'))}</Step>
    <Step n="3"><div>{t('Choose Add to Home Screen.')}</div>{shot(3, t('Add to Home Screen'))}</Step>
    <Step n="4"><div>{t('Keep Open as Web App on, then tap Add.')}</div>{shot(4, t('The Add button'))}</Step>
    <Step n="5">{t('Open GymTrack from its new icon: that is where notifications work.')}</Step>
  </ol>
}

function Offer({ kind, close }) {
  const [busy, setBusy] = useState(false)
  const later = () => close()
  const never = () => { markSeen(true); close() }
  const install = async () => {
    setBusy(true)
    const ok = await promptInstall()
    setBusy(false)
    if (ok) markSeen(true)
    close()
  }
  return <div className="inst-offer">
    <img className="inst-logo" src="./icon-180.png" alt="" width="64" height="64" />
    <h3 style={{ margin: '10px 0 4px' }}>{t('Put GymTrack on your home screen')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('GymTrack is a website you use as an app: add it to your home screen to open it full screen and get your reminders and gymbro invitations as notifications.')}</p>
    {kind === 'android'
      ? <Button variant="primary" icon="plus" disabled={busy} onClick={install}>{t('Install the app')}</Button>
      : kind === 'ios' ? <IosSteps /> : <ol className="inst-steps">
        {kind === 'ios' ? null : <>
          <Step n="1">{t('Tap ⋮ at the top right of Chrome.')} <span className="inst-ic inst-dots" aria-hidden="true">⋮</span></Step>
          <Step n="2">{t('Choose Install app (or Add to Home screen).')}</Step>
          <Step n="3">{t('Open GymTrack from its new icon.')}</Step>
        </>}
      </ol>}
    <div className="duo-actions news-actions">
      {kind !== 'android' && <Button variant="primary" onClick={later}>{t('Got it')}</Button>}
      {kind === 'android' && <Button variant="ghost" onClick={later}>{t('Later')}</Button>}
      <button type="button" className="inst-never" onClick={never}>{t('Do not show this again')}</button>
    </div>
  </div>
}

/** Mounted on Home: offers the install once someone is signed in, when nothing else is on screen. */
export default function InstallOffer() {
  const uid = useStore(s => s.user?.id || '')
  const signedIn = !!uid
  const busy = useStore(s => !!s.S.active || !!s.tourSandbox)
  const tour = useTour()
  const [prompt, setPrompt] = useState(canPromptInstall)
  useEffect(() => onInstallChange(() => setPrompt(canPromptInstall())), [])
  useEffect(() => {
    if (busy || tour) return
    const kind = offerKind({ signedIn, installed: isInstalled(), phone: phoneOf(), native: MOBILE, prompt, seen: readSeen(), shown: shownThisVisit(uid) })
    if (!kind) return
    // Waits its turn: after the first-run question (tour) and any sheet or dialog on screen.
    const id = setInterval(() => {
      if (useUI.getState().sheets.length || offerDue() || document.querySelector('[aria-modal="true"], [role="alertdialog"]')) return
      clearInterval(id)
      useUI.getState().openSheet(close => <Offer kind={kind} close={close} />)
      markShownThisVisit(uid)   // shown: once per visit, even if it is swiped away
    }, 1500)
    return () => clearInterval(id)
  }, [uid, busy, tour, prompt])   // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
