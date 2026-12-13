import { readFileSync } from 'node:fs'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'

import { spawnSync } from 'node:child_process'
let app, a, b, c, A, B
const creds = (name) => ({ name, password: '1234567890' })
before(async () => {
  app = await start(4094)
  a = client(app)
  b = client(app)
  c = client(app)
  A = (await a('auth/register', creds('Alice'))).id
  B = (await b('auth/register', creds('Bob'))).id
  await c('auth/register', creds('Cat'))
})
after(() => app?.stop())
const draft = { title: 'Build a tool', body: '请验证离线模型的检索性能', tags: ['HTML'] }
function form(payload, files) {
  const body = new FormData()
  body.append('payload', JSON.stringify(payload))
  for (const [name, data] of files) body.append('files', new Blob([data]), name)
  return body
}
test('multiple accepted solutions, derivation, private contact and bilateral acknowledgement', async () => {
  const payload = { ...draft, price: 120, currency: 'CNY', terms: 'Functional' }
  const headers = { 'Idempotency-Key': 'my-request-123' }
  const { id } = await a('posts', payload, 200, headers)
  assert.equal((await a('posts', payload, 200, headers)).id, id)
  await a('posts', draft, 409, headers)
  const p = 'posts/' + id
  const settings = {
    bio: 'Writer',
    tools: ['AI'],
    links: ['https://ko-fi.com/example'],
    contact: 'private_hint',
    avatar: -2,
    alerts: ['accept'],
    webhook: '',
    email: '',
  }
  await b('settings', settings)
  await b('settings', { ...settings, links: Array(4).fill('https://example.org') }, 400)
  await a(p + '/submit', { body: 'self' }, 403)
  const first = await b(p + '/submit', {
    body: 'step',
    stage: 'step',
    knowledge: { prompt: 'whimsical' },
  })
  const second = await c(p + '/submit', { body: 'remix', parent: first.id })
  assert.equal((await c('work/' + second.id)).sources[0].id, first.id)
  assert.ok((await a('gallery?q=whimsical')).items.length)
  assert.ok(!(await a('work/' + first.id)).contact)
  await b(p + '/accept', first, 403)
  await b(p + '/receive', first, 409)
  await a(p + '/accept', first)
  await a(p + '/accept', second)
  await b(p + '/delete', first, 409)
  await c(p + '/thank', first, 403)
  await a(p + '/thank', first)
  await a(p + '/thank', first, 409)
  await c(p + '/receive', first, 403)
  await b(p + '/receive', first)
  assert.equal((await a('work/' + first.id)).contact, 'private_hint')
  assert.ok(!JSON.stringify(await c(p)).includes('private_hint'))
  assert.equal((await c('work/' + first.id)).tipLinks.length, 1)
  for (const uid of [A, B]) {
    const user = await c('users/' + uid)
    assert.ok(user.history.some((e) => e.id === first.id && e.received))
    assert.ok(!JSON.stringify(user).includes('private_hint'))
  }
  await a(p + '/close', {})
  await c(p + '/comment', { body: 'closed' }, 409)
  assert.ok((await b('home')).unread)
})
async function streamed(response, kind) {
  assert.equal(response.headers.get('content-type').split(';')[0], 'text/event-stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const timer = setTimeout(() => reader.cancel(), 4000)
  let text = ''
  try {
    while (!text.includes('"kind":"' + kind + '"')) {
      const { value, done } = await reader.read()
      if (done) assert.fail('Missing SSE ' + kind)
      text += value
    }
    assert.ok(!text.includes('confidential'))
  } finally {
    clearTimeout(timer)
    await reader.cancel()
  }
}
test('private two-party chat, SSE, source access, unread, reports and blocking', async () => {
  const guest = client(app)
  await guest('stream', undefined, 401)
  const post = (await a('posts', { ...draft, private: true })).id
  await c('stream?post=' + post, undefined, 404)
  await a('messages/' + B, { post, body: 'test' }, 404)
  await a('posts/' + post + '/invite', { name: 'Bob' })
  const r = await b.request('stream')
  const links = ['https://pan.baidu.com/x', 'https://github.com/sti348/owq']
  const { id } = await a(
    'messages/' + B,
    form({ post, body: '**confidential**', links }, [
      [
        'pic.jpg',
        await (
          await import('sharp')
        )
          .default({ create: { width: 40, height: 20, channels: 3, background: 'white' } })
          .jpeg()
          .toBuffer(),
      ],
    ]),
  )
  await streamed(r, 'dm')
  const chat = await b('messages/' + A)
  assert.deepEqual(chat.items[0].links, links)
  assert.equal(chat.items[0].post.id, post)
  assert.equal((await b('home')).dmUnread, 1)
  assert.equal((await b('messages')).items[0].unread, 1)
  assert.equal((await c('messages/' + A)).items.length, 0)
  const file = 'preview/' + chat.items[0].files[0].id
  assert.ok((await b.request(file)).ok)
  await c(file, undefined, 404)
  await guest(file, undefined, 404)
  await b('messages/' + A + '/read', { id })
  assert.equal((await b('home')).dmUnread, 0)
  await b('messages/' + A + '/block', {})
  await a('messages/' + B, { body: 'no' }, 403)
  await b('messages/' + A, { body: 'no' }, 403)
  await b('messages/' + A + '/unblock', {})
  await b('messages/' + A, { body: 'ok' })
  await b('messages/' + A + '/report', { id, reason: 'spam' })
  await c('messages/' + A + '/report', { id, reason: 'spam' }, 404)
  await a('posts/' + post + '/remove', { id: B })
  assert.equal((await b('messages/' + A)).items[0].post, null)
  const result = spawnSync(process.execPath, ['server/moderate.js', 'dm-hide', '1'], { env: app.env })
  assert.equal(result.status, 0, String(result.stderr))
  await a(file, undefined, 404)
})
test('open requests allow new rewards and links, freeze after recognition or closure', async () => {
  const p = 'posts/' + (await a('posts', draft)).id
  const links = ['https://github.com/sti348/owq', 'https://drive.google.com/file']
  const budget = { price: 9, currency: 'CNY', terms: 'deliver', mode: 'direct' }
  await b(p + '/edit', budget, 403)
  await a(p + '/edit', { price: 9 }, 400)
  await a(p + '/edit', { links: ['http://example.org'] }, 400)
  await a(p + '/edit', { ...budget, links })
  const info = await a(p)
  for (const [k, v] of Object.entries(budget)) assert.equal(info[k], v)
  assert.deepEqual(info.links, links)
  assert.equal(info.link, links[0])
  await a(p + '/edit', { price: 15 })
  await a(p + '/accept', await b(p + '/submit', { body: 'done' }))
  await a(p + '/edit', { price: 2 }, 409)
  await a(p + '/edit', { terms: 'changed' }, 409)
  await a(p + '/edit', { links: [] })
  assert.equal((await a(p)).link, '')
  await a(p + '/close', {})
  await a(p + '/edit', { links }, 409)
})

test('public SSE, @mentions, replies scoped to a visible request and redaction', async () => {
  const post = (await a('posts', draft)).id,
    p = 'posts/' + post
  const stream = await client(app).request('stream?post=' + post)
  const w = await b(p + '/submit', { body: 'confidential' })
  await streamed(stream, 'submit')
  const live = await b.request('stream?post=' + post)
  const m = await a(p + '/comment', {
    replyTo: w.id,
    body: 'thanks @Cat',
    links: ['https://www.figma.com/'],
  })
  await streamed(live, 'comment')
  assert.ok((await c('notifications')).items.some((x) => x.event === m.id))
  const reply = await b(p + '/comment', { replyTo: m.id, body: 'thanks!' })
  assert.equal((await a(p)).events.at(-1).reply.name, 'Alice')
  await a(p + '/delete', { id: m.id })
  assert.equal((await a(p)).events.at(-1).reply, undefined)
  const other = await b('posts', draft)
  await a('posts/' + other.id + '/comment', { replyTo: reply.id, body: 'unrelated' }, 400)
})

test('tag is an exact, normalized filter across public requests and gallery', async () => {
  const tag = 'C++ & 视觉'
  const { id } = await a('posts', { ...draft, tags: ['art', tag] })
  await a('posts', { ...draft, tags: [tag + '扩展'] })
  await a('posts', { ...draft, tags: [tag], private: true })
  const work = await b('posts/' + id + '/submit', { body: 'a drawing' })
  const suffix = '?tag=' + encodeURIComponent(tag.toLowerCase())
  assert.deepEqual(
    (await c('posts' + suffix)).items.map((p) => p.id),
    [id],
  )
  assert.deepEqual(
    (await c('gallery' + suffix)).items.map((e) => e.id),
    [work.id],
  )
  await c('posts?tag=one,two', undefined, 400)
})
test('closed private requests cannot invite new people or rotate links', async () => {
  const { id } = await a('posts', { ...draft, private: true })
  const post = 'posts/' + id
  const invite = await a(post + '/invite-link', {})
  await a(post + '/close', {})
  await a(post + '/invite-link', {}, 409)
  await a(post + '/invite', { name: 'Bob' }, 409)
  await b(invite.path.slice(1), {}, 404)
})

test('preview and OG card ETag 304 respects authorization, concurrent register avoids 500, offset capped', async () => {
  const picture = readFileSync('public/faces/1.jpg')
  const { id } = await a('posts', form({ ...draft, private: true }, [['priv.jpg', picture]]))
  const fileId = (await a('posts/' + id)).files[0].id
  const first = await a.request('preview/' + fileId)
  assert.equal(first.status, 200)
  const etag = first.headers.get('etag')
  assert.ok(etag && first.headers.get('cache-control')?.includes('no-cache'))
  const cached = await a.request('preview/' + fileId, undefined, { 'if-none-match': etag })
  assert.equal(cached.status, 304)
  const denied = await c.request('preview/' + fileId, undefined, { 'if-none-match': etag })
  assert.equal(denied.status, 404)
  const pub = (await a('posts', draft)).id
  const card = await fetch(app.url + '/zh/post/' + pub + '.png')
  assert.equal(card.status, 200)
  const cardEtag = card.headers.get('etag')
  assert.ok(cardEtag)
  assert.equal(
    (await fetch(app.url + '/zh/post/' + pub + '.png', { headers: { 'if-none-match': cardEtag } }))
      .status,
    304,
  )
  const [r1, r2] = await Promise.all([
    client(app).request('auth/register', creds('RaceUser')),
    client(app).request('auth/register', creds('RaceUser')),
  ])
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409])
  const inbox = await a('notifications')
  assert.equal(typeof inbox.seen, 'number')
  await a('posts?offset=100001', undefined, 400)
})

