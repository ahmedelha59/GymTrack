import { useEffect } from 'react'
import { t } from '../lib/i18n.js'
import { useStore } from '../store/useStore.js'
import { BrandMark } from './BrandLogo.jsx'

const AGAIN_MS = 60e3

/** GymTrack closed for a while by its owner (GET /api/config `maintenance`): what is shown to a member. */
export const underMaintenance = (config, user) => !!config?.maintenance && !!user && !user.owner

// Instead of the app, but never over a workout (App.jsx): that one runs on the device and is saved
// here. Asks again every minute, and on coming back to it, so the app opens by itself.
export default function Maintenance() {
  const note = useStore(s => s.config?.maintenance?.note)
  useEffect(() => {
    const ask = () => { if (document.visibilityState !== 'hidden') useStore.getState().refreshConfig() }
    const id = setInterval(ask, AGAIN_MS)
    document.addEventListener('visibilitychange', ask)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', ask) }
  }, [])
  return <div className="narrow hd-gate" role="status">
    <BrandMark height={44} />
    <h1>{t('GymTrack is closed for maintenance')}</h1>
    {note && <p>{note}</p>}
    <p className="muted">{t('Your workouts stay on this device. The app opens again by itself.')}</p>
  </div>
}
