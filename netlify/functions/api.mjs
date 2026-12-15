// Netlify entry point: every /api/* request lands here (netlify/api-core.mjs does the work).
import { makeHandler } from '../api-core.mjs'

const handle = makeHandler(process.env)

export default req => handle(req)

export const config = { path: '/api/*' }
