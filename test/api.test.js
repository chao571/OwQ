import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
let app, a, b, c, A, B
const creds = (name) => ({ name, password: '12345678' })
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
const draft = { title: 'Build a tool', body: '请帮我设计一个离线计时器', tags: ['HTML'] }
function form(payload, files) {
  const body = new FormData()
  body.append('payload', JSON.stringify(payload))
  for (const [name, data] of files) body.append('files', new Blob([data]), name)
  return body
}
test('password, CSRF, link validation, revocation and recovery', async () => {
  const r = await fetch(app.url + '/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  assert.equal(r.status, 403)
  await a('posts', { ...draft, link: 'javascript:alert(0)' }, 400)
  await a('posts', { ...draft, price: 2 }, 400)
  await a('posts', { ...draft, files: [] }, 400)
  await a('settings', form({}, []), 403)
  await a('seen', { id: 999999 }, 400)
  const d = client(app),
    f = client(app)
  await d('auth/register', creds('Delta'))
  await f('auth/login', creds('Delta'))
  await d('security/sessions', {})
  await f('settings', undefined, 401)
  const { code } = await d('security/recovery', { password: '12345678' })
  const reset = { code, next: 'abcdefgh', name: 'Delta' }
  await d('auth/recover', reset)
  await d('auth/recover', reset, 401)
  await d('settings', undefined, 401)
  await f('auth/login', { name: 'Delta', password: 'abcdefgh' })
})
test('image magic, size, quotas, sanitized derivatives, links', async (t) => {
  const server = await start(4085)
  t.after(server.stop)
  const a = client(server),
    b = client(server)
  await a('auth/register', creds('First'))
  await b('auth/register', creds('Second'))
  const picture = readFileSync('server/lake.jpg')
  for (const [name, content] of [
    ['x.svg', '<svg/>'],
    ['x.html', 'ok'],
    ['x.webm', 'ok'],
    ['x.mp3', '123'],
    ['fake.jpg', 'oops'],
    ['fake.png', Buffer.from('89504e470d0a1a0a', 'hex')],
  ])
    await a('posts', form(draft, [[name, content]]), 400)
  await a('posts', form(draft, [['big.png', Buffer.alloc(2097153)]]), 413)
  await a('posts', form(draft, Array(5).fill(['x.jpg', picture])), 413)
  const links = ['https://pan.quark.cn/file', 'https://github.com/sti348/owq']
  await a('posts', { ...draft, links: ['http://unsafe.org'] }, 400)
  const { id } = await a(
    'posts',
    form({ ...draft, links }, [
      ['湖.png', picture],
      ['clipboard', picture],
    ]),
  )
  const p = await a('posts/' + id)
  assert.deepEqual(p.links, links)
  assert.equal(p.link, links[0])
  const [image] = p.files
  assert.equal(image.name, '湖.webp')
  assert.equal(p.files[1].name, 'clipboard.webp')
  for (const path of ['files/', 'preview/']) {
    const r = await a.request(path + image.id)
    assert.equal(r.headers.get('content-type'), 'image/webp')
    const meta = await (await import('sharp')).default(Buffer.from(await r.arrayBuffer())).metadata()
    assert.equal(meta.format, 'webp')
    assert.ok(!meta.exif)
  }
  const w = await b('posts/' + id + '/submit', form({ body: 'Result', links }, [['x.jpg', picture]]))
  assert.equal((await b('work/' + w.id)).files[0].mime, 'image/webp')
})
test('private invitation rotation, access control, SEO and attachment privacy', async () => {
  const { id } = await a(
    'posts',
    form({ ...draft, private: true, title: 'private_needle' }, [
      ['secret.jpg', readFileSync('server/lake.jpg')],
    ]),
  )
  const p = 'posts/' + id,
    post = await a(p)
  await b(p, undefined, 404)
  await b(p + '/invite-link', {}, 404)
  for (const path of ['files/', 'preview/']) await c(path + post.files[0].id, undefined, 404)
  const old = (await a(p + '/invite-link', {})).path.slice(1)
  const link = (await a(p + '/invite-link', {})).path.slice(1)
  await b(old, {}, 404)
  await client(app)(link, {}, 401)
  await b(link, {})
  await b(link, {})
  await b(p + '/invite-link', {}, 403)
  await b(p + '/edit', { title: 'x' }, 403)
  await a(p + '/remove', { id: B })
  await b(p, undefined, 404)
  await a(p + '/invite', { name: 'Bob' })
  const e = await b(p + '/submit', { body: 'private_needle' })
  await c('work/' + e.id, undefined, 404)
  await a(p + '/remove', { id: B }, 409)
  await a(p + '/translate', { lang: 'en' }, 404)
  assert.equal((await c('posts?q=private_needle')).items.length, 0)
  assert.equal((await c('gallery?q=private_needle')).items.length, 0)
  assert.ok(!JSON.stringify(await c('users/' + B)).includes('private_needle'))
  for (const path of ['/zh/post/' + id, '/en/work/' + e.id + '.png'])
    assert.equal((await fetch(app.url + path)).status, 404)
  assert.ok(!(await (await fetch(app.url + '/sitemap.xml')).text()).includes('/post/' + id + '<'))
})
test('author edits, deletion boundaries, natural chronological order and FTS', async () => {
  const { id } = await a('posts', draft)
  const p = 'posts/' + id
  await b(p + '/edit', { title: 'bad' }, 403)
  await a(p + '/edit', { title: '改名测试词' })
  assert.ok((await a('posts?q=改名测试词')).items.some((r) => r.id === id))
  const comment = await b(p + '/comment', { body: 'first' })
  await c(p + '/comment', { body: 'second' })
  await c(p + '/delete', comment, 403)
  await b(p + '/edit', { ...comment, body: 'edited' })
  const post = await c(p)
  assert.ok(post.updated && post.events[0].updated)
  assert.deepEqual(
    post.events.map((e) => e.body),
    ['edited', 'second'],
  )
  await b(p + '/delete', comment)
  const work = await b(p + '/submit', { body: 'initial' })
  await a(p + '/delete', {}, 409)
  await a(p + '/delete', work, 403)
  await b(p + '/edit', { ...work, body: 'edited' })
  await b(p + '/delete', work)
  await a(p + '/delete', {})
  await b(p, undefined, 404)
  assert.equal((await a('posts?q=改名测试词')).items.length, 0)
})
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
test('default notification channels, legacy empty preferences and explicit opt-out', async () => {
  const user = client(app)
  await user('auth/register', creds('MailUser'))
  const defaults = ['submit', 'comment', 'accept', 'dm']
  const profile = await user('settings')
  assert.deepEqual(profile.alerts, defaults)
  const preferences = { ...profile, tools: [], alerts: [] }
  await user('settings', preferences)
  assert.deepEqual((await user('settings')).alerts, defaults)
  await user('settings', { ...preferences, email: 'optout@example.org' })
  assert.deepEqual((await user('settings')).alerts, [])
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
    form({ post, body: '**confidential**', links }, [['pic.jpg', readFileSync('server/lake.jpg')]]),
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

test('a stream disconnects at session expiry without another user action', async () => {
  const user = client(app)
  const { id } = await user('auth/register', creds('Ephemeral'))
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(app.env.DATA_DIR + '/community.sqlite')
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

test('preview and OG card ETag 304 respects authorization, concurrent register avoids 500, offset capped', async () => {
  const picture = readFileSync('server/lake.jpg')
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
