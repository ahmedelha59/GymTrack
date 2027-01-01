// GymTrack: a battle as it is shown everywhere (docs/dev/BATTLES.md): who won, both scores side by
// side, where the two of them stand, then each exercise. Used by the publish sheet, the posts
// (Social.jsx) and Stats, whose Battles part is here too.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import PersonFace from './PersonFace.jsx'
import { AvatarFace } from './Avatar.jsx'
import { proposeSheet } from './ChatCards.jsx'
import { ruleLabel } from './DuoDraft.jsx'
import { publishSheet } from './PublishSheet.jsx'
import { battleOf } from '../lib/battle.js'
import { battlesOf, tally, standing, rivals, byVolume } from '../lib/battles.ts'
import { shownLoad } from '../lib/duo-history.js'
import { useTogether, loadTogether, socialError, useSocial } from '../lib/social.js'
import { useGymbros, loadGymbros } from '../lib/gymbros-api.js'
import { openDm } from '../lib/chat.js'
import { EXIDX } from '../lib/exercises.ts'
import { exName } from '../lib/wrapped-cards.js'
import { fmtDate } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

const nameOfEx = (id, names) => (EXIDX[id] ? exName(id, id) : names?.[id] || t('Exercise'))
const loadText = (x, from, unit) => (!x ? '–' : x.w ? `${shownLoad(x.w, from, unit).toLocaleString()} ${unit}${x.r ? ' × ' + x.r : ''}` : x.r ? t('{0} reps', String(x.r)) : '–')
const volText = (v, unit) => `${Math.round(shownLoad(v, 'kg', unit)).toLocaleString()} ${unit}`

export const Face = ({ p, cls = 'chat-face lg' }) => (p.id === useStore.getState().user?.id ? <AvatarFace name={p.handle} className={cls + ' pf-face-s'} /> : <PersonFace id={p.id} name={p.handle} av={p.av} className={cls} />)

/** "sam leads 1 – 0 against lina", or that nobody leads. */
export function leadText(a, b, h) {
  const [x, y] = h || [0, 0]
  if (x === y) return t('{0} – {1} so far, all to play for', String(x), String(y))
  return x > y ? t('{0} leads {1} – {2} against {3}', a.handle, String(x), String(y), b.handle) : t('{0} leads {1} – {2} against {3}', b.handle, String(y), String(x), a.handle)
}

/** Both sides: `a` and `b` are people ({ id, handle, av }), `ra` and `rb` what each did. */
export function ScoreCard({ a, b, ra, rb, battle, h, onName }) {
  const unit = useStore(s => s.S.unit) || 'kg'
  const r = battleOf(ra, rb, battle?.rule || 'both'), vol = byVolume(battle?.rule)
  const side = (p, won, kg) => {
    const body = <><Face p={p} /><b className={won ? 'w' : ''}>{p.handle}</b>{!vol && <small>{volText(kg, unit)}</small>}</>
    return onName ? <button type="button" onClick={() => onName(p)}>{body}</button> : <div>{body}</div>
  }
  const win = r.winner === 'me' ? a : r.winner === 'them' ? b : null
  const big = (x, lost) => <span className={lost ? 'lo' : ''}>{vol ? volText(x, unit) : x}</span>
  const n = vol ? r.vol : r.points
  return <div className="bt-score">
    {battle && <p className="bt-win"><Icon name="trophy" />{!win ? t('A draw') : battle.rule === 'both' && r.points.me === r.points.them ? t('{0} wins on volume', win.handle) : t('{0} wins', win.handle)}</p>}
    <div className="bt-ln">
      {side(a, r.winner !== 'them', r.vol.me)}
      <div className={'bt-pt' + (vol ? ' v' : '')}><div>{big(n.me, n.me < n.them)}<i>–</i>{big(n.them, n.them < n.me)}</div><small>{vol ? t('lifted in total') : t('exercises won')}</small></div>
      {side(b, r.winner !== 'me', r.vol.them)}
    </div>
    {battle && <p className="bt-lead">{leadText(a, b, h)}</p>}
  </div>
}

/** Each exercise, both best sets, the better one in red. */
export function DuelRows({ ra, rb, names, max = 99 }) {
  const unit = useStore(s => s.S.unit) || 'kg'
  return <div className="bt-rows">{battleOf(ra, rb).rows.slice(0, max).map(r => <div key={r.id}>
    <span className="l">{nameOfEx(r.id, names)}</span>
    <span className={r.win === 'me' ? 'w' : ''}>{loadText(r.me, ra.unit, unit)}</span><span className={r.win === 'them' ? 'w' : ''}>{loadText(r.them, rb.unit, unit)}</span>
  </div>)}</div>
}
export const duelCount = (ra, rb) => battleOf(ra, rb).rows.length

/** The one signed in, as a side of a battle. */
export function useMine() {
  const user = useStore(s => s.user)
  const me = useSocial(s => (s.uid === user?.id ? s.me : null))
  return { id: user?.id || '', handle: me?.handle || user?.name || t('You') }
}

