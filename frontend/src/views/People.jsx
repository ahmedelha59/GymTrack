// GymTrack: finding people (/people): who asks to follow me, a search by username, and people I may
// know. Only someone who made a profile can be found.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { Button, SearchField } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { useSocial, find, follow, unfollow, accept, refuse, loadMe } from '../lib/social.js'
import { PersonRow, fail } from '../components/Social.jsx'
import { profileEditSheet } from '../components/ProfileEdit.jsx'
import { t } from '../lib/i18n.js'

export default function People() {
  const nav = useNavigate()
  const uid = useStore(s => s.user?.id)
  const me = useSocial(s => (s.uid === uid ? s.me : undefined))
  const [q, setQ] = useState('')
  const [home, setHome] = useState(null)
  const [hits, setHits] = useState(null)
  const asked = useRef('')
  const load = () => find('').then(setHome).catch(e => { setHome({ requests: [], people: [] }); fail(e) })
  useEffect(() => { load(); loadMe(uid).catch(() => {}) }, [uid])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = q.trim()
    asked.current = v
    if (v.length < 2) { setHits(null); return }
    const id = setTimeout(() => find(v).then(r => { if (asked.current === v) setHits(r.people || []) }).catch(fail), 250)
    return () => clearTimeout(id)
  }, [q])
  const patch = (id, rel) => { const f = l => l.map(p => (p.id === id ? { ...p, rel } : p)); setHits(l => l && f(l)); setHome(h => ({ ...h, people: f(h.people) })) }
  const toggle = async p => {
    if (!p.rel && me === null) { profileEditSheet(() => toggle(p)); return }
    try { patch(p.id, p.rel ? await unfollow(p.id) : await follow(p.id)) } catch (e) { fail(e) }
  }
  const reply = async (p, fn) => {
    try { await fn(p.id); setHome(h => ({ ...h, requests: h.requests.filter(x => x.id !== p.id) })); useSocial.setState(s => ({ requests: Math.max(0, s.requests - 1) })) } catch (e) { fail(e) }
  }
  const row = p => <PersonRow key={p.id} p={p} onOpen={() => nav('/u/' + p.id)}>
    <Button size="sm" variant={p.rel ? 'plain' : 'primary'} className={p.rel ? 'grey' : ''} onClick={() => toggle(p)}>{p.rel === 'ok' ? t('Followed') : p.rel ? t('Requested') : t('Follow')}</Button>
  </PersonRow>
  return <div className="narrow pf">
    <div className="hdr"><button className="iconbtn" data-back="/profile" onClick={() => nav('/profile')} aria-label={t('Back')}><Icon name="chevronLeft" /></button><div className="grow"><h1>{t('Find people')}</h1></div></div>
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder={t('Search a username')} aria-label={t('Search a username')} autoCapitalize="none" autoCorrect="off" />
    {hits ? (hits.length ? <div className="list pf-gap">{hits.map(row)}</div> : <div className="empty">{t('No username matches.')}</div>)
      : !home ? <div className="empty">{t('Loading…')}</div> : <>
        {home.requests.length > 0 && <><h2 className="sect-t">{t('Want to follow you')}</h2><div className="list">{home.requests.map(p => <PersonRow key={p.id} p={p} onOpen={() => nav('/u/' + p.id)}>
          <Button size="sm" className="grey" onClick={() => reply(p, refuse)}>{t('Decline')}</Button>
          <Button size="sm" variant="primary" onClick={() => reply(p, accept)}>{t('Accept')}</Button>
        </PersonRow>)}</div></>}
        {home.people.length > 0 && <><h2 className="sect-t">{t('People you may know')}</h2><div className="list">{home.people.map(row)}</div></>}
        {!home.requests.length && !home.people.length && <div className="empty">{t('Nobody yet.')}</div>}
        <Button className="grey pf-gap" icon="share" onClick={() => nav('/settings/gymbros')}>{t('Invite a friend')}</Button>
      </>}
  </div>
}
