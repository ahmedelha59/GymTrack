// GymTrack: a finished workout onto my profile. Nothing is published without the tap here. One
// done with a gymbro offers their name and the battle (docs/dev/BATTLES.md): they are asked first. The
// records of the day are ticked; every exercise only when asked.
import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, TextArea, Segmented, Switch } from './ui.jsx'
import Icon from './Icon.jsx'
import { useSocial, useTogether, loadTogether, loadMe, publish, syncStats } from '../lib/social.js'
import { postOf, publishable } from '../lib/social-stats.ts'
import { liftLine, liftName, fail } from './Social.jsx'
import { profileEditSheet } from './ProfileEdit.jsx'
import { Face, ScoreCard, useMine } from './Battle.jsx'
import { battlesOf, standing } from '../lib/battles.ts'
import { EXIDX, isCustomEx } from '../lib/exercises.ts'
import { fmtDate, fmtVol, fmtDur } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

const sheet = body => useUI.getState().openSheet(body)

/** Publish workout `id`, making the profile first when there is none; without `id`, pick one. */
export async function publishSheet(id) {
  const uid = useStore.getState().user?.id
  if (!uid) return
  const open = () => sheet(close => (id ? <Publish id={id} close={close} /> : <Pick close={close} />))
  try {
    const me = useSocial.getState().uid === uid ? useSocial.getState().me : undefined
    if (me === undefined ? !(await loadMe(uid)) : !me) profileEditSheet(open)
    else open()
  } catch (e) { fail(e) }
}

function Pick({ close }) {
  const workouts = useStore(s => s.S.workouts || [])
  const recent = [...workouts].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : (b.end || 0) - (a.end || 0))).slice(0, 15)
  return <>
    <h3>{t('Which workout')}</h3>
    {!recent.length ? <div className="empty">{t('No finished workout yet.')}</div>
      : <div className="list">{recent.map(w => <button key={w.id} type="button" className="item" onClick={() => { close(); publishSheet(w.id) }}>
        <span className="grow"><b className="tt">{w.name || t('Workout')}</b><span className="muted small" style={{ display: 'block' }}>{fmtDate(w.d, true)}</span></span>
        {publishable(w).length > 0 && <Icon name="trophy" className="gold" />}<Icon name="chevronRight" className="chev" />
      </button>)}</div>}
  </>
}

function Publish({ id, close }) {
  const S = useStore(s => s.S)
  const me = useSocial(s => s.me)
  const w = (S.workouts || []).find(x => x.id === id)
  const recs = useMemo(() => (w ? postOf(S, w, { prs: publishable(w) }).prs : []), [w])   // eslint-disable-line react-hooks/exhaustive-deps
  const [off, setOff] = useState([])
  const [full, setFull] = useState(false)
  const [body, setBody] = useState('')
  const [to, setTo] = useState('all')
  const [busy, setBusy] = useState(false)
  // Who did this session with me, from the suggestion it was planned in. One of them is named.
  const uid = useStore(s => s.user?.id), pid = w?.duo?.pid
  const together = useTogether(s => (s.uid === uid ? s.list : null))
  const mine = useMine()
  const [mate, setMate] = useState(null)
  useEffect(() => { if (pid) loadTogether(uid).catch(() => {}) }, [pid, uid])
  const mates = (pid && together || []).filter(x => x.id === pid && !x.with.bare)
  const named = mate === '' ? null : mates.find(x => x.with.id === mate) || mates[0] || null
  if (!w) return null
  const base = postOf(S, w)
  const go = async () => {
    setBusy(true)
    try {
      const data = postOf(S, w, { prs: recs.map(l => l.id).filter(x => !off.includes(x)), full })
      const names = named ? Object.fromEntries((w.entries || []).filter(e => isCustomEx(EXIDX[e.id])).map(e => [e.id, String(EXIDX[e.id].n || '')])) : {}
      await publish({ wid: w.id, body, audience: to, data, ...(named ? { with: named.with.id, pid, names } : {}) })
      syncStats(S, useStore.getState().user?.id)
      close()
      useUI.getState().toast(named ? t('It is on your profile. {0} has been asked.', named.with.handle) : t('It is on your profile.'))
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const tick = (key, on, title, sub, onClick, icon) => <button key={key} type="button" className="item pf-tick" aria-pressed={on} onClick={onClick}>
    <span className={'pf-ck' + (on ? ' on' : '')}><Icon name="check" /></span>
    <span className="grow"><b className="tt">{title}</b><span className="muted small">{sub}</span></span>{icon && <Icon name={icon} className="gold" />}
  </button>
  return <>
    <h3>{t('Publish your workout')}</h3>
    <div className="card pf-sum">
      <div className="pf-card-h"><h2>{w.name || t('Workout')}</h2><span>{fmtDate(w.d, true)}</span></div>
      <div className="pf-nums">
        {base.dur > 0 && <span>{t('Duration')} <b>{fmtDur(base.dur * 60000)}</b></span>}
        {base.vol > 0 && <span>{t('Volume')} <b>{fmtVol(base.vol, S.unit)}</b></span>}
        <span>{t('Sets')} <b>{base.sets}</b></span>
      </div>
    </div>
    {mates.length > 0 && <div className="list">{mates.map(x => <div key={x.with.id} className="item bt-mate">
      <Face p={x.with} cls="chat-face" /><span className="grow"><b className="tt">{t('With {0}', x.with.handle)}</b><span className="muted small">{t('You did this workout together')}</span></span>
      <Switch checked={named === x} onChange={v => setMate(v ? x.with.id : '')} aria-label={t('With {0}', x.with.handle)} />
    </div>)}</div>}
    {named && (named.them ? <ScoreCard a={mine} b={named.with} ra={named.me} rb={named.them} battle={named.battle} h={named.battle && standing(battlesOf(together), named)} />
      : <p className="bt-note">{t('{0} has not finished yet: both scores show once they have.', named.with.handle)}</p>)}
    <div className="list">
      {recs.map(l => tick(l.id, !off.includes(l.id), liftName(l), liftLine(l) + (l.up ? ` · +${l.up} ${l.u}` : l.upr ? ` · +${t('{0} reps', String(l.upr))}` : ''),
        () => setOff(o => (o.includes(l.id) ? o.filter(x => x !== l.id) : [...o, l.id])), 'trophy'))}
      {tick('full', full, t('The whole workout'), t('Every exercise with its best set'), () => setFull(v => !v))}
    </div>
    <TextArea rows={3} value={body} maxLength={280} onChange={e => setBody(e.target.value)} placeholder={t('A word about it (optional)')} aria-label={t('A word about it (optional)')} style={{ width: '100%', marginTop: 12 }} />
    <div className="pf-lab">{t('Who can see it')}</div>
    <Segmented value={to} onChange={setTo} options={[{ value: 'all', label: me?.visibility === 'public' ? t('Everyone') : t('My followers') }, { value: 'gymbros', label: t('Gymbros only') }]} />
    {named && <p className="bt-note">{t('{0} is asked first. Their name and weights show once they accept.', named.with.handle)}</p>}
    <div className="pf-acts" style={{ marginTop: 18 }}>
      <Button variant="tinted" className="grey" onClick={close}>{t('Keep it to myself')}</Button>
      <Button variant="primary" disabled={busy} onClick={go}>{t('Publish')}</Button>
    </div>
  </>
}
