import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Section, Row, Switch, Button, TextField } from './ui.jsx'
import { confirmSheet, menuSheet } from '../sheets.jsx'
import { duoStartSheet, duoToday } from './DuoStart.jsx'
import { useGymbros, loadGymbros, addGymbro, acceptGymbro, removeGymbro, makeInvite, cancelInvite, loadInvites, gymbroError } from '../lib/gymbros-api.js'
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
  const [invites, setInvites] = useState(null)
  const [friend, setFriend] = useState('')
  const reloadInvites = () => loadInvites().then(setInvites).catch(() => setInvites(v => v || []))
  useEffect(() => { loadGymbros().catch(e => toast(gymbroError(e))); reloadInvites() }, [toast])   // eslint-disable-line react-hooks/exhaustive-deps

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
  // The message sent with an invite: by name when it has one ("Salut Mehdi !").
  const messageOf = inv => {
    const link = inviteLink(location.origin, inv.code)
    return inv.name ? t('Hi {0}! Join me on GymTrack to train together and track your lifts: {1} (invite code {2})', inv.name, link, inv.code)
      : t('Train with me on GymTrack: {0} (invite code {1})', link, inv.code)
  }
  // Share sheet, else the clipboard. After a wait for the server the phone may refuse both (no tap
  // just before): the invite is in the list then, one tap away.
  const send = async inv => {
    const text = messageOf(inv)
    try {
      if (navigator.share) { await navigator.share({ title: 'GymTrack', text }); return }
      await navigator.clipboard.writeText(text); toast(t('Copied'))
    } catch (e) {
      if (e?.name === 'AbortError') return
      try { await navigator.clipboard.writeText(text); toast(t('Copied')) } catch { toast(t('Invite ready. Tap it in the list to send it.')) }
    }
  }
  const invite = e => {
    e.preventDefault()
    const name = friend.trim()
    run(async () => {
      const code = await makeInvite(name)
      setFriend('')
      await reloadInvites()
      if (code) send({ code, name })
    })
  }
  const inviteMenu = inv => menuSheet({
    title: inv.name || inv.code,
    subtitle: t('Invite code {0}', inv.code),
    items: [
      { icon: 'share', accent: true, label: t('Send it again'), onClick: () => send(inv) },
      { icon: 'trash', danger: true, label: t('Cancel the invite'), onClick: () => run(async () => { await cancelInvite(inv.code); await reloadInvites() }) },
    ],
  })
  const sent = (invites || []).length
  const accepted = (invites || []).filter(x => x.used).length
  const remove = f => confirmSheet({
    title: t('Remove {0}?', f.name),
    message: t('You will no longer see each other’s sessions. You can add them again later.'),
    confirmText: t('Remove'),
    danger: true,
    onConfirm: () => run(() => removeGymbro(f.id)),
  })

  // A gymbro's row: train together now (the running session or today's plan), or remove them.
  const nav = useNavigate()
  const open = f => menuSheet({
    title: f.name,
    items: [
      f.status === 'ok' && { icon: 'play', accent: true, label: t('Train together'), sub: t('Sends them your workout of today'), onClick: () => {
        const d = duoToday()
        if (!d) { toast(t('No workout planned today. Start one, then invite {0} from its ⋯ menu.', f.name)); return }
        duoStartSheet({ ...d, to: f.id })
      } },
      f.status === 'ok' && { icon: 'chartLine', label: t('Our history together'), sub: t('Sessions, battles and records'), onClick: () => nav('/duo/' + f.id) },
      { icon: 'trash', danger: true, label: t('Remove {0}', f.name), onClick: () => remove(f) },
    ],
  })

  const incoming = (list || []).filter(f => f.status === 'incoming')
  const friends = (list || []).filter(f => f.status !== 'incoming')

  return <>
    <Section title={t('Train together')}>
      <ol className="guide-steps">
        <li>{t('Become gymbros: invite a friend below, or add them by name.')}</li>
        <li>{t('Start: on Home tap Invite a gymbro to the session, or during a workout ⋯ → Invite a gymbro, or tap their name below.')}</li>
        <li>{t('They get a notification and tap Join. Under each exercise you see what the other just did.')}</li>
      </ol>
    </Section>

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
        subtitle={f.status === 'outgoing' ? t('Waiting for them to accept') : null} accessory="chevron" onClick={() => open(f)} />)}
    </Section>

    <Section title={t('Add a gymbro')} footer={t('Their GymTrack name, or the e-mail they signed up with. They accept from this page.')}>
      <form onSubmit={add} className="gymbro-add">
        <TextField aria-label={t('Name or e-mail')} placeholder={t('Name or e-mail')} maxLength={120} autoCapitalize="none"
          autoCorrect="off" spellCheck={false} value={who} onChange={e => setWho(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" disabled={busy}>{t('Add')}</Button>
      </form>
    </Section>

    <Section title={t('Invite a friend')} footer={t('For a friend with no account. Each invite works once: signing up with it makes you gymbros.')}>
      <form onSubmit={invite} className="gymbro-add">
        <TextField aria-label={t('Their first name')} placeholder={t('Their first name')} maxLength={40}
          value={friend} onChange={e => setFriend(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" disabled={busy}>{t('Invite')}</Button>
      </form>
    </Section>

    {sent > 0 && <Section title={t('My invites')} footer={t('{0} sent · {1} accepted · {2} waiting', sent, accepted, sent - accepted)}>
      {invites.map(inv => inv.used
        ? <Row key={inv.code} icon="checkCircle" iconTint="var(--green)" title={inv.name || inv.by}
            subtitle={inv.name && inv.by && inv.by !== inv.name ? t('Joined as {0}', inv.by) : t('Joined')} />
        : <Row key={inv.code} icon="share" iconTint="var(--orange)" title={inv.name || t('Invite code {0}', inv.code)}
            subtitle={inv.name ? t('Waiting · code {0}', inv.code) : t('Waiting for a sign-up')} accessory="chevron" onClick={() => inviteMenu(inv)} />)}
    </Section>}
  </>
}
