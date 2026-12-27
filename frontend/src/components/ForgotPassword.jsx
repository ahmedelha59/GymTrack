// GymTrack: the forgotten password, inside the sign-in sheet (PasswordAuth.jsx), on a server that
// sends reset codes by e-mail (GET /api/config → `reset_mail`; netlify/api-core.mjs). Three steps:
// ask for the code, type it, choose the new password, which signs in. It never says whether there
// is an account behind a name. `onAdmin`: the owner's own code, from the panel, is redeemed there.
import { useEffect, useRef, useState } from 'react'
import { t } from '../lib/i18n.js'
import { forgotPassword, forgotCode, forgotNew } from '../lib/api.js'
import { MIN_PASSWORD, passwordError } from './PasswordAuth.jsx'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'

const AGAIN_S = 60   // Supabase sends one account a code a minute at most
const field = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false }

export default function ForgotPassword({ name, setName, onBack, onAdmin, onSignedIn }) {
  const [step, setStep] = useState('ask')   // 'ask' | 'code' | 'new'
  const [code, setCode] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [left, setLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const first = useRef(null)
  useEffect(() => { const i = setTimeout(() => first.current?.focus(), 60); return () => clearTimeout(i) }, [step])
  useEffect(() => {
    if (left <= 0) return
    const i = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(i)
  }, [left])
  const run = async (e, job) => {
    e?.preventDefault()
    if (busy) return
    setBusy(true); setErr(null)
    try { await job() }
    catch (x) {
      setErr(passwordError(x))
      // The 10 minutes after a right code are over: only another code helps.
      if (step === 'new' && x?.data?.code === 'code-invalid') { setCode(''); setStep('code') }
    }
    finally { setBusy(false) }
  }
  const who = name.trim()
  const ask = e => {
    if (!who) { e?.preventDefault(); setErr(t('Enter your username or e-mail.')); return }
    return run(e, async () => { await forgotPassword(who); setCode(''); setLeft(AGAIN_S); setStep('code') })
  }
  const check = e => run(e, async () => { await forgotCode(who, code); setStep('new') })
  const save = e => run(e, async () => onSignedIn(await forgotNew(next)))
  const to = s => { setErr(null); setStep(s) }
  const long = [...next].length >= MIN_PASSWORD, same = !!again && next === again
  const alert = <div className="small fp-err" role="alert">{err}</div>

  if (step === 'code') {
    const [before, after] = t('If there is an account for {0}, its code has just been sent by e-mail. Check your spam folder too.', '\u0000').split('\u0000')
    return <>
      <h3>{t('Type your code')}</h3>
      <div className="muted small fp-lead">{before}<b><bdi>{who}</bdi></b>{after}</div>
      <form onSubmit={check} noValidate>
        <input ref={first} className="input fp-code" name="one-time-code" autoComplete="one-time-code" inputMode="numeric" maxLength={10} dir="ltr"
          aria-label={t('Code from the e-mail')} placeholder="00000000" value={code} onChange={e => { setErr(null); setCode(e.target.value.replace(/\D/g, '')) }} />
        {alert}
        <Button type="submit" variant="primary" disabled={busy || code.length < 6}>{t('Continue')}</Button>
      </form>
      <Button type="button" variant="ghost" className="dim fp-link" disabled={busy || left > 0} onClick={ask}>{left > 0 ? t('Send another code in {0} s', String(left)) : t('Send another code')}</Button>
      <Button type="button" variant="ghost" className="dim fp-link" onClick={() => to('ask')}>{t('Use another account')}</Button>
    </>
  }
  if (step === 'new') return <>
    <h3>{t('New password')}</h3>
    <div className="muted small fp-lead">{t('Your other devices will be signed out.')}</div>
    <form onSubmit={save} noValidate>
      {/* For the password manager: whose new password this is. */}
      <input type="text" name="username" autoComplete="username" value={who} readOnly hidden />
      <input ref={first} className="input" type="password" name="new-password" autoComplete="new-password" placeholder={t('New password')} aria-label={t('New password')}
        value={next} onChange={e => { setErr(null); setNext(e.target.value) }} />
      <div style={{ height: 10 }} />
      <input className="input" type="password" name="new-password-again" autoComplete="new-password" placeholder={t('Repeat the password')} aria-label={t('Repeat the password')}
        value={again} onChange={e => { setErr(null); setAgain(e.target.value) }} />
      <ul className="fp-checks">
        {[[long, t('Use at least {0} characters.', MIN_PASSWORD).replace(/[.。।]$/, '')], [same, t('Both passwords are the same')]].map(([on, text]) =>
          <li key={text} className={on ? 'on' : ''}><Icon name="check" />{text}</li>)}
      </ul>
      {err && alert}
      <Button type="submit" variant="primary" disabled={busy || !long || !same}>{t('Save and sign in')}</Button>
    </form>
  </>
  return <>
    <h3>{t('Forgotten password')}</h3>
    <div className="muted small fp-lead">{t('We send you a code by e-mail to choose a new one.')}</div>
    <form onSubmit={ask} noValidate>
      <input ref={first} className="input" name="username" autoComplete="username" placeholder={t('Username or e-mail')} aria-label={t('Username or e-mail')} maxLength={254}
        value={name} onChange={e => { setErr(null); setName(e.target.value) }} {...field} />
      {alert}
      <Button type="submit" variant="primary" disabled={busy}>{t('Send me the code')}</Button>
    </form>
    <Button type="button" variant="ghost" className="dim fp-link" onClick={onBack}>{t('Back to sign-in')}</Button>
    <Button type="button" variant="ghost" className="dim fp-link" onClick={onAdmin}>{t('Have a reset code from your admin?')}</Button>
  </>
}
