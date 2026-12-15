// GymTrack: the Coach on the web build, with the owner's Claude key kept on the server.
//
// openGym's web app talks to a server Coach (api/coach/*), which GymTrack does not run: Netlify
// hosts no long-lived server. The phones' own-key mode does fit (lib/coach-local.js runs the whole
// pipeline in the page), so the web app runs that, with its Anthropic adapter pointed at the
// Netlify relay (netlify/coach-proxy.mjs) instead of api.anthropic.com. The relay adds the key;
// the page only ever holds the placeholder below. /api/config says whether the relay is set up
// (`gymtrack_coach`), and the store turns this on once a signed-in config says so.
import { MOBILE } from './mobile.js'

export const GYMTRACK_RELAY_KEY = 'gymtrack-relay'
// Claude Haiku 5.5: the owner's choice for everyday coaching questions. Cheap (about 20 times
// less than Sonnet) and quick, which also keeps answers inside a Netlify Function's 60 s.
export const GYMTRACK_MODEL = 'claude-haiku-5-5'
export const RELAY_PATH = '/api/coach/claude'

let on = false
/** Whether this page runs the Coach through the GymTrack relay. */
export const gymtrackCoachOn = () => on
/** Set from the store whenever /api/config arrives: the relay is there and someone is signed in. */
export function setGymtrackCoach(config, user) {
  on = !MOBILE && !!config?.gymtrack_coach && !!user
  return on
}
/** The relay's address on this origin, as the Anthropic adapter's base URL. */
export const relayBase = (origin = globalThis.location?.origin || '') => origin.replace(/\/+$/, '') + RELAY_PATH

/** The device settings coach-local reads, as GymTrack mode fixes them: Anthropic, through the relay. */
export function gymtrackDevice(d, origin) {
  return {
    ...d, mode: 'byok', provider: 'anthropic', baseUrl: relayBase(origin),
    model: d && d.provider === 'anthropic' && d.model ? d.model : GYMTRACK_MODEL,
  }
}
