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
test('media on both requests and work, byte ranges, no active raw files, quotas', async () => {
  const picture = readFileSync('server/lake.jpg')
  const { id } = await a(
    'posts',
    form(draft, [
      ['湖.jpg', picture],
      ['sound.mp3', '0123456789'],
      ['game.html', '<script>document.body.textContent=1</script>'],
      ['movie.webm', Buffer.alloc(3 * 1024 * 1024)],
    ]),
  )
  const post = await a('posts/' + id)
  const [image, sound, game, movie] = post.files
  assert.equal(image.name, '湖.jpg')
  assert.equal((await a.request('preview/' + image.id)).headers.get('content-type'), 'image/webp')
  assert.equal(movie.mime, 'video/webm')
  const range = await a.request('preview/' + sound.id, undefined, { Range: 'bytes=2-5' })
  assert.equal(range.status, 206)
  assert.equal(await range.text(), '2345')
  assert.equal((await a.request('preview/' + sound.id, undefined, { Range: 'bytes=20-' })).status, 416)
  await a('preview/' + game.id, undefined, 403)
  const demo = await a.request('preview/' + game.id, undefined, { 'sec-fetch-dest': 'iframe' })
  assert.match(demo.headers.get('content-security-policy'), /sandbox allow-scripts; default-src 'none'/)
  assert.match((await a.request('files/' + game.id)).headers.get('content-disposition'), /^attachment/)
  const work = await b(
    'posts/' + id + '/submit',
    form({ body: 'demo' }, [
      ['copy.jpg', picture],
      ['art.svg', '<svg/>'],
    ]),
  )
  assert.equal((await b('work/' + work.id)).files[0].mime, 'image/webp')
  await a(
    'posts',
    form(
      draft,
      Array.from({ length: 9 }, () => ['f.txt', 'ok']),
    ),
    413,
  )
  await a('posts', form(draft, [['f.txt', Buffer.alloc(10485761)]]), 413)
  await a(
    'posts',
    form(
      draft,
      Array.from({ length: 3 }, () => ['file', Buffer.alloc(9 * 1024 * 1024)]),
    ),
    413,
  )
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
  assert.equal((await c('work/' + first.id)).links.length, 1)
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
  const defaults = ['submit', 'comment', 'accept']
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
