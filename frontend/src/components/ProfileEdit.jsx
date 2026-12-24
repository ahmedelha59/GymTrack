// GymTrack: making or changing my social profile. A username of its own (never the sign-in name),
// a line about me, the three lifts on top, and private or public, which has no default: it decides
// who sees the workouts, so it is asked.
import { useMemo, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, TextField, TextArea, Section, Row } from './ui.jsx'
import Icon from './Icon.jsx'
import { confirmSheet, menuSheet } from '../sheets.jsx'
import { useSocial, saveMe, dropMe, loadBlocked, unblock, socialError } from '../lib/social.js'
import { bestLifts, myFeatured, handleFrom, HANDLE_RE, FEATURED } from '../lib/social-stats.ts'
import { fail, liftLine, liftName, PersonRow } from './Social.jsx'
import { t } from '../lib/i18n.js'

/** `then` runs once the profile is saved (publishing a workout with no profile yet). */
export const profileEditSheet = then => useUI.getState().openSheet(close => <ProfileEdit close={close} then={then} />)

function ProfileEdit({ close, then }) {
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const me = useSocial(s => s.me)
  const [handle, setHandle] = useState(me?.handle ?? handleFrom(user?.name || ''))
  const [bio, setBio] = useState(me?.bio || '')
  const [vis, setVis] = useState(me?.visibility || '')
  const best = useMemo(() => bestLifts(S), [S.workouts])   // eslint-disable-line react-hooks/exhaustive-deps
  const [picks, setPicks] = useState(() => myFeatured(S, best, me?.lifts || []).map(l => l.id))
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const good = HANDLE_RE.test(handle)
  const toggle = id => setPicks(p => (p.includes(id) ? p.filter(x => x !== id) : p.length >= FEATURED ? [...p.slice(1), id] : [...p, id]))
  const save = async ev => {
    ev.preventDefault()
    if (!good) { setErr(t('3 to 20 characters: letters, numbers, dots and underscores.')); return }
    if (!vis) { setErr(t('Who can see your workouts')); return }
    setBusy(true); setErr('')
    try { await saveMe(user.id, { handle, bio, visibility: vis, lifts: picks }, S); close(); then?.() } catch (e) { setErr(socialError(e)) } finally { setBusy(false) }
  }
  const shown = all ? best : best.filter((l, i) => i < 6 || picks.includes(l.id))
  const option = (id, icon, title, text) => <button type="button" role="radio" aria-checked={vis === id} className={'item pf-vis' + (vis === id ? ' on' : '')} onClick={() => setVis(id)}>
    <Icon name={icon} /><span className="grow"><b className="tt">{title}</b><span className="muted small">{text}</span></span>{vis === id && <Icon name="check" className="chev" />}
  </button>
  return <form onSubmit={save} noValidate>
    <h3>{me ? t('Edit profile') : t('Create your profile')}</h3>
    <label className="pf-lab" htmlFor="pf-handle">{t('Username')}</label>
    <TextField id="pf-handle" value={handle} maxLength={20} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off"
      onChange={e => { setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '')); setErr('') }} />
    <label className="pf-lab" htmlFor="pf-bio">{t('About you')}</label>
    <TextArea id="pf-bio" rows={2} value={bio} maxLength={150} placeholder={t('Your split, your goal…')} onChange={e => setBio(e.target.value)} style={{ width: '100%' }} />
    <div className="pf-lab">{t('Who can see your workouts')}</div>
    <div className="list" role="radiogroup" aria-label={t('Who can see your workouts')}>
      {option('private', 'lock', t('Private'), t('Only your gymbros and the followers you accept.'))}
      {option('public', 'globe', t('Public'), t('Everyone on GymTrack, past posts included. Anyone can follow you.'))}
    </div>
    <p className="muted small">{t('Everyone on GymTrack can see your username, picture, bio and counts. Your body weight and measurements are never shown.')}</p>
    {best.length > 0 && <>
      <div className="pf-lab">{t('Your 3 best lifts')}</div>
      <div className="list">{shown.map(l => <button key={l.id} type="button" aria-pressed={picks.includes(l.id)} className="item" onClick={() => toggle(l.id)}>
        <span className="grow"><b className="tt">{liftName(l)}</b><span className="muted small" style={{ display: 'block' }}>{liftLine(l)}</span></span>
        {picks.includes(l.id) && <Icon name="check" className="chev" />}
      </button>)}</div>
      {!all && best.length > shown.length && <Button variant="ghost" type="button" onClick={() => setAll(true)}>{t('Show all')}</Button>}
    </>}
    {err && <div className="small" role="alert" style={{ color: 'var(--red)', marginTop: 10 }}>{err}</div>}
    <div style={{ height: 14 }} />
    <Button type="submit" variant="primary" disabled={busy}>{me ? t('Save') : t('Create my profile')}</Button>
    {me && <Section className="pf-danger">
      <Row icon="xmark" iconTint="var(--grey)" title={t('Blocked people')} accessory="chevron" onClick={blockedSheet} />
      <Row icon="trash" iconTint="var(--red)" danger title={t('Remove my profile')} subtitle={t('Your posts and followers go. Your workouts stay.')} onClick={() => confirmSheet({
        title: t('Remove my profile'), message: t('Your posts and followers go. Your workouts stay.'), confirmText: t('Remove'), danger: true,
        onConfirm: () => dropMe(user.id).then(close).catch(fail) })} />
    </Section>}
  </form>
}

const blockedSheet = () => useUI.getState().openSheet(() => <Blocked />)
function Blocked() {
  const [list, setList] = useState(null)
  if (list == null) { loadBlocked().then(setList).catch(e => { setList([]); fail(e) }) }
  return <>
    <h3>{t('Blocked people')}</h3>
    {!list ? <div className="empty">{t('Loading…')}</div> : !list.length ? <div className="empty">{t('Nobody yet.')}</div>
      : <div className="list">{list.map(p => <PersonRow key={p.id} p={p} onOpen={() => menuSheet({ title: p.handle, items: [{ icon: 'check', label: t('Unblock'), onClick: () => unblock(p.id).then(() => setList(l => l.filter(x => x.id !== p.id))).catch(fail) }] })} />)}</div>}
  </>
}
