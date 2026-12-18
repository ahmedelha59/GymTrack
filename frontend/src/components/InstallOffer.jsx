// GymTrack: after sign-in, a sheet that offers to put the app on the home screen (lib/install-offer.js).
// Android: Chrome's own install dialog behind one button. iPhone: Safari allows no such button,
// so the sheet shows the two taps, with the icons Safari draws. Settings → Install the app keeps
// the full guide.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useTour } from '../lib/tour.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { MOBILE } from '../lib/mobile.js'
import { offerDue } from '../lib/tour-offer.js'
import { offerKind, isInstalled, phoneOf, canPromptInstall, promptInstall, onInstallChange, readSeen, markSeen } from '../lib/install-offer.js'
import { t } from '../lib/i18n.js'

function Step({ n, children }) {
  return <li className="inst-step"><span className="inst-n">{n}</span><div className="grow">{children}</div></li>
}

function Offer({ kind, close }) {
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const later = () => { markSeen(false); close() }
  const never = () => { markSeen(true); close() }
  const install = async () => {
    setBusy(true)
    const ok = await promptInstall()
    setBusy(false)
    markSeen(ok)
    close()
  }
  return <div className="inst-offer">
    <img className="inst-logo" src="./icon-180.png" alt="" width="64" height="64" />
    <h3 style={{ margin: '10px 0 4px' }}>{t('Put GymTrack on your home screen')}</h3>
    <p className="muted" style={{ marginTop: 0 }}>{t('It opens full screen like an app, and you get your reminders and gymbro invitations as notifications.')}</p>
    {kind === 'android'
      ? <Button variant="primary" icon="plus" disabled={busy} onClick={install}>{t('Install the app')}</Button>
      : <ol className="inst-steps">
        {kind === 'ios' ? <>
          <Step n="1">{t('Tap Share at the bottom of Safari')} <span className="inst-ic"><Icon name="share" /></span></Step>
          <Step n="2">{t('Choose Add to Home Screen')} <span className="inst-ic"><Icon name="plus" /></span>{t(', then Add.')}</Step>
          <Step n="3">{t('Open GymTrack from its new icon.')}</Step>
        </> : <>
          <Step n="1">{t('Tap ⋮ at the top right of Chrome.')} <span className="inst-ic inst-dots" aria-hidden="true">⋮</span></Step>
          <Step n="2">{t('Choose Install app (or Add to Home screen).')}</Step>
          <Step n="3">{t('Open GymTrack from its new icon.')}</Step>
        </>}
      </ol>}
    <div className="duo-actions news-actions">
      {kind !== 'android' && <Button variant="primary" onClick={later}>{t('Got it')}</Button>}
      <Button variant="ghost" onClick={kind === 'android' ? later : () => { later(); nav('/settings/guide') }}>{kind === 'android' ? t('Later') : t('See the full guide')}</Button>
      <button type="button" className="inst-never" onClick={never}>{t('Do not show this again')}</button>
    </div>
  </div>
}

/** Mounted on Home: offers the install once someone is signed in, when nothing else is on screen. */
export default function InstallOffer() {
  const signedIn = useStore(s => !!s.user)
  const busy = useStore(s => !!s.S.active || !!s.tourSandbox)
  const tour = useTour()
  const [prompt, setPrompt] = useState(canPromptInstall)
  useEffect(() => onInstallChange(() => setPrompt(canPromptInstall())), [])
  useEffect(() => {
    if (busy || tour) return
    const kind = offerKind({ signedIn, installed: isInstalled(), phone: phoneOf(), native: MOBILE, prompt, seen: readSeen() })
    if (!kind) return
    // Waits its turn: after the first-run question (tour) and any sheet or dialog on screen.
    const id = setInterval(() => {
      if (useUI.getState().sheets.length || offerDue() || document.querySelector('[aria-modal="true"], [role="alertdialog"]')) return
      clearInterval(id)
      useUI.getState().openSheet(close => <Offer kind={kind} close={close} />)
      markSeen(false)   // shown: not again this week, even if it is swiped away
    }, 1500)
    return () => clearInterval(id)
  }, [signedIn, busy, tour, prompt])
  return null
}
