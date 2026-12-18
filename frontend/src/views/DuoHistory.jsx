// GymTrack: the history of a duo (docs/dev/GYMBROS_SOCIAL.md, step 3). Every planned session both
// finished, the duo's stats, both curves on one exercise and the records broken together.
// Opens at /duo/:uid, from a gymbro's row and from a private chat's menu.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import Icon from '../components/Icon.jsx'
import Glyph from '../components/Glyph.jsx'
import LineChart from '../components/LineChart.jsx'
import { loadDuo } from '../lib/chat.js'
import { battleOf } from '../lib/battle.js'
import { duoStats, duoSeries, shownLoad } from '../lib/duo-history.js'
import { exName } from '../lib/wrapped-cards.js'
import { fmtDate, todayISO } from '../lib/format.ts'
import { t } from '../lib/i18n.js'

const LB = 0.45359237

export default function DuoHistory() {
  const nav = useNavigate()
  const { uid } = useParams()
  const unit = useStore(s => s.S.unit) || 'kg'
  const [data, setData] = useState(null)
  const [err, setErr] = useState(false)
  const [ex, setEx] = useState(null)
  useEffect(() => {
    let live = true
    loadDuo(uid).then(d => { if (live) setData(d) }).catch(() => { if (live) setErr(true) })
    return () => { live = false }
  }, [uid])
  const sessions = data?.sessions || []
  const name = data?.name || ''
  const st = useMemo(() => duoStats(sessions, todayISO()), [sessions])
  const pick = ex && st.exercises.includes(ex) ? ex : st.exercises[0]
  const curve = useMemo(() => (pick ? duoSeries(sessions, pick, unit) : null), [sessions, pick, unit])
  const vol = v => Math.round(unit === 'lb' ? v / LB : v).toLocaleString() + ' ' + unit
  const load = (x, from) => (!x ? '–' : x.w ? `${shownLoad(x.w, from, unit)} ${unit} × ${x.r}` : t('{0} reps', String(x.r)))

  return <div className="narrow duo-hist">
    <div className="hdr">
      <button className="iconbtn" data-back="/chat" onClick={() => nav(-1)} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div className="grow"><h1>{name ? t('Together with {0}', name) : t('Together')}</h1></div>
    </div>
    {err ? <div className="empty">{t('Something went wrong. Try again.')}</div>
      : !data ? <div className="empty">{t('Loading…')}</div>
      : !sessions.length ? <div className="card chat-empty-card">
        <div className="tt">{t('No session finished together yet')}</div>
        <p className="muted small">{t('Plan a workout in your chat. Once you have both finished it, it shows here.')}</p>
      </div>
      : <>
        <div className="tiles">
          <div className="tile"><div className="l">{t('Sessions together')}</div><div className="v">{st.count}</div></div>
          <div className="tile"><div className="l">{t('Weeks in a row')}</div><div className="v">{st.weeks}</div></div>
          <div className="tile"><div className="l">{t('Battles won')}</div><div className="v duo-vs">{st.battles.me}<span className="muted"> – </span>{st.battles.them}</div>
            <div className="muted small">{t('You')} – {name}{st.battles.draw ? ' · ' + (st.battles.draw === 1 ? t('1 draw') : t('{0} draws', String(st.battles.draw))) : ''}</div></div>
          <div className="tile"><div className="l">{t('Sets')}</div><div className="v duo-vs">{st.sets.me}<span className="muted"> – </span>{st.sets.them}</div>
            <div className="muted small">{t('You')} – {name}</div></div>
        </div>
        <div className="card duo-vol">
          <div className="l muted small">{t('Total volume')}</div>
          <div className="duo-vol-row"><span>{t('You')}</span><b className={st.vol.me >= st.vol.them ? 'on' : ''}>{vol(st.vol.me)}</b></div>
          <div className="duo-vol-row"><span>{name}</span><b className={st.vol.them > st.vol.me ? 'on' : ''}>{vol(st.vol.them)}</b></div>
        </div>

        <div className="sect-h">{t('Side by side')}</div>
        <div className="chips">{st.exercises.map(id => <button key={id} type="button" className={'chip' + (id === pick ? ' on' : '')} onClick={() => setEx(id)}>{exName(id, id)}</button>)}</div>
        {curve && <div className="card">
          <LineChart points={[...curve.me, ...curve.them].sort((a, b) => a.t - b.t).filter((p, i, a) => !i || a[i - 1].t !== p.t)}
            series={[{ points: curve.me, color: 'var(--acc)', label: t('You') }, { points: curve.them, color: 'var(--blue)', label: name }]}
            h={160} unit={unit} ariaLabel={t('Best set on {0}: you and {1}', exName(pick, pick), name)} />
          <div className="duo-legend"><span><i style={{ background: 'var(--acc)' }} />{t('You')}</span><span><i style={{ background: 'var(--blue)' }} />{name}</span></div>
        </div>}

        {st.records.length > 0 && <>
          <div className="sect-h">{t('Records broken together')}</div>
          <div className="list">{st.records.map((r, i) => <div key={i} className="item duo-rec">
            <Glyph icon="trophy" emoji="🏆" />
            <div className="grow"><div className="tt">{exName(r.id, r.id)}</div>
              <div className="muted small">{r.who === 'me' ? t('You') : name} · {fmtDate(r.date)}</div></div>
            <div className="battle-cell on">{load(r, r.unit)}</div>
          </div>)}</div>
        </>}

        <div className="sect-h">{t('Your sessions together')}</div>
        {sessions.map(s => {
          const b = battleOf(s.me, s.them, s.battle?.rule || 'both')
          const won = s.battle && (b.winner === 'me' ? t('You won the battle') : b.winner === 'them' ? t('{0} won the battle', name) : t('A draw'))
          return <div key={s.id} className="card duo-sess">
            <div className="duo-sess-h">
              <div className="grow"><div className="tt">{s.title || t('Workout together')}</div><div className="muted small">{fmtDate(s.date)}</div></div>
              {won && <div className="battle-tag"><Icon name="flame" /> {won}</div>}
            </div>
            <div className="duo-sess-cols muted small"><span style={{ flex: 1 }} /><span>{t('You')}</span><span>{name}</span></div>
            {b.rows.map(r => <div key={r.id} className="duo-sess-row">
              <div className="grow">{exName(r.id, r.id)}</div>
              <div className={'battle-cell' + (r.win === 'me' ? ' on' : '')}>{load(r.me, s.me.unit)}</div>
              <div className={'battle-cell' + (r.win === 'them' ? ' on' : '')}>{load(r.them, s.them.unit)}</div>
            </div>)}
          </div>
        })}
      </>}
  </div>
}
