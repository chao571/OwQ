import { postImageLimit } from '../shared/image-limits.js'
import { readFileSync } from 'node:fs'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'

import { spawnSync } from 'node:child_process'
let app, a, b, c, A, B
const creds = (name) => ({ name, password: '1234567890' })
before(async () => {
  app = await start(4094, { CREDIT_START: 200 })
  a = client(app)
  b = client(app)
  c = client(app)
  A = (await a('auth/register', creds('Alice'))).id
  B = (await b('auth/register', creds('Bob'))).id
  await c('auth/register', creds('Cat'))
})
after(() => app?.stop())
const draft = { bounty: 10, title: 'Build a tool', body: '请验证离线模型的检索性能', tags: ['HTML'] }
function form(payload, files) {
  const body = new FormData()
  body.append('payload', JSON.stringify(payload))
  for (const [name, data] of files) body.append('files', new Blob([data]), name)
  return body
}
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
  const post = (await a('posts', draft)).id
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
  const result = spawnSync(process.execPath, ['server/moderate.js', 'dm-hide', '1'], { env: app.env })
  assert.equal(result.status, 0, String(result.stderr))
  await a(file, undefined, 404)
})
test('public SSE, @mentions, replies scoped to a visible request and redaction', async () => {
  const post = (await a('posts', draft)).id,
    p = 'posts/' + post
  const stream = await client(app).request('stream?post=' + post)
  const w = await b(p + '/submit', {
    links: [{ url: 'https://github.com/owq/test' }],
    body: 'confidential',
  })
  await streamed(stream, 'submit')
  const live = await b.request('stream?post=' + post)
  const m = await a(p + '/comment', {
    replyTo: w.id,
    body: 'thanks @Cat',
    links: [{ url: 'https://www.figma.com/' }],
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

test('models belong only to individual submissions', async () => {
  const { id } = await a('posts', draft)
  const path = 'posts/' + id
  assert.deepEqual((await b(path)).tags, [])
  const knowledge = { models: ['Claude', 'Gemini', 'Claude'] }
  await b(path + '/comment', { body: 'hello', knowledge }, 400)
  await b(
    path + '/submit',
    { links: [{ url: 'https://github.com/owq/test' }], body: 'wrong', knowledge: { models: ['HTML'] } },
    400,
  )
  const work = await b(path + '/submit', {
    links: [{ url: 'https://github.com/owq/test' }],
    body: 'a drawing',
    knowledge,
  })
  await c(path + '/submit', { links: [{ url: 'https://github.com/owq/test' }], body: 'handmade' })
  const items = (await c('gallery?model=claude')).items
  assert.deepEqual(
    items.map((e) => e.id),
    [work.id],
  )
  assert.deepEqual(items[0].knowledge.models, ['Claude', 'Gemini'])
  assert.equal((await c('gallery?model=Clau')).items.length, 0)
  const specific = await b(path + '/submit', {
    links: [{ url: 'https://github.com/owq/test' }],
    body: 'version test',
    knowledge: { models: ['GPT-6.3 Astra', 'Seedance 2.5'] },
  })
  for (const name of ['chatgpt', 'GPT-6.3 Astra', 'Seedance', 'Seedance 2.5']) {
    assert.ok(
      (await c('gallery?model=' + encodeURIComponent(name))).items.some((e) => e.id === specific.id),
    )
  }
})
test('preview and OG card ETag 304 respects authorization, concurrent register avoids 500, offset capped', async () => {
  const picture = readFileSync('test/fixtures/picture.jpg')
  const { id } = await a('posts', form(draft, [['priv.jpg', picture]]))
  const fileId = (await a('posts/' + id)).files[0].id
  const first = await a.request('preview/' + fileId)
  assert.equal(first.status, 200)
  const etag = first.headers.get('etag')
  assert.ok(etag && first.headers.get('cache-control')?.includes('no-cache'))
  const cached = await a.request('preview/' + fileId, undefined, { 'if-none-match': etag })
  assert.equal(cached.status, 304)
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

test('public routes, sharing, and operators can take down and refund an active bounty', async () => {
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
  const before = await a('ledger')
  const refund = spawnSync(process.execPath, ['server/moderate.js', 'refund', String(id)], {
    env: app.env,
  })
  assert.equal(refund.status, 0, String(refund.stderr))
  const { refunded } = JSON.parse(refund.stdout)
  assert.ok(refunded > 0)
  const after = await a('ledger')
  assert.deepEqual([after.balance, after.frozen], [before.balance + refunded, before.frozen - refunded])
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
test('authors can add inline images on edit, preserving privacy and the upload cap', async () => {
  const { id } = await a('posts', draft)
  const path = 'posts/' + id
  const picture = readFileSync('test/fixtures/picture.jpg')
  const edit = (fields = {}) =>
    form({ body: '![photo](attachment:photo.jpg)', ...fields }, [['photo.jpg', picture]])
  await b(path + '/edit', edit(), 403)
  await a(path + '/edit', edit())
  const reply = await b(path + '/comment', { body: 'before' })
  await a(path + '/edit', edit({ id: reply.id }), 403)
  await b(path + '/edit', edit({ id: reply.id }))
  const updated = await a(path)
  assert.equal(updated.files.filter((f) => !f.event).length, 1)
  assert.ok(updated.files.every((f) => f.width > 0 && f.height > 0))
  assert.equal(updated.events.find((e) => e.id === reply.id).files.length, 1)
  await a(
    path + '/edit',
    form(
      { body: 'too many' },
      Array.from({ length: postImageLimit }, (_, i) => [i + '.jpg', picture]),
    ),
    413,
  )
})

test('首页和探索按最近可见回复或成果排序，编辑与表情不顶帖', async () => {
  const older = (await a('posts', { ...draft, title: 'Old activity test' })).id
  const newer = (await a('posts', { ...draft, title: 'New activity test' })).id
  async function top(id) {
    for (const scope of ['home', 'explore']) {
      const { items } = await c('posts?scope=' + scope + '&sort=')
      assert.equal(items[0].id, id)
      assert.ok(items[0].lastActivity >= items[0].created)
    }
  }
  await top(newer)
  const path = 'posts/' + older
  const reply = await b(path + '/comment', { body: 'new activity' })
  await top(older)
  await b(path + '/delete', { id: reply.id })
  await top(newer)
  await b(path + '/submit', {
    body: 'Verified activity',
    links: [{ url: 'https://github.com/owq/activity' }],
  })
  await top(older)
  const other = await b('posts/' + newer + '/comment', { body: 'followup' })
  await top(newer)
  await c(path + '/vote', { emoji: '❤️' })
  await top(newer)
  await c(path + '/comment', { body: 'fresh reply' })
  await b('posts/' + newer + '/edit', { id: other.id, body: 'edited followup' })
  await top(older)
})
