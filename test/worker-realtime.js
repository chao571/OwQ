// Local Wrangler only. Run with --port 8796 --var DEMO:1 --var EXTERNAL_LOGIN_ONLY:0 --var NODE_ENV:development and isolated --persist-to.
import { readFileSync } from 'node:fs'
import { client } from '../test/helpers.js'
import assert from 'node:assert/strict'
const app = { url: 'http://127.0.0.1:8796' }
const a = client(app),
  b = client(app),
  g = client(app)
const A = (await a('auth/demo', {})).id,
  B = (await b('auth/demo', {})).id
const { id } = await a('posts', {
  title: 'local realtime test',
  body: 'demo stream verification',
  bounty: 10,
})
const post = 'posts/' + id
await g('stream', undefined, 401)
const readers = []
async function watch(user, path) {
  const r = await user.request(path)
  assert.equal(r.status, 200)
  const reader = r.body.getReader()
  readers.push(reader)
  return async (name, snapshot) => {
    const timer = setTimeout(() => {
      console.error('timeout', name)
      process.exit(1)
    }, 8000)
    for (;;) {
      const { value, done } = await reader.read()
      assert(!done)
      const text = new TextDecoder().decode(value)
      if (!text.includes('event: ' + name)) continue
      if (snapshot) assert.ok(text.includes(JSON.stringify({ snapshot })))
      break
    }
    clearTimeout(timer)
    console.log(path, name, 'pass')
  }
}
// Non-public requests still have public bodies. Use an actual private message
// to check that a third account cannot reuse the sender's ETag.
const c = client(app)
const C = (await c('auth/demo', {})).id
const form = new FormData()
form.append('payload', JSON.stringify({ body: 'Preview validation' }))
form.append('files', new Blob([readFileSync('test/fixtures/picture.jpg')]), 'photo.jpg')
await a('messages/' + C, form)
const photo = 'preview/' + (await a('messages/' + C)).items[0].files[0].id
const first = await a.request(photo)
assert.equal(first.status, 200)
await first.arrayBuffer()
const validator = { 'If-None-Match': first.headers.get('etag') }
assert.ok(validator['If-None-Match'])
assert.equal((await a.request(photo, undefined, validator)).status, 304)
assert.equal((await b.request(photo, undefined, validator)).status, 404)
console.log('private preview validation pass')
const home = (await a('home')).homeSnapshot
assert.ok(home)
assert.notEqual(home, (await b('home')).homeSnapshot)
const before = (await g(post)).snapshot
assert.ok(before)
assert.notEqual(before, (await a(post)).snapshot)
const user = await watch(a, 'stream'),
  guest = await watch(g, post + '/stream')
await user('ready', home)
await guest('ready', before)
await new Promise((r) => setTimeout(r, 16000))
await b(post + '/comment', { body: 'local message' })
await guest('change')
assert.notEqual(before, (await g(post)).snapshot)
await user('notice')
assert.notEqual(home, (await a('home')).homeSnapshot)
await b('messages/' + A, { post: id, body: 'private message' })
await user('dm')
await a('auth/logout', {})
await user('revoked')
for (const reader of readers) await reader.cancel()
