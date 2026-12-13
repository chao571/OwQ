import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { start } from './helpers.js'
import { parseHandoff, contextForAI } from '../src/handoff.js'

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
const post = { title: 'Index benchmarks', body: 'Measure corpus recall', mode: 'free', tags: ['RAG'] }
test('handoff parses only a leading block, preserving Markdown and repository scope', () => {
  const repo = 'test/project',
    pr = 'https://github.com/test/project/pull/42'
  for (const text of ['#42', pr, pr + '/files'])
    assert.deepEqual(parseHandoff(text, repo), { pr: 42, body: '' })
  assert.equal(parseHandoff(pr, 'other/project').pr, undefined)
  assert.deepEqual(
    parseHandoff(
      '```markdown\ntools：Codex、Cursor\nprompt: limit RAM\npr：#42\nlink: https://example.org\n\nRan **tests**\n```',
      repo,
    ),
    {
      tools: ['Codex', 'Cursor'],
      prompt: 'limit RAM',
      pr: 42,
      link: 'https://example.org',
      body: 'Ran **tests**',
    },
  )
  for (const text of ['```js\npr: #42\n```', 'Notes\n#42', 'link: javascript:void(0)', '42'])
    assert.deepEqual(parseHandoff(text, repo), { body: text })
  const ctx = contextForAI(
    {
      ...post,
      terms: 'p95',
      repo,
      files: [
        { event: null, name: 'request.pdf' },
        { event: 2, name: 'results.csv' },
        { event: 3, name: 'other.csv' },
      ],
    },
    { id: 2, body: 'previous work', pr: { number: 42, sha: '1234' } },
  )
  for (const s of [
    post.title,
    post.body,
    'p95',
    repo,
    'request.pdf',
    'results.csv',
    'previous work',
    pr,
    'prompt:',
  ])
    assert.ok(ctx.includes(s))
  assert.ok(!ctx.includes('other.csv'))
})
test('GitHub guest registration, repeat login, repository access, issue, personal PR and signed updates', async (t) => {
  const guest = client(),
    owner = await user('Maintainer')
  await guest('github/repos', undefined, 401)
  await guest('github', { returnTo: '//example.com' }, 400)
  async function login(call) {
    const flow = await call('github', { returnTo: '/mine' })
    const path = 'github/callback?code=ok&state=' + new URL(flow.url).searchParams.get('state')
    await client()(path, undefined, 403)
    assert.equal(await call(path, undefined, 302), '/mine#github-ok=' + flow.completion)
    await call(path, undefined, 403)
    return (await call('home')).me
  }
  const me = await login(guest)
  assert.equal(me.login, 'hubtest')
  assert.equal((await login(client())).id, me.id)
  await guest('unlink', {}, 409)
  const repos = await guest('github/repos')
  assert.deepEqual(repos.items[0], {
    id: 33,
    name: 'test/project',
    language: 'JavaScript',
    private: false,
    default_branch: 'main',
    stars: 6,
  })
  assert.deepEqual(await guest('github/repos'), repos)
  await guest('github/issue', { url: 'https://example.org/test/project/issues/8' }, 400)
  const issue = await guest('github/issue', { url: 'https://github.com/test/project/issues/8' })
  assert.equal(issue.title, 'Improve first paint')
  assert.equal(issue.body, 'Defer non-critical styles.')
  await guest('security/set-password', { next: 'test-unique-password' })
  await guest('unlink', {})
  await guest('github/repos', undefined, 403)
  const flow = await owner('github', {})
  await owner(
    'github/callback?code=ok&state=' + new URL(flow.url).searchParams.get('state'),
    undefined,
    302,
  )
  const path = 'posts/' + (await owner('posts', { ...post, ...issue })).id
  await owner('unlink', {})
  await login(guest)
  assert.deepEqual((await guest(path + '/my-prs')).items, [{ number: 42, title: 'Performance fix' }])
  await guest(path + '/submit', { body: 'See diff', pr: 42 })
  const { pr } = (await owner(path)).events.at(-1)
  assert.equal(pr.head.ref, 'fix/paint')
  assert.deepEqual([pr.changed_files, pr.additions, pr.deletions, pr.check.name], [3, 10, 2, 'lint'])
  const wait = await stream(t, owner, path)
  const body = JSON.stringify({ repository: { id: 33 }, number: 42 })
  const res = await fetch(server.url + '/hooks/github', {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      'x-github-event': 'pull_request',
      'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'signature').update(body).digest('hex'),
    },
  })
  assert.equal(res.status, 202)
  await wait('change')
  assert.equal((await owner(path)).events.at(-1).versions.length, 2)
})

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
  await a(path + '/delete', {})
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
  const path =
    'posts/' + (await a('posts', { ...post, mode: 'escrow', price: 30, terms: 'all checks' })).id
  await a(path + '/invoice', {})
  await a(path + '/edit', { price: 40, terms: 'other' }, 409)
  await a(path + '/simulate', {})
  await a(path + '/delete', {}, 409)
  await b(path + '/submit', { body: 'Working patch' })
  const id = (await a(path)).events.at(-1).id
  await b(path + '/edit', { id, body: 'All tests passed' })
  await a(path + '/accept', { id })
  await b(path + '/delete', { id }, 409)
})
test('multipart boundaries, replay, private WebP previews and original integrity', async () => {
  const a = await user('Files'),
    guest = client(),
    key = { 'Idempotency-Key': randomUUID() }
  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'white' } })
    .png()
    .toBuffer()
  const form = (data, files) => {
    const f = new FormData()
    f.append('payload', JSON.stringify(data))
    for (const [name, content] of files) f.append('files', new Blob([content]), name)
    return f
  }
  const data = { ...post, private: true }
  const mb = 1024 * 1024
  const files = [
    ['原图.png', png],
    ['model.bin', new Uint8Array(10 * mb)],
  ]
  const { id } = await a('posts', form(data, files), 200, key)
  assert.equal((await a('posts', form(data, files), 200, key)).id, id)
  await a('posts', form(data, [files[0]]), 409, key)
  const path = 'posts/' + id
  const record = await a(path)
  assert.equal(record.files[1].bytes, 10 * mb)
  const file = record.files[0]
  assert.equal(file.name, '原图.png')
  await guest('preview/' + file.id, undefined, 404)
  const preview = await a('preview/' + file.id)
  assert.equal(preview.headers.get('content-type'), 'image/webp')
  assert.equal((await sharp(await preview.arrayBuffer()).metadata()).format, 'webp')
  const download = await a('files/' + file.id)
  assert.match(download.headers.get('content-disposition'), /attachment/)
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), png)
  const contributor = await user('Artist')
  await a(path + '/invite', { name: 'Artist' })
  await contributor(
    path + '/submit',
    form({ body: 'Measured' }, [
      ['screenshot', png],
      ['fake.png', 'plain text'],
    ]),
  )
  const result = await a(path)
  const work = result.events.at(-1)
  const previews = result.files.filter((f) => f.event === work.id)
  assert.deepEqual(
    previews.map((f) => f.preview),
    [1, 0],
  )
  await contributor(path + '/delete', { id: work.id })
  await a('preview/' + previews[0].id, undefined, 404)
  await a('posts', form(data, [['a', new Uint8Array(10 * mb + 1)]]), 413)
  await a('posts', form(data, [files[1], files[1], ['extra', new Uint8Array(5 * mb + 1)]]), 413)
  await a('posts', form(data, [files[0]]), 403, { 'X-OWQ': '0' })
})

