// node --test netlify/profile-core.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeProfile, cleanPhoto, PHOTO_MAX_BYTES } from './profile-core.mjs'

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c', D = '00000000-0000-4000-8000-00000000000d'
const tiny = 'data:image/webp;base64,' + Buffer.from('RIFFxxxxWEBP').toString('base64')

function setup() {
  const profiles = new Map()
  const members = [{ conv_id: 'k1', uid: A }, { conv_id: 'k1', uid: C }]
  const sbJson = async (path, init = {}) => {
    const u = new URL('http://x' + path)
    if (u.pathname === '/rest/v1/profiles' && init.method === 'POST') { const b = JSON.parse(init.body); profiles.set(b.uid, b); return { ok: true, status: 201, body: [] } }
    if (u.pathname === '/rest/v1/profiles') {
      const q = u.searchParams.get('uid')
      const ids = q.startsWith('in.(') ? q.slice(4, -1).split(',') : [q.slice(3)]
      return { ok: true, status: 200, body: ids.map(id => profiles.get(id)).filter(Boolean) }
    }
    if (u.pathname === '/rest/v1/chat_members') { const id = u.searchParams.get('uid').slice(3); return { ok: true, status: 200, body: members.filter(m => m.uid === id) } }
    return { ok: false, status: 404, body: null }
  }
  const p = makeProfile({ sbJson, friendIds: async uid => (uid === A ? [B] : uid === B ? [A] : []), now: () => 1000 })
  const json = (status, body) => new Response(JSON.stringify(body), { status })
  const call = async (method, path, who, body) => {
    const key = method + ' ' + path.split('?')[0]
    return p.routes[key](new Request('http://x' + path, { method }), { user: who ? { id: who } : null }, { json, readBody: async () => body })
  }
  return { p, call, profiles }
}

test('a photo or a preset is kept, and only gymbros and conversation members see the photo', async () => {
  const { p, call } = setup()
  assert.equal((await call('PUT', '/api/profile/avatar', null, { preset: 'flame' })).status, 401)
  assert.equal((await call('PUT', '/api/profile/avatar', A, { preset: 'nope' })).status, 400)
  assert.equal((await call('PUT', '/api/profile/avatar', A, { photo: 'data:text/html;base64,PGI+' })).status, 400)
  assert.equal((await call('PUT', '/api/profile/avatar', A, { photo: tiny })).status, 200)
  assert.equal((await call('PUT', '/api/profile/avatar', B, { preset: 'flame' })).status, 200)
  const avs = await p.avatarsOf([A, B, D])
  assert.deepEqual([p.avOf(avs.get(A)), p.avOf(avs.get(B)), p.avOf(avs.get(D))], [1000, 'flame', undefined])
  // A's photo: A, gymbro B, conversation member C; not D.
  for (const [who, st] of [[A, 200], [B, 200], [C, 200], [D, 404]]) assert.equal((await call('GET', `/api/avatar?u=${A}`, who)).status, st, who)
  const img = await call('GET', `/api/avatar?u=${A}`, B)
  assert.equal(img.headers.get('content-type'), 'image/webp')
  assert.equal(Buffer.from(await img.arrayBuffer()).toString(), 'RIFFxxxxWEBP')
  // None again: nothing to show.
  await call('PUT', '/api/profile/avatar', A, {})
  assert.equal((await call('GET', `/api/avatar?u=${A}`, B)).status, 404)
})

test('cleanPhoto: images only, at most 48 KB', () => {
  assert.ok(cleanPhoto(tiny))
  assert.equal(cleanPhoto('data:image/svg+xml;base64,PHN2Zz4='), null)
  assert.equal(cleanPhoto('data:image/jpeg;base64,' + Buffer.alloc(PHOTO_MAX_BYTES + 10).toString('base64')), null)
})