test('public routes, sharing and reports hide all projections', async () => {
  const { id } = await a('posts', { ...draft, title: '<unsafe> & other' })
  const p = 'posts/' + id
  for (const route of ['/post/' + id, '/en/post/' + id, '/zh/post/' + id]) {
    const html = await (await fetch(app.url + route)).text()
    assert.ok(html.includes('og:image') && !html.includes('<unsafe>'))
  }
  assert.equal(
    (await fetch(app.url + '/zh/post/' + id + '.png')).headers.get('content-type'),
    'image/png',
  )
  await c(p + '/report', { reason: 'test' })
  const result = spawnSync(process.execPath, ['server/moderate.js', 'hide', '1'], { env: app.env })
  assert.equal(result.status, 0, String(result.stderr))
  await a(p, undefined, 404)
})
test('a stream disconnects at session expiry without another user action', async () => {
  const user = client(app)
  const { id } = await user('auth/register', creds('Ephemeral'))
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(app.env.DATA_DIR + '/owq.sqlite')
  db.prepare('update sessions set expires=? where user=?').run(Date.now() + 600, id)
  db.close()
  const response = await user.request('stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const timer = setTimeout(() => reader.cancel(), 3000)
  let text = ''
  try {
    for (;;) {
      const r = await reader.read()
      if (r.done) break
      text += r.value
    }
  } finally {
    clearTimeout(timer)
  }
  assert.match(text, /event: expired/)
  await user('stream', undefined, 401)
})
