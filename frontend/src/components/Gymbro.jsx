// GymTrack: gymbros are two people who follow each other (docs/dev/SOCIAL_PROFILES.md). What says so
// on screen, and what following someone or stopping brings, wherever a person is listed.
import { useState } from 'react'
import { useUI } from '../store/useUI.js'
import { useStore } from '../store/useStore.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import PersonFace from './PersonFace.jsx'
import { AvatarFace } from './Avatar.jsx'
import { trainWith } from './DuoStart.jsx'
import { profileEditSheet } from './ProfileEdit.jsx'
import { confirmSheet } from '../sheets.jsx'
import { useSocial, isGymbro, follow, unfollow, accept, socialError } from '../lib/social.js'
import { loadGymbros } from '../lib/gymbros-api.js'
import { openDm } from '../lib/chat.js'
import { t } from '../lib/i18n.js'

const fail = e => useUI.getState().toast(socialError(e))

export const GymbroTag = () => <span className="gb-tag"><Icon name="people" />{t('Gymbro')}</span>

/** Opens the private chat with a gymbro. */
export const writeTo = async (id, nav) => { try { nav('/chat/' + await openDm(id)) } catch (e) { fail(e) } }

/** Shown the moment two people follow each other. p: { id, handle, av }. */
export function gymbrosSheet(p, nav) {
  useUI.getState().openSheet(close => <YouAreGymbros p={p} nav={nav} close={close} />)
}
function YouAreGymbros({ p, nav, close }) {
  const name = useStore(s => s.user?.name)
  return <div className="gb-join">
    <div className="gb-duo"><AvatarFace name={useSocial.getState().me?.handle || name} className="chat-face" /><PersonFace id={p.id} name={p.handle} av={p.av} /></div>
    <h3>{t('You are gymbros')}</h3>
    <p className="muted">{t('You and {0} follow each other.', p.handle)}</p>
    <Button variant="primary" icon="chat" onClick={() => { close(); writeTo(p.id, nav) }}>{t('Message')}</Button>
    <Button variant="tinted" icon="play" onClick={() => { close(); trainWith(p) }}>{t('Train together')}</Button>
    <Button variant="ghost" onClick={close}>{t('Later')}</Button>
  </div>
}
// The gymbro list the chat and the sessions read is asked again, and the news shown.
const became = (r, p, nav) => { if (r?.gymbro) { loadGymbros().catch(() => {}); gymbrosSheet(p, nav) } return r }

/** Follows someone (making my own profile first when I have none). Answers { rel, gymbro }, or null. */
export async function followPerson(p, nav, done) {
  if (!p.bare && useSocial.getState().me === null) { profileEditSheet(() => followPerson(p, nav, done)); return }
  try { const r = became(await follow(p.id), p, nav); await done?.(r) } catch (e) { fail(e) }
}
export async function acceptPerson(p, nav) { return became(await accept(p.id), p, nav) }

/** Asks before stopping: with a gymbro it ends more than the posts in the feed. */
export function stopAsk(p, done) {
  confirmSheet({
    title: t('Stop following {0}?', p.handle),
    message: isGymbro(p) ? t('You will not be gymbros any more. Your messages stay readable, but you can no longer write to each other or train together live.') : t('Their workouts leave your feed.'),
    confirmText: t('Unfollow'),
    onConfirm: async () => { try { await unfollow(p.id); loadGymbros().catch(() => {}); await done?.() } catch (e) { fail(e) } },
  })
}

/** Follow, follow back, ask, or stop; a message once we are gymbros. p carries `rel` and `back`. */
export function FollowButton({ p, nav, onDone, className = '' }) {
  const [rel, setRel] = useState(p.rel || '')
  const [busy, setBusy] = useState(false)
  const now = { ...p, rel }
  const go = async () => {
    setBusy(true)
    if (isGymbro(now)) await writeTo(p.id, nav)
    else if (rel === 'pending') { try { await unfollow(p.id); setRel(''); onDone?.('') } catch (e) { fail(e) } }
    else if (rel) stopAsk(now, () => { setRel(''); onDone?.('') })
    else await followPerson(p, nav, r => { setRel(r.rel); onDone?.(r.rel) })
    setBusy(false)
  }
  return <button type="button" className={'pf-follow ' + className + (rel ? ' on' : '')} disabled={busy} onClick={go}>
    {isGymbro(now) ? t('Message') : rel === 'ok' ? t('You follow them') : rel ? t('Requested') : p.back ? t('Follow back') : p.priv ? t('Ask') : t('Follow')}</button>
}