test('batch listing matches detail, deduplicates multipart and legacy bytes and handles edited work', async () => {
  const owner = await user('ProjectionOwner')
  const contributor = await user('ProjectionWriter')
  const id = (await owner('posts', { ...post, title: 'Review index projection' })).id
  const path = 'posts/' + id
  await contributor(path + '/save', {})
  await contributor(path + '/comment', { body: 'What about multilingual support?' })
  const input = { body: 'Updated stemming' }
  const form = new FormData()
  form.set('payload', JSON.stringify(input))
  form.append('files', new Blob(['patch']), 'patch.txt')
  await contributor(path + '/submit', form)
  const legacy = { ...input, file: { name: 'diff.txt', data: btoa('patch') } }
  await contributor(path + '/submit', legacy, 409)
  const event = (await owner(path)).events.at(-1)
  await contributor(path + '/edit', { id: event.id, body: 'Expanded search' })
  await contributor(path + '/submit', { ...legacy, body: 'Expanded search' }, 409)
  await owner(path + '/accept', { id: event.id })
  const [summary] = (await contributor('posts?scope=saved')).items
  const full = await contributor(path)
  for (const key of ['owner', 'people', 'comments', 'recognized', 'saved', 'tags', 'awards', 'prs'])
    assert.deepEqual(summary[key], full[key])
  assert.deepEqual(
    [summary.people.length, summary.comments, summary.recognized, summary.saved],
    [1, 1, 1, true],
  )
  for (const key of ['orderId', 'refund', 'decision', 'payMode']) assert.ok(!(key in summary))
  assert.equal((await owner('posts?scope=saved')).items.length, 0)
})
