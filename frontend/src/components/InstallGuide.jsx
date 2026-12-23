import { useState } from 'react'
import { IosSteps } from './InstallOffer.jsx'
import { openNews } from './GymTrackNews.jsx'
import { useUI } from '../store/useUI.js'
import { Section, Button } from './ui.jsx'
import { pushSupported, enablePush } from '../lib/push.js'
import { t } from '../lib/i18n.js'

// Settings → Install the app (GymTrack): how to put the web app on the home screen, on iPhone and
// on Android, how to turn notifications on (an iPhone only allows them in the installed app), and
// why an icon added earlier keeps its old look. Written for people who have never done it.

const installed = () => {
  try { return !!(window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true) } catch { return false }
}
const IOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)
const permission = () => { try { return 'Notification' in window ? Notification.permission : 'unsupported' } catch { return 'unsupported' } }

function Steps({ items }) {
  return <ol className="guide-steps">{items.map(s => <li key={s}>{s}</li>)}</ol>
}
// An explanation, not a setting: plain text, so the Settings search does not expect to find it.
function Note({ tone, children, sub }) {
  return <div className={'guide-note' + (tone ? ' ' + tone : '')}><div>{children}</div>{sub && <div className="muted small">{sub}</div>}</div>
}

export default function InstallGuide() {
  const toast = useUI(s => s.toast)
  const [perm, setPerm] = useState(permission)
  const [busy, setBusy] = useState(false)
  const site = location.host
  const on = installed()

  const turnOn = async () => {
    setBusy(true)
    try { await enablePush(); toast(t('Notifications are on.')) } catch (e) { if (e?.code === 'default') toast(e.message) /* 'denied': the note below says how */ }
    setPerm(permission()); setBusy(false)
  }

  const iosStuck = IOS && !on
  return <>
    <Section footer={on ? null : t('Sign in after installing: your data comes back from your account.')}>
      <Note tone={on ? 'ok' : ''}>{on ? t('You are using the installed app. All set.') : t('Not installed yet: follow the steps for your phone.')}</Note>
    </Section>

    <Section title={t('On iPhone (Safari)')} footer={t('Needs iOS 16.4 or later for notifications.')}>
      <div className="inst-guide-ios"><p className="muted small" style={{ margin: '4px 0 0' }}>{t('Open {0} in Safari.', site)}</p><IosSteps /></div>
    </Section>

    <Section title={t('On Android (Chrome)')}>
      <Steps items={[
        t('Open {0} in Chrome.', site),
        t('Tap ⋮ at the top right, then Install app (or Add to Home screen).'),
        t('Open GymTrack from its icon.'),
      ]} />
    </Section>

    <Section title={t('Notifications')} footer={t('Then choose what you get in Settings → Reminders.')}>
      <Note>{t('Session reminders, the rest timer and gymbro invitations come as notifications.')}</Note>
      {perm === 'granted'
        ? <Note tone="ok">{t('Notifications are on.')}</Note>
        : perm === 'denied'
          ? <Note tone="warn" sub={t('iPhone: Settings → Notifications → GymTrack → Allow Notifications. Android: hold the GymTrack icon → App info → Notifications.')}>{t('Notifications are blocked on this phone.')}</Note>
          : iosStuck || !pushSupported()
            ? <Note tone="warn">{t('Install the app first (steps above): on iPhone, Safari does not allow notifications for a website.')}</Note>
            : <div style={{ padding: '4px 16px 12px' }}><Button variant="primary" disabled={busy} onClick={turnOn}>{t('Turn on notifications')}</Button></div>}
    </Section>

    <Section title={t('New logo or name?')}>
      <Note sub={t('To get the new one, delete the icon (your data stays in your account), then add it again from Safari or Chrome.')}>{t('The home screen keeps the icon from the day you added it.')}</Note>
    </Section>

    {/* GymTrack: What's new left the Home shortcuts (design audit 2026-12); it stays one tap away here. */}
    <Section>
      <div style={{ padding: '4px 16px 12px' }}><Button variant="tinted" icon="sparkles" onClick={openNews}>{t('What’s new')}</Button></div>
    </Section>
  </>
}
