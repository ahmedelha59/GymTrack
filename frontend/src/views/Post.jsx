// GymTrack: one post on its own (/p/:id): what a notification, the activity list or a shared link
// opens, with who reacted and the comments.
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import Icon from '../components/Icon.jsx'
import PersonFace from '../components/PersonFace.jsx'
import { PostCard, Comments, PersonRow } from '../components/Social.jsx'
import { useSocial, loadMe, loadPost, patchPost, socialError } from '../lib/social.js'
import { t, tn } from '../lib/i18n.js'

export default function Post() {
  const { id } = useParams()
  const nav = useNavigate()
  const uid = useStore(s => s.user?.id)
  const known = useSocial(s => (s.uid === uid ? s.me : undefined))
  const [x, setX] = useState(null)
  const [err, setErr] = useState('')
  const load = async () => { const r = await loadPost(id); setX(r); setErr(''); patchPost(id, { com: r.post.com, re: r.post.re, my: r.post.my }) }
  useEffect(() => { setX(null); load().catch(e => setErr(socialError(e))); if (known === undefined) loadMe(uid).catch(() => {}) }, [id, uid])   // eslint-disable-line react-hooks/exhaustive-deps
  const back = () => (window.history.state?.idx > 0 ? nav(-1) : nav('/home'))
  const who = (x?.who || []).filter(w => w.id !== uid)
  const people = () => useUI.getState().openSheet(close => <>
    <h3>{t('Reactions')}</h3>
    <div className="list">{x.who.map(w => <PersonRow key={w.id} p={w} onOpen={() => { close(); nav(w.id === uid ? '/profile?part=show' : '/u/' + w.id) }}><span className="pf-em">{w.emoji.join(' ')}</span></PersonRow>)}</div>
  </>)
  return <div className="narrow pf fd-post">
    <div className="hdr"><button className="iconbtn" data-back="/home" onClick={back} aria-label={t('Back')}><Icon name="chevronLeft" /></button><div className="grow"><h1 className="pf-h1">{t('Post')}</h1></div></div>
    {!x ? <div className="empty">{err || t('Loading…')}</div> : <>
      <PostCard post={x.post} by={x.by} mine={x.post.uid === uid} page onGone={back} onComment={() => document.getElementById('pf-com-t')?.focus()} />
      {who.length > 0 && <button type="button" className="fd-who" onClick={people}>
        <span className="fd-stack">{who.slice(0, 3).map(w => <PersonFace key={w.id} id={w.id} name={w.handle} av={w.av} className="chat-face sm" />)}</span>
        <span className="grow"><span className="muted">{t('Reactions')} · </span>{who.length > 1 ? tn('{1} and {0} other', '{1} and {0} others', who.length - 1, who[0].handle) : who[0].handle}</span>
        <Icon name="chevronRight" className="chev" />
      </button>}
      <Comments post={x.post} list={x.comments} reload={load} />
    </>}
  </div>
}
