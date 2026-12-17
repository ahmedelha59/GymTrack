import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Section, Row, Switch, Button, TextField } from './ui.jsx'
import { confirmSheet } from '../sheets.jsx'
import { useGymbros, loadGymbros, addGymbro, acceptGymbro, removeGymbro, makeInvite, gymbroError } from '../lib/gymbros-api.js'
import { inviteLink } from '../lib/gymbros.ts'
import { t } from '../lib/i18n.js'

// Settings → Gymbros (GymTrack, netlify/duo-core.mjs): add a friend by name or e-mail, or invite
// one who has no account yet; accept a request; choose whether a session in progress is shared.
export default function GymbrosPage() {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const list = useGymbros(s => s.list)
  const toast = useUI(s => s.toast)
  const [who, setWho] = useState('')
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  useEffect(() => { loadGymbros().catch(e => toast(gymbroError(e))) }, [toast])

  const run = async fn => {
    setBusy(true)
    try { await fn(); await loadGymbros() } catch (e) { toast(gymbroError(e)) } finally { setBusy(false) }
  }
  const add = e => {
    e.preventDefault()
    const v = who.trim()
    if (!v) { toast(t('Enter a name or an e-mail.')); return }
    run(async () => {
      const r = await addGymbro(v)
      setWho('')
      toast(r?.gymbro?.status === 'ok' ? t('{0} is your gymbro now.', r.gymbro.name) : t('Request sent to {0}.', r?.gymbro?.name || v))
    })
  }
  const invite = () => run(async () => { setCode(await makeInvite()) })
  const link = code ? inviteLink(location.origin, code) : ''
  const shareText = code ? t('Train with me on GymTrack: {0} (invite code {1})', link, code) : ''
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'GymTrack', text: shareText })
      else { await navigator.clipboard.writeText(shareText); toast(t('Copied')) }
    } catch { /* closed */ }
  }
  const remove = f => confirmSheet({
    title: t('Remove {0}?', f.name),
    message: t('You will no longer see each other’s sessions. You can add them again later.'),
    confirmText: t('Remove'),
    danger: true,
    onConfirm: () => run(() => removeGymbro(f.id)),
  })

  const incoming = (list || []).filter(f => f.status === 'incoming')
  const friends = (list || []).filter(f => f.status !== 'incoming')

  return <>
    <Section footer={t('While you both train, each exercise shows what your gymbro just did on it.')}>
      <Row icon="person" iconTint="var(--acc)" title={t('Share my sessions live')}>
        <Switch checked={S.gymbroLive !== false} onChange={v => update(s => { if (v) delete s.gymbroLive; else s.gymbroLive = false })} />
      </Row>
    </Section>

    {incoming.length > 0 && <Section title={t('Requests')}>
      {incoming.map(f => <Row key={f.id} icon="person" iconTint="var(--orange)" title={f.name} subtitle={t('Wants to be your gymbro')}>
        <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => acceptGymbro(f.id))}>{t('Accept')}</Button>
        <Button size="sm" disabled={busy} onClick={() => run(() => removeGymbro(f.id))}>{t('Decline')}</Button>
      </Row>)}
    </Section>}

    <Section title={t('My gymbros')} footer={list && !friends.length ? t('Nobody yet. Add a friend below, or invite one.') : null}>
      {list == null && <Row title={t('Loading…')} />}
      {friends.map(f => <Row key={f.id} icon="person" iconTint="var(--acc)" title={f.name}
        subtitle={f.status === 'outgoing' ? t('Waiting for them to accept') : null} accessory="chevron" onClick={() => remove(f)} />)}
    </Section>

    <Section title={t('Add a gymbro')} footer={t('Their GymTrack name, or the e-mail they signed up with. They accept from this page.')}>
      <form onSubmit={add} className="gymbro-add">
        <TextField aria-label={t('Name or e-mail')} placeholder={t('Name or e-mail')} maxLength={120} autoCapitalize="none"
          autoCorrect="off" spellCheck={false} value={who} onChange={e => setWho(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" disabled={busy}>{t('Add')}</Button>
      </form>
    </Section>

    <Section title={t('Invite a friend')} footer={t('For a friend with no account. The code works once: signing up with it makes you gymbros.')}>
      {!code && <Row icon="share" iconTint="var(--acc)" title={t('Make an invite')} accessory="chevron" onClick={invite} />}
      {code && <>
        <div className="gymbro-code" aria-label={t('Invite code')}>{code}</div>
        <Row icon="share" iconTint="var(--acc)" title={t('Send the invite')} subtitle={link} accessory="chevron" onClick={share} />
      </>}
    </Section>
  </>
}
