// GymTrack: a routine sent to a programme, from a hold on it (the Programme tab's other routines,
// a programme's own days). Move takes it there, Copy leaves the original where it is.
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { menuSheet } from '../sheets.jsx'
import { typeCopy } from './ProgramList.jsx'
import { progsOf, progOf, copyRoutineTo, moveRoutineTo } from '../lib/gt-programs.js'
import { t } from '../lib/i18n.js'

export function pickProgram(rid, mode) {
  const S = useStore.getState().S
  const r = (S.routines || []).find(x => x.id === rid)
  if (!r) return
  const list = progsOf(S).filter(p => p.id !== r.prog)
  menuSheet({
    title: mode === 'move' ? t('Move “{0}” to…', r.name) : t('Copy “{0}” to…', r.name),
    items: list.length
      ? list.map(p => ({ icon: 'calendar', label: p.name, sub: typeCopy(p.type).name, onClick: () => {
        useStore.getState().update(s => { if (mode === 'move') moveRoutineTo(s, rid, p.id); else copyRoutineTo(s, rid, p.id) })
        useUI.getState().toast(mode === 'move' ? t('Moved to “{0}”.', p.name) : t('Copied to “{0}”.', p.name))
      } }))
      : [{ icon: 'plus', label: t('No other programme yet'), sub: t('Make one first from the Programme tab.'), disabled: true }],
  })
}

/** The hold menu: edit, move to a programme, copy to a programme. */
export function routineHoldMenu(rid, nav) {
  const S = useStore.getState().S
  const r = (S.routines || []).find(x => x.id === rid)
  if (!r) return
  const from = r.prog ? progOf(S, r.prog)?.name : ''
  menuSheet({
    title: r.name,
    items: [
      nav && { icon: 'pencil', accent: true, label: t('Edit the exercises'), onClick: () => nav('/plan/r/' + rid) },
      { icon: 'swap', label: t('Move to a programme'), sub: from ? t('It leaves “{0}”.', from) : t('It leaves Other routines.'), onClick: () => pickProgram(rid, 'move') },
      { icon: 'copy', label: t('Copy to a programme'), sub: t('The original stays here.'), onClick: () => pickProgram(rid, 'copy') },
    ].filter(Boolean),
  })
}
