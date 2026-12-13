import { createHmac } from 'node:crypto'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { start, client } from './helpers.js'
let app, a, b
before(async () => {
  app = await start(4098, {
    NODE_OPTIONS: '--import=./test/services.js',
    GH_CLIENT: 'test',
    GH_WEBHOOK_SECRET: 'hook-secret',
    GH_SECRET: 'secret',
    SMTP_URL: 'smtp://example.org',
    SMTP_FROM: 'test@example.org',
    AI_KEY: 'test',
    AI_BASE: 'https://model.example.org/v1',
    S3_BUCKET_URL: 'https://storage.example.org',
    S3_KEY: 'test',
    S3_SECRET: 'secret',
    S3_REGION: 'us-east-1',
  })
  a = client(app)
  b = client(app)
  await a('auth/register', { name: 'Owner', password: '1234567890' })
  await b('auth/register', { name: 'Helper', password: '1234567890' })
})
after(() => app?.stop())
function records() {
  return readFileSync(app.env.DATA_DIR + '/deliveries', 'utf8')
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
}
test('public-only AI tags, translation cache and edit invalidation, polish', async () => {
  const data = { title: 'timer', body: 'use a clock' }
  const { id } = await a('posts', data)
  const hidden = await a('posts', { ...data, body: 'private words', private: true })
  await a('posts/' + hidden.id + '/translate', { lang: 'zh' }, 404)
  const p = 'posts/' + id
  for (let i = 0; i < 50 && !(await a(p)).tags.length; i++) await delay(100)
  assert.deepEqual((await a(p)).tags, ['计时', '工具', '设计'])
  for (let i = 0; i < 2; i++)
    assert.equal((await a(p + '/translate', { lang: 'zh' })).text, 'response timer\n\nuse a clock')
  assert.equal(records().filter((r) => r.model === 'timer\n\nuse a clock').length, 1)
  await a(p + '/edit', { body: 'revised' })
  await a(p + '/translate', { lang: 'zh' }, 429)
  assert.match((await b(p + '/translate', { lang: 'zh' })).text, /revised/)
  const writer = client(app)
  await writer('auth/register', { name: 'Writer', password: 'newtestpassword' })
  assert.equal((await writer('polish', { body: 'help' })).text, 'response help')
  assert.ok(!records().some((r) => r.model?.includes('private words')))
})
test('opt-in mail and public HTTPS webhook exclude private text, block local DNS; S3 readback', async () => {
  const settings = {
    ...(await a('settings')),
    tools: [],
    email: 'owner@example.org',
    webhook: 'https://hooks.example.org/a',
    alerts: ['comment'],
  }
  await a('settings', settings)
  const f = new FormData()
  f.append('payload', JSON.stringify({ title: 'closed group', body: 'private words', private: true }))
  f.append('files', new Blob([readFileSync('public/faces/1.jpg')]), 'notes.jpg')
  const { id } = await a('posts', f)
  const p = 'posts/' + id
  const file = 'preview/' + (await a(p)).files[0].id
  assert.equal(
    Buffer.from(await (await a.request(file)).arrayBuffer())
      .subarray(8, 12)
      .toString(),
    'WEBP',
  )
  await b(file, undefined, 404)
  await a(p + '/invite', { name: 'Helper' })
  await b(p + '/comment', { body: 'private words' })
  await delay(100)
  const first = records()
  assert.equal(first.filter((r) => r.mail).length, 1)
  assert.equal(first.find((r) => r.hook).address, '93.184.216.34')
  assert.ok(!JSON.stringify(first).includes('private words'))
  await a('settings', { ...settings, webhook: 'https://localhost/' }, 400)
  await a('settings', { webhook: '' })
  await b(p + '/comment', { body: 'private words 2' })
  await b(p + '/submit', { body: 'private words' })
  await delay(100)
  assert.equal(records().filter((r) => r.mail).length, 2)
  assert.equal(records().filter((r) => r.hook).length, 1)
})
test('GitHub sign-up, repeat sign-in, one-use state, account collision and PR snapshot', async () => {
  async function login(code = 'ok') {
    const g = client(app)
    const { url, completion } = await g('github', {})
    const state = new URL(url).searchParams.get('state')
    const path = 'github/callback?code=' + code + '&state=' + state
    const cookie = 'owq-flow=' + state
    assert.equal((await g.request(path, undefined, { cookie: '' })).status, 403)
    const r = await g.request(path, undefined, { cookie })
    assert.equal(r.status, 302)
    assert.equal(r.headers.get('location'), '/#github-ok=' + completion)
    assert.equal((await g.request(path, undefined, { cookie })).status, 403)
    const session = r.headers
      .getSetCookie()
      .find((v) => v.startsWith('owq='))
      .split(';')[0]
    return (path, data, status) => g(path, data, status, { cookie: session })
  }
  const first = await login(),
    next = await login()
  const me = (await first('home')).me
  assert.equal(me.login, 'octo')
  assert.equal((await next('home')).me.id, me.id)
  await next('unlink', {}, 409)
  const repo = 'owq/test'
  const data = { title: 'code', body: 'change this', tags: ['js'], repo }
  const maintainer = await login('second')
  const { id } = await maintainer('posts', { ...data, repo: '' })
  const p = 'posts/' + id
  await maintainer(p + '/edit', { repo })
  assert.equal((await maintainer(p)).project.id, 19)
  await maintainer(p + '/edit', { repo: 'owq/private', private: true }, 400)
  const hidden = await maintainer('posts', { ...data, private: true })
  await maintainer('posts/' + hidden.id + '/edit', { repo: 'owq/private' })
  assert.equal((await maintainer('posts/' + hidden.id)).project.private, true)
  const ordinary = await b(p + '/submit', { body: 'https://github.com/owq/test/pull/7' })
  assert.equal((await b('work/' + ordinary.id)).pr, null)
  await maintainer(p + '/edit', { repo: '' })
  assert.equal((await maintainer(p)).project, null)
  await maintainer(p + '/edit', { repo })
  assert.equal((await next('github/repos')).items[0].name, repo)
  assert.equal(
    (await next('github/issue?url=https://github.com/owq/test/issues/12')).title,
    'Sync title',
  )
  assert.equal((await next(p + '/my-prs')).items[0].number, 7)
  assert.equal((await next(p + '/fork', {})).url, 'https://github.com/octo/test')
  const work = await next(p + '/submit', { body: 'done https://github.com/owq/test/pull/7' })
  await maintainer(p + '/edit', { repo: '' }, 409)
  assert.ok((await maintainer(p)).repoLocked)
  const info = () => next('work/' + work.id)
  assert.equal((await info()).pr.files, 4)
  await next(p + '/sync', work)
  assert.equal((await info()).versions.length, 2)
  const body = JSON.stringify({ repository: { id: 19 }, check_run: { head_sha: 'b'.repeat(40) } })
  const hook = (key) =>
    fetch(app.url + '/hooks/github', {
      method: 'POST',
      body,
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'check_run',
        'x-hub-signature-256': 'sha256=' + createHmac('sha256', key).update(body).digest('hex'),
      },
    })
  assert.equal((await hook('invalid')).status, 401)
  assert.equal((await hook('hook-secret')).status, 202)
  assert.equal((await hook('hook-secret')).status, 202)
  for (let i = 0; i < 40 && (await info()).versions.length < 3; i++) await delay(100)
  assert.equal((await info()).pr.state, 'merged')
  assert.equal((await info()).versions.length, 3)
  const duplicate = await next(p + '/submit', { body: 'again', pr: 7 })
  await maintainer(p + '/accept', duplicate)
  const trust = (await next('users/' + me.id)).trust
  assert.equal(trust.parts.github, 20)
  assert.equal(trust.parts.merged, 12)
  assert.equal(trust.parts.accepted, 0)
  assert.equal((await maintainer('work/' + work.id)).pr.ci, 'success')
  const owner = client(app)
  const register = await owner.request('auth/register', { name: 'Coder', password: '1234567890' })
  const session = register.headers.get('set-cookie').split(';')[0]
  const flow = await owner('github', {})
  const state = new URL(flow.url).searchParams.get('state')
  await owner('github/callback?state=' + state + '&code=ok', undefined, 409, {
    cookie: session + '; owq-flow=' + state,
  })
})
test('GitHub same-tab return accepts only local page paths, including filters', async () => {
  const g = client(app)
  for (const returnTo of [
    '//example.org',
    '/\\example.org',
    '/api/home',
    'https://example.org',
    '/post/2#auth',
    '/../settings',
  ])
    await g('github', { returnTo }, 400)
  const path = '/explore?tag=C%2B%2B'
  const { url, completion } = await g('github', { returnTo: path })
  const state = new URL(url).searchParams.get('state')
  const r = await g.request('github/callback?code=ok&state=' + state)
  assert.equal(r.headers.get('location'), path + '#github-ok=' + completion)
})
test('R2 bucket URL, auto region SigV4 and private WebP readback', async (t) => {
  const service = await start(4078, {
    NODE_OPTIONS: '--import=./test/services.js',
    R2_ENDPOINT: 'https://test.r2.cloudflarestorage.com',
    R2_BUCKET: 'shots',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
  })
  t.after(service.stop)
  const user = client(service)
  await user('auth/register', { name: 'R2test', password: '1234567890' })
  await client(service)('auth/register', { name: 'Recipient', password: '1234567890' })
  const f = new FormData()
  f.append('payload', JSON.stringify({ title: 'image', body: 'demo', private: true }))
  f.append('files', new Blob([readFileSync('public/faces/1.jpg')]), 'notes.jpg')
  await user('messages/2', f)
  const path = 'preview/' + (await user('messages/2')).items[0].files[0].id
  await client(service)(path, undefined, 404)
  assert.equal(
    Buffer.from(await (await user.request(path)).arrayBuffer())
      .subarray(8, 12)
      .toString(),
    'WEBP',
  )
})

test('private alerts send only a generic subject and conversation URL and respect opt-out', async () => {
  const prefs = {
    ...(await a('settings')),
    tools: [],
    alerts: ['dm'],
    email: 'owner@example.org',
    webhook: 'https://hooks.example.org/a',
  }
  await a('settings', prefs)
  const offset = records().length
  await b('messages/1', { body: 'dm secret', links: ['https://private.example.org'] })
  await delay(160)
  const deliveries = records()
    .slice(offset)
    .filter((r) => r.mail || r.hook)
  assert.equal(deliveries.length, 2)
  const text = 'OwQ · 新私聊 / New private message\nhttp://localhost:4098/messages/2'
  assert.equal(deliveries.find((r) => r.mail).mail.text, text)
  assert.equal(deliveries.find((r) => r.hook).hook.content, text)
  assert.doesNotMatch(JSON.stringify(deliveries), /dm secret|private.example.org/)
  await a('settings', { ...prefs, alerts: [] })
  await b('messages/1', { body: 'another dm' })
  await delay(120)
  assert.equal(
    records()
      .slice(offset)
      .filter((r) => r.mail || r.hook).length,
    2,
  )
})
