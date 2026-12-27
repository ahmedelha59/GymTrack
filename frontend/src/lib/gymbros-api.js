// Gymbros (GymTrack): the calls to netlify/duo-core.mjs, and what this device knows of them.
// `useGymbros` holds the list and, while a session runs, the sessions of the gymbros training now.
import { create } from 'zustand'
import { api } from './api.js'
import { t } from './i18n.js'

const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) })

// `waiting`: my invitation to a session together, until the gymbro says yes
// ({ to, name, at, title, plan, go }: `go` starts mine on the yes, none when mine already runs).
// `joining`: the gymbro whose invitation I said yes to, sent with my session while it runs.
// `dismissed`: invitations set aside with Later (their `at`).
// `list`: my gymbros [{ id, name, handle?, av? }]; `invites`: mine, newest first [{ code, name, at, used?, by?, uid? }].
export const useGymbros = create(() => ({ list: null, invites: null, live: [], at: 0, waiting: null, joining: '', dismissed: [] }))

export async function loadGymbros() {
  const r = await api('/api/gymbros')
  const list = Array.isArray(r?.gymbros) ? r.gymbros : []
  useGymbros.setState({ list, at: Date.now() })
  return list
}
export const makeInvite = async (name = '') => (await post('/api/gymbros/invite', { name }))?.code || ''
export const cancelInvite = code => post('/api/gymbros/invite/cancel', { code })
export async function loadInvites() {
  const r = await api('/api/gymbros/invites')
  const invites = Array.isArray(r?.invites) ? r.invites : []
  useGymbros.setState({ invites })
  return invites
}

export const putLive = data => api('/api/live', { method: 'PUT', body: JSON.stringify({ data }) })
export const endLive = () => api('/api/live', { method: 'DELETE' })
export const inviteLive = (to, title, plan, unit, session, pid = '') => post('/api/live/invite', { to, title, plan, unit, ...(session ? { session } : {}), ...(pid ? { pid } : {}) })
export async function loadLive() {
  const r = await api('/api/live/gymbros')
  const live = Array.isArray(r?.live) ? r.live : []
  useGymbros.setState({ live })
  return live
}

/** The server's answer in the UI language. */
export function gymbroError(e) {
  switch (e?.data?.code) {
    case 'not-found': return t('You are not gymbros any more.')
    case 'closed': return t('Invitations are closed for now.')
    case 'too-many': return t('Too many invites waiting. Cancel the ones nobody will use.')
    default: return t('Could not reach GymTrack. Try again.')
  }
}