const battleDetail = (s, h, nav) => useUI.getState().openSheet(close => <Detail s={s} h={h} nav={nav} close={close} />)
function Detail({ s, h, nav, close }) {
  const mine = useMine()
  const w = useStore(st => (st.S.workouts || []).find(x => x.duo?.pid === s.id))
  const sent = useTogether(x => (x.list || []).some(y => y.id === s.id && y.sent))
  return <>
    <h3 style={{ marginBottom: 2 }}>{s.title || t('Workout together')}</h3>
    <div className="muted small">{fmtDate(s.date, true)} · {ruleLabel(s.battle.rule)}</div>
    <ScoreCard a={mine} b={s.with} ra={s.me} rb={s.them} battle={s.battle} h={h} onName={p => { close(); nav(p.id === mine.id ? '/profile?part=show' : '/u/' + p.id) }} />
    <DuelRows ra={s.me} rb={s.them} />
    {sent ? <p className="bt-sent"><Icon name="check" />{t('Already in your feed')}</p>
      : w && !s.with.bare && <Button variant="primary" style={{ marginTop: 18 }} onClick={() => { close(); publishSheet(w.id) }}>{s.won === 'me' ? t('Share my win') : t('Share the battle')}</Button>}
  </>
}

/** Who to challenge, then the workout to suggest, battle on. */
const challengeSheet = nav => useUI.getState().openSheet(close => <Challenge nav={nav} close={close} />)
function Challenge({ nav, close }) {
  const list = useGymbros(s => s.list)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!list) loadGymbros().catch(() => {}) }, [list])
  const go = async p => {
    setBusy(true)
    try { const c = await openDm(p.id); close(); nav('/chat/' + c); proposeSheet(c, { battle: true }) } catch (e) { useUI.getState().toast(socialError(e)) } finally { setBusy(false) }
  }
  return <>
    <h3>{t('Who do you challenge?')}</h3>
    {!list ? <div className="empty">{t('Loading…')}</div> : !list.length ? <>
      <div className="empty">{t('A battle takes two: follow each other with a friend first.')}</div>
      <Button variant="primary" onClick={() => { close(); nav('/people') }}>{t('Find people')}</Button>
    </> : <div className="list">{list.map(p => <button key={p.id} type="button" className="item" disabled={busy} onClick={() => go(p)}>
      <PersonFace id={p.id} name={p.handle || p.name} av={p.av} className="chat-face" /><span className="grow tt">{p.handle || p.name}</span><Icon name="chevronRight" className="chev" />
    </button>)}</div>}
  </>
}

const WORD = { me: () => t('Won'), them: () => t('Lost'), draw: () => t('A draw') }

/** Stats → Battles: how many I won, the last ones, and every one of them. */
export function BattlesStats() {
  const nav = useNavigate()
  const uid = useStore(s => s.user?.id), unit = useStore(s => s.S.unit) || 'kg'
  const { list, uid: of, off } = useTogether()
  const [who, setWho] = useState('')
  const [all, setAll] = useState(false)
  useEffect(() => { loadTogether(uid).catch(() => {}) }, [uid])
  const every = of === uid ? battlesOf(list) : []
  const shown = who ? every.filter(b => b.with.id === who) : every
  const n = tally(shown), people = rivals(every)
  const others = [n.them > 0 && t('Lost: {0}', String(n.them)), n.draw > 0 && (n.draw === 1 ? t('1 draw') : t('{0} draws', String(n.draw)))].filter(Boolean).join(' · ')
  const start = <Button variant={every.length ? 'tinted' : 'primary'} className={every.length ? 'grey' : ''} icon="bolt" onClick={() => challengeSheet(nav)}>{t('Start a battle')}</Button>
  if (of !== uid || !list) return <div className="empty">{off ? t('Something went wrong. Try again.') : t('Loading…')}</div>
  if (!every.length) return <div className="card bt-none"><div className="tt">{t('No battle yet')}</div><p className="muted small">{t('Same exercises, each their own weights: the app says who won.')}</p>{start}</div>
  return <>
    {people.length > 1 && <div className="chips bt-chips">{[{ id: '', handle: t('Everyone') }, ...people].map(p => <button key={p.id} type="button" className={'chip' + (p.id === who ? ' on' : '')} aria-pressed={p.id === who} onClick={() => setWho(p.id)}>{p.handle}</button>)}</div>}
    <div className="card">
      <div className="bt-big"><b>{n.me}</b><div><strong>{t('Battles won')}</strong>{others && <span>{others}</span>}</div></div>
      <div className="bt-form" role="img" aria-label={shown.slice(0, 8).reverse().map(b => WORD[b.won]()).join(', ')}>{shown.slice(0, 8).reverse().map(b => <i key={b.id + b.with.id} className={b.won}>{b.won === 'me' ? <Icon name="check" /> : b.won === 'them' ? <Icon name="xmark" /> : '='}</i>)}</div>
    </div>
    <div className="list">{shown.slice(0, all ? 999 : 6).map(b => {
      const [x, y] = byVolume(b.battle.rule) ? [b.vol.me, b.vol.them].map(v => Math.round(shownLoad(v, 'kg', unit)).toLocaleString()) : [b.points.me, b.points.them]
      return <button key={b.id + b.with.id} type="button" className="item bt-row" onClick={() => battleDetail(b, standing(every, b), nav)}>
        <PersonFace id={b.with.id} name={b.with.handle} av={b.with.av} className="chat-face lg" />
        <span className="grow"><b className="tt">{b.with.handle}</b><span className="muted small">{[b.title, fmtDate(b.date)].filter(Boolean).join(' · ')}</span></span>
        <span className={'bt-res ' + b.won}><b>{x} – {y}</b><span>{WORD[b.won]()}</span></span>
      </button>
    })}</div>
    {!all && shown.length > 6 && <Button variant="ghost" onClick={() => setAll(true)}>{t('Show all {0}', String(shown.length))}</Button>}
    {start}
  </>
}
