import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { start } from './helpers.js'

let server
before(async () => {
  server = await start(4170, {
    GH_CLIENT: 'fake',
    GH_SECRET: 'test',
    GH_TOKEN_KEY: randomBytes(32).toString('hex'),
    GH_WEBHOOK_SECRET: 'signature',
    ORIGIN: 'http://127.0.0.1:4170',
    TEST_PR: 'yes',
  })
})
after(async () => server?.stop())
function client() {
  const cookies = new Map()
  async function request(path, data, status = 200, headers = {}) {
    const multi = data instanceof FormData
    const res = await fetch(server.url + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: {
        cookie: [...cookies.values()].join('; '),
        'X-OWQ': '1',
        'Idempotency-Key': randomUUID(),
        ...(!multi ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: multi ? data : JSON.stringify(data),
    })
    for (const c of res.headers.getSetCookie()) cookies.set(c.split('=')[0], c.split(';')[0])
    if (status !== res.status)
      assert.fail(
        path + ' expected ' + status + ' got ' + res.status + ' ' + (await res.text()).slice(0, 150),
      )
    if (status === 302) return res.headers.get('location')
    if (res.headers.get('content-type')?.includes('application/json')) return res.json()
    return res
  }
  return request
}
async function user(name) {
  const call = client()
  await call('auth/register', { name, password: 'temporary-test-password' })
  return call
}
async function stream(t, call, path) {
  const res = await call(path ? path + '/stream' : 'stream')
  assert.match(res.headers.get('content-type'), /event-stream/)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  t.after(() => reader.cancel().catch(() => {}))
  let rest = ''
  async function wait(type) {
    while (!rest.includes('event: ' + type + '\n')) {
      const { value, done } = await reader.read()
      assert.ok(!done, 'missing ' + type)
      rest += value
    }
    rest = rest.split('event: ' + type + '\n').at(-1)
  }
  await wait('ready')
  return wait
}
const post = { title: 'Index benchmarks', body: 'Measure corpus recall', bounty: 10, tags: ['RAG'] }
test('private access, rotating invites, replies, mention inbox, SSE and revocation', async (t) => {
  const a = await user('Author'),
    b = await user('Reader'),
    third = await user('Reviewer')
  const path = 'posts/' + (await a('posts', { ...post, private: true })).id
  await b(path + '/stream', undefined, 404)
  const old = (await a(path + '/invite-link', {})).path.slice(1)
  const link = (await a(path + '/invite-link', {})).path.slice(1)
  await b(old, {}, 404)
  await b(link, {})
  await b(path + '/invite-link', {}, 403)
  await client()('stream', undefined, 401)
  const personal = await stream(t, b, '')
  const wait = await stream(t, b, path)
  await a(path + '/comment', { body: '@Reader @Reviewer please verify' })
  await wait('change')
  await personal('notice')
  const message = (await b(path)).events.at(-1)
  assert.ok((await b('home')).inbox.some((e) => e.mentioned))
  assert.equal((await third('home')).inbox.length, 0)
  await b(path + '/comment', { body: 'See report', replyTo: message.id })
  const reply = (await b(path)).events.at(-1)
  assert.equal(reply.replyTo, message.id)
  await a(path + '/edit', { body: 'test', id: reply.id }, 403)
  await b(path + '/edit', { body: 'new text', id: reply.id })
  assert.ok((await a(path)).events.at(-1).updated)
  await b(path + '/delete', { id: reply.id })
  await b(path + '/comment', { replyTo: reply.id, body: 'redacted' }, 400)
  await a(path + '/edit', { title: 'Updated title' })
  assert.deepEqual((await b(path)).tags, ['RAG'])
  await b('auth/logout', {})
  await wait('revoked')
  await personal('revoked')

  await a(path + '/delete', {}, 404)
  await a(path + '/invite-link', {})
  await third(link, {}, 404)
})
test('opt-in destinations, safe webhook addresses, default subscriptions and acceptance locks', async () => {
  const a = await user('Editor'),
    b = await user('Maker')
  assert.deepEqual((await a('settings')).alerts, ['submit', 'comment', 'accept', 'mention', 'dm'])
  for (const webhook of [
    'https://localhost/path',
    'https://[::1]/',
    'https://10.0.0.2/path',
    'https://[::ffff:127.0.0.1]/',
    'https://user@1.1.1.1/',
  ])
    await a('settings', { webhook }, 400)
  await a('settings', { email: 'member@example.com' })
  assert.equal((await a('settings')).email, 'member@example.com')
  assert.equal((await b('settings')).email, '')
  const path = 'posts/' + (await a('posts', post)).id
  await b(path + '/submit', { body: 'Working patch' })
  const id = (await a(path)).events.at(-1).id
  await b(path + '/edit', { id, body: 'Cannot change' }, 409)
  await a(path + '/accept', { id })
  await b(path + '/delete', { id }, 409)
})
