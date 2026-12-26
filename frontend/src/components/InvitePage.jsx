import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, Row, Switch, TextField } from './ui.jsx'
import Icon from './Icon.jsx'
import PersonFace from './PersonFace.jsx'
import { GymbroTag } from './Gymbro.jsx'
import { confirmSheet } from '../sheets.jsx'
import { useGymbros, loadGymbros, makeInvite, cancelInvite, loadInvites, gymbroError } from '../lib/gymbros-api.js'
import { inviteLink } from '../lib/gymbros.ts'
import { fmtAgo } from '../lib/format.ts'
import { t, tn } from '../lib/i18n.js'

const toast = m => useUI.getState().toast(m)

// The message that goes with an invite: by name when it has one ("Salut Mehdi !").
export const inviteMessage = ({ code, name }) => {
  const link = inviteLink(location.origin, code)
  return name ? t('Hi {0}! Join me on GymTrack to train together and track your lifts: {1} (invite code {2})', name, link, code)
    : t('Train with me on GymTrack: {0} (invite code {1})', link, code)
}

/** The invite, ready to send. Its own buttons: a phone only shares right after a tap. */
function inviteSheet(inv) {
  useUI.getState().openSheet(close => {
    const text = inviteMessage(inv)
    const copy = async v => { try { await navigator.clipboard.writeText(v); toast(t('Copied')); close() } catch { /* left on screen to copy by hand */ } }
    const share = async () => {
      if (!navigator.share) return copy(text)
      try { await navigator.share({ title: 'GymTrack', text }); close() } catch { /* closed without sending */ }
    }
    return <div className="gb-inv">
      <h3>{inv.name ? t('Invitation for {0}', inv.name) : t('Invite a friend')}</h3>
      <p className="gb-msg" dir="auto">{text}</p>
      <p className="muted small">{t('The link works once.')}</p>
      <Button variant="primary" icon="share" onClick={share}>{t('Share')}</Button>
      <Button variant="tinted" onClick={() => copy(inviteLink(location.origin, inv.code))}>{t('Copy link')}</Button>
    </div>
  })
}

// Settings → Refer a friend (GymTrack, netlify/duo-core.mjs): a link per friend, named after them,
// and who signed up with one. Whoever does follows me and I follow them: gymbros from the start.
export default function InvitePage() {
  const nav = useNavigate()
  const invites = useGymbros(s => s.invites)
  const friends = useGymbros(s => s.list)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { loadInvites().catch(e => toast(gymbroError(e))); loadGymbros().catch(() => {}) }, [])
  const invite = async e => {
    e.preventDefault()
    setBusy(true)
    try {
      const inv = { name: name.trim(), code: await makeInvite(name.trim()) }
      setName('')
      if (inv.code) inviteSheet(inv)
      await loadInvites()
    } catch (x) { toast(gymbroError(x)) } finally { setBusy(false) }
  }
  const cancel = inv => confirmSheet({
    title: t('Cancel the invite'), message: inviteMessage(inv), confirmText: t('Cancel the invite'), cancelText: t('Back'), danger: true,
    onConfirm: () => cancelInvite(inv.code).then(loadInvites).catch(x => toast(gymbroError(x))),
  })
  const waiting = (invites || []).filter(x => !x.used), joined = (invites || []).filter(x => x.used)
  return <div className="gb-page">
    <div className="gb-hero">
      <b>{invites ? joined.length : '…'}</b>
      <span>{tn('friend signed up thanks to you', 'friends signed up thanks to you', joined.length)}</span>
      <p>{t('With your link, your friend makes an account and you are gymbros right away.')}</p>
    </div>
    <form onSubmit={invite} className="gb-form">
      <TextField aria-label={t('Their first name')} placeholder={t('Their first name')} maxLength={40} autoComplete="off"
        value={name} onChange={e => setName(e.target.value)} />
      <Button type="submit" variant="primary" disabled={busy}>{t('Invite')}</Button>
    </form>
    {waiting.length > 0 && <><h2 className="sect-t">{t('Waiting')}</h2><div className="list">{waiting.map(inv => <div key={inv.code} className="item gb-row">
      <span className="lrow-i"><Icon name="share" /></span>
      <span className="grow"><b>{inv.name || inv.code}</b><span className="muted small">{t('Sent {0}', fmtAgo(inv.at))}</span></span>
      <button type="button" className="pf-follow on" onClick={() => inviteSheet(inv)}>{t('Send it again')}</button>
      <button type="button" className="iconbtn plain" aria-label={t('Cancel the invite') + ' ' + (inv.name || inv.code)} onClick={() => cancel(inv)}><Icon name="xmark" /></button>
    </div>)}</div></>}
    {joined.length > 0 && <><h2 className="sect-t">{t('Signed up')}</h2><div className="list">{joined.map(inv => {
      const f = inv.uid && (friends || []).find(x => x.id === inv.uid)
      const body = <><PersonFace id={inv.uid} name={inv.by || inv.name} av={f?.av} className="chat-face lg" />
        <span className="grow"><span className="pf-nm"><b>{inv.name || inv.by || inv.code}</b>{inv.uid && <GymbroTag />}</span>{inv.by && inv.by !== inv.name && <span className="muted small">{inv.by}</span>}</span></>
      return f?.handle ? <button key={inv.code} type="button" className="item gb-row" onClick={() => nav('/u/' + inv.uid)}>{body}</button> : <div key={inv.code} className="item gb-row">{body}</div>
    })}</div></>}
  </div>
}

/** On the root of Settings: whether my gymbros see my sets while I train (S.gymbroLive). */
export function LiveSessionsRow() {
  const on = useStore(s => s.S.gymbroLive !== false)
  const update = useStore(s => s.update)
  return <Row icon="people" iconTint="var(--acc)" title={t('Live sessions')} subtitle={t('Your gymbros see your sets while you train')} className="sp-root-row">
    <Switch checked={on} onChange={v => update(s => { if (v) delete s.gymbroLive; else s.gymbroLive = false })} />
  </Row>
}
