// GymTrack: the username (lib/handle.js holds its rules). The field that says while you type
// whether it is well made and free, and the full-screen step for an account that has none yet.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { BrandMark } from './BrandLogo.jsx'
import { leaveServer } from './ServerSync.jsx'
import { api } from '../lib/api.js'
import { cleanHandle, handleProblem, isFounder, FOUNDER, HANDLE_MIN, HANDLE_MAX } from '../lib/handle.js'
import { useSocial, warmMe, loadMe, saveMe, socialError } from '../lib/social.js'
import { MOBILE } from '../lib/mobile.js'
import { DEMO } from '../lib/demo.js'
import { t, tn } from '../lib/i18n.js'

const rule = () => t('At least {0} characters. Letters, numbers, dots and underscores.', HANDLE_MIN)
/** What is wrong with it, in words. */
export function handleText(code, h = '') {
  switch (code) {
    case 'chars': return t('Only letters, numbers, dots and underscores.')
    case 'start': return t('Start with a letter or a number.')
    case 'short': return tn('{0} more character', '{0} more characters', HANDLE_MIN - h.length)
    case 'reserved': return t('This username is reserved.')
    case 'taken': return t('This username is taken.')
    default: return rule()
  }
}

/** `own`: the username this account has already. `onOk(true)` once it can be used. */
export function HandleField({ id = 'handle', value, onChange, onOk, own = '' }) {
  // `is`: '' (nothing to say yet), 'good' or 'bad'; `free`: others to take when this one is not.
  const [st, setSt] = useState({ is: '', text: '' })
  useEffect(() => {
    const say = (is, text, ok, free) => { setSt({ is, text, free }); onOk(ok) }
    if (own && value === own) { say('', rule(), true); return }
    // The founder's own is too short for anyone else: the server knows whose it is.
    const why = value === FOUNDER ? '' : handleProblem(value)
    if (why) { say(why === 'empty' || why === 'short' ? '' : 'bad', handleText(why, value), false); return }
    say('', t('Checking…'), false)
    let gone = false
    const id = setTimeout(async () => {
      let r
      // No answer: it may be sent, and the server decides then.
      try { r = await api('/api/handle?h=' + encodeURIComponent(value)) } catch { if (!gone) say('', rule(), true); return }
      if (gone) return
      if (r?.ok) say('good', t('Available'), true)
      else if (value === FOUNDER) say('', handleText('short', value), false)
      else if (r?.free?.length) say('bad', t('Taken. Try:'), false, r.free)
      else say('bad', handleText(r?.code, value), false)
    }, 350)
    return () => { gone = true; clearTimeout(id) }
  }, [value, own])   // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <div className={'hd-in ' + st.is}>
      <span aria-hidden="true">@</span>
      <input id={id} name="username" autoComplete="username" aria-label={t('Username')} aria-describedby={id + '-say'} aria-invalid={st.is === 'bad' || undefined}
        placeholder={t('Username')} maxLength={HANDLE_MAX} value={value} onChange={e => onChange(cleanHandle(e.target.value))}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" />
      {st.is && <Icon name={st.is === 'good' ? 'check' : 'xmark'} />}
    </div>
    <p className={'hd-say ' + st.is} id={id + '-say'} role="status">{st.text}</p>
    {!!st.free?.length && <div className="hd-free">{st.free.map(h => <button key={h} type="button" dir="ltr" onClick={() => onChange(h)}>{h}</button>)}</div>}
  </>
}

/** Beside the founder's username. `p`: a person as the server gives them. */
export const FounderTag = () => <span className="hd-founder"><Icon name="crown" />{t('Founder')}</span>
export const founder = p => isFounder(p?.handle) && !p.bare

/** Whether the account signed in here still has to choose its username. Never during a workout,
    and not before the server said so (without a network the app works as it did). */
export function useNeedsHandle() {
  const uid = useStore(s => (!MOBILE && !DEMO && s.ready && s.user?.id) || '')
  const training = useStore(s => !!s.S.active)
  const me = useSocial(s => (s.uid === uid ? s.me : undefined))
  useEffect(() => {
    // What this device kept of the profile first: with it there is nothing to ask here.
    if (!uid || me !== undefined || warmMe(uid)) return
    const ask = () => { if (document.visibilityState !== 'hidden') loadMe(uid).catch(() => {}) }
    ask()
    window.addEventListener('online', ask); document.addEventListener('visibilitychange', ask)
    return () => { window.removeEventListener('online', ask); document.removeEventListener('visibilitychange', ask) }
  }, [uid, me])
  return !!uid && me === null && !training
}

// The changes this device could not send yet, as a file, should someone sign out with some left.
function download() {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(useStore.getState().S, null, 2)], { type: 'application/json' }))
  a.download = 'gymtrack-backup.json'; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function HandleGate() {
  const uid = useStore(s => s.user?.id)
  const [handle, setHandle] = useState('')
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async ev => {
    ev.preventDefault()
    if (!ok || busy) return
    setBusy(true); setErr('')
    // Private: who may see the workouts is theirs to open up, in the profile.
    try {
      await saveMe(uid, { handle, bio: '', visibility: 'private', lifts: [] }, useStore.getState().S)
      useUI.getState().toast(t('@{0} is yours', handle))
    } catch (e) { setErr(socialError(e)); setBusy(false) }
  }
  return <div className="narrow hd-gate">
    <BrandMark height={44} />
    <h1>{t('Choose your username')}</h1>
    <p className="muted">{t('Your friends find you and follow you with it. It is unique: once taken, it is yours.')}</p>
    <form onSubmit={save} noValidate>
      <HandleField value={handle} onChange={v => { setHandle(v); setErr('') }} onOk={setOk} />
      {err && <div className="small" role="alert" style={{ color: 'var(--red)', marginTop: 8 }}>{err}</div>}
      <Button type="submit" variant="primary" disabled={!ok || busy}>{t('Continue')}</Button>
    </form>
    <p className="muted hd-safe"><Icon name="lock" />{t('Your workouts and records stay as they are.')}</p>
    <button type="button" className="hd-out" onClick={() => leaveServer('signout', { exportBackup: download, exportBackupZip: download, done: () => {} })}>{t('Sign out')}</button>
  </div>
}
