import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID, createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { Wallet } from 'ethers'
import { start } from './helpers.js'

function client(app) {
  let cookie = ''
  return async (path, body, status = 200, extra = {}) => {
    const r = await fetch(app.url + '/api/' + path, {
      headers: { cookie, ...extra, 'x-owq': '1', 'content-type': 'application/json' },
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    })
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    const s = await r.text()
    assert.equal(r.status, status, path + ' ' + s.slice(0, 140))
    return r.headers.get('content-type')?.includes('json') ? JSON.parse(s) : s
  }
}
const creds = (name) => ({ name, password: 'test-password-only' })
const post = { title: 'Searchable', body: 'Community project', mode: 'free' }
const file = (name) => ({ name, data: btoa(name) })
let site, a, b, c, guest
before(async () => {
  site = await start(4130)
  ;[a, b, c, guest] = Array.from({ length: 4 }, () => client(site))
  for (const [u, name] of [
    [a, 'Publisher'],
    [b, 'Author'],
    [c, 'Other'],
  ])
    await u('auth/register', creds(name))
})
after(async () => site?.stop())
test('multiple rewards conserve cents, reject conflicts and restrict transaction references', async () => {
  const { id } = await a('posts', { ...post, mode: 'escrow', price: 12 })
  const path = 'posts/' + id
  await a(path + '/invoice', {})
  await a(path + '/simulate', {})
  await b(path + '/submit', { body: 'a result' })
  await c(path + '/submit', { body: 'a different result' })
  const [x, y] = (await a(path)).events.slice(-2).map((e) => e.id)
  const awards = [
    { id: x, cents: 305 },
    { id: y, cents: 612 },
  ]
  await a(path + '/accept', { id: x })
  await a(path + '/award', { awards }, 409)
  await a(path + '/accept', { id: y })
  await c(path + '/award', { awards }, 403)
  for (const bad of [[], [awards[0], awards[0]], [{ id: x, cents: 1201 }], [{ id: x, cents: 0.5 }]])
    await a(path + '/award', { awards: bad }, 400)
  await a(path + '/award', { awards: awards.toReversed() })
  await a(path + '/award', { awards }, 409)
  await a(path + '/cancel', {}, 409)
  const detail = await guest(path)
  assert.deepEqual(detail.awards, awards)
  const notes = (await b('home')).inbox
  assert.equal(notes.find((e) => e.kind === 'award' && e.result === x).cents, 305)
  assert.equal(notes.find((e) => e.kind === 'accept' && e.result === y).recipient, 3)
  assert.equal(detail.order.state, 'paid')
  assert.deepEqual(
    detail.order.payouts.map((x) => x.cents),
    [305, 612, 283],
  )
  assert.ok(!JSON.stringify(detail).includes('sandbox-'))
  assert.equal((await b(path)).order.payouts.filter((p) => p.tx).length, 1)
  assert.equal((await guest('users/3')).trust.received, 1)
  const { funds } = await guest('transparency')
  assert.equal(funds.paid, 9.17)
  assert.equal(funds.refunded, 2.83)
  const verification = await guest('transparency/orders')
  assert.equal(verification.items[0].returnedCents, 283)
  assert.equal(verification.items[0].cents - verification.items[0].returnedCents, 917)
  assert.ok(!JSON.stringify(verification).includes('sandbox-'))
  await a(path + '/close', {})
})
test('literal multilingual search, stage provenance, multi-file integrity and visibility of references', async () => {
  const { id } = await a('posts', { ...post, title: 'Ｃａｆé 中文检索' })
  const path = 'posts/' + id
  const data = {
    body: 'First draft',
    stage: 'step',
    files: [file('a.txt'), file('b.txt')],
    knowledge: { method: '筛选验证', tools: ['Pandas'], prompt: 'Example-workflow' },
  }
  await b(path + '/submit', data)
  await b(path + '/submit', { ...data, files: data.files.toReversed() }, 409)
  await b(path + '/submit', { ...data, files: [file('..')] }, 400)
  await b(path + '/submit', { ...data, files: Array(9).fill(file('x')) }, 400)
  const detail = await a(path)
  const event = detail.events.at(-1).id
  assert.equal(detail.files.length, 2)
  for (const f of detail.files) {
    assert.match(f.digest, /^[a-f0-9]{64}$/)
    assert.equal(await guest('files/' + f.id), f.name)
  }
  const search = (q) => guest('posts?q=' + encodeURIComponent(q))
  for (const q of ['café 检索 pandas', '验证', 'Example-workflow', '中文检索'])
    assert.equal((await search(q)).items[0].id, id)
  assert.equal((await search('" OR *')).items.length, 0)
  const works = await guest('gallery?knowledge=1&stage=step&q=PANDAS')
  assert.equal(works.items[0].id, event)
  const second = await a('posts', { ...post, private: true })
  await a('posts/' + second.id + '/invite', { name: 'Other' })
  const hidden = 'posts/' + second.id
  await c(hidden + '/submit', {
    body: 'private result',
    sources: [event],
    knowledge: { lessons: 'secret-keyword' },
  })
  const secret = (await c(hidden)).events.at(-1)
  assert.equal(secret.sources[0].id, event)
  assert.equal((await guest('work/' + event)).derived.length, 0)
  await b(path + '/submit', { body: 'new branch', sources: [secret.id] }, 400)
  assert.equal((await search('secret-keyword')).items.length, 0)
  assert.equal((await c('posts?scope=mine&q=secret-keyword')).items.length, 1)
  await a(hidden + '/remove', { id: 3 })
  assert.equal((await c('posts?scope=mine&q=secret-keyword')).items.length, 0)
  const { report } = await a(path + '/report', { id: event, reason: 'sensitive' })
  const review = (action) =>
    execFileSync(process.execPath, ['server/moderate.js', action, String(report)], { env: site.env })
  review('redact')
  assert.equal((await search('pandas')).items.length, 0)
  assert.ok(!JSON.stringify(await guest(path)).includes('Pandas'))
  await c('security/appeal', { report, reason: 'incorrect' }, 404)
  await b('security/appeal', { report, reason: 'incorrect' })
  await b('security/appeal', { report, reason: 'incorrect' }, 409)
  review('restore')
  assert.equal((await b('security/moderation')).decisions[0].appeal, 'restored')
  assert.equal((await search('pandas')).items.length, 1)
})
test('recovery codes rotate, are consumed once and revoke existing sessions', async () => {
  const old = client(site),
    other = client(site)
  await old('auth/register', creds('Recovery'))
  const orig = await old('security/recovery', creds('Recovery'))
  const { code } = await old('security/recovery', creds('Recovery'))
  const reset = { name: 'Recovery', code, next: 'new-test-password' }
  await other('auth/recover', { ...reset, ...orig }, 401)
  await other('auth/recover', reset)
  await other('auth/recover', reset, 401)
  assert.equal((await old('home')).me, null)
  await old('auth/login', creds('Recovery'), 401)
  await old('auth/login', { name: 'Recovery', password: reset.next })
})
test('public indexes and cached metadata remove hidden objects and inactive profiles', async () => {
  const { id } = await a('posts', { ...post, title: 'Index verification' })
  const url = site.url + '/en/post/' + id
  const r = await fetch(url)
  const html = await r.text()
  assert.match(html, /twitter:image/)
  assert.match(html, /hreflang="x-default"/)
  assert.equal(
    (
      await fetch(url, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'max-age=0', 'If-None-Match': r.headers.get('etag') },
      })
    ).status,
    304,
  )
  const before = await guest('transparency')
  const { report } = await b('posts/' + id + '/report', { reason: 'review this' })
  execFileSync(process.execPath, ['server/moderate.js', 'redact', String(report)], { env: site.env })
  assert.equal((await guest('transparency')).posts, before.posts - 1)
  assert.equal((await fetch(url)).status, 404)
  const sitemap = await (await fetch(site.url + '/sitemap.xml')).text()
  assert.ok(!sitemap.includes('/post/' + id + '</loc>'))
  assert.ok(!sitemap.includes('/user/4</loc>'))
  assert.match(sitemap, /xhtml:link/)
})
test('Clef typed decisions, public-only automation, token accounting, single-flight and daily cap', async (t) => {
  const svc = await start(4140, {
    DECISION_PROVIDER: 'clef',
    CF_ACCOUNT_ID: 'a'.repeat(32),
    DECISION_KEY: 'mock-clef',
    DECISION_INPUT_USD_PER_M: '0.038',
    DECISION_OUTPUT_USD_PER_M: '0',
    AI_BASE: 'https://ai.test/v1',
    AI_KEY: 'fake',
    AI_DAILY_LIMIT: '1',
    AI_INPUT_USD_PER_M: '1',
    AI_OUTPUT_USD_PER_M: '2',
  })
  t.after(svc.stop)
  const account = client(svc),
    other = client(svc)
  await account('auth/register', creds('Model'))
  await other('auth/register', creds('Reader'))
  await account('posts', { ...post, private: true, title: 'Never transmit' })
  await account('posts', { ...post, tags: ['Explicit'] })
  const { id } = await account('posts', { ...post, title: 'Classify me' })
  const path = 'posts/' + id
  for (let i = 0; i < 35 && !(await account(path)).tags.length; i++) await sleep(150)
  assert.deepEqual((await account(path)).tags, ['Development'])
  await Promise.all([account, other].map((fn) => fn(path + '/assist', { action: 'plan' })))
  await other(path + '/assist', { action: 'plan' })
  await account(path + '/assist', { action: 'review' }, 429)
  const { usage } = await account('transparency')
  assert.deepEqual(
    usage.map((x) => [x.tier, x.calls, x.hits, x.input, x.output, x.estimatedUSD]),
    [
      ['AI', 1, 2, 100, 25, 0.00015],
      ['DECISION', 1, 0, 200, 0, 0.0000076],
    ],
  )
})

test('test-chain installments, mismatching receipt, deferred payout and read-only reconciliation', async (t) => {
  const app = await start(4150, {
    PAY_MODE: 'shkeeper-test',
    ORIGIN: 'https://owq.test',
    TESTNET_CONFIRMED: 'yes',
    SHK_KEY: randomUUID(),
    SHK_BASIC: 'test:pass',
    SHK_URL: 'https://shkeeper.test',
    CALLBACK_BASE: 'https://pay.test',
    TEST_SPLIT: 'yes',
    TEST_DISCONNECT: 'yes',
  })
  t.after(app.stop)
  const buyer = client(app),
    seller = client(app)
  for (const [user, name] of [
    [buyer, 'Buyer'],
    [seller, 'Seller'],
  ]) {
    await user('auth/register', creds(name))
    const { message } = await user('challenge', {})
    const wallet = Wallet.createRandom()
    await user('wallet', { address: wallet.address, signature: await wallet.signMessage(message) })
  }
  const callback = async (order, txid, amount, total, partial = false) => {
    const crypto = 'ETH-USDT',
      ts = String(Math.floor(Date.now() / 1000))
    const body = JSON.stringify({
      crypto,
      addr: order.address,
      external_id: order.id,
      fiat: 'USD',
      balance_crypto: total,
      status: partial ? 'PARTIAL' : 'PAID',
      paid: !partial,
      transactions: [{ txid, crypto, amount_crypto: amount }],
    })
    const sig = createHmac('sha256', app.env.SHK_KEY)
      .update(ts + '.' + body)
      .digest('hex')
    return (
      await fetch(app.env.PAY_URL + '/callback', {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-shkeeper-timestamp': ts,
          'x-shkeeper-signature': sig,
        },
      })
    ).status
  }
  const invoice = async () => {
    const { id } = await buyer('posts', { ...post, price: 10, mode: 'escrow' })
    const path = 'posts/' + id
    await buyer(path + '/invoice', {})
    return { path, order: (await buyer(path)).order }
  }
  const { order, path } = await invoice()
  assert.equal(await callback(order, 'deposit-1', '4', '4', true), 202)
  assert.equal((await buyer(path)).order.state, 'partial')
  await buyer(path + '/cancel', {}, 409)
  assert.equal(await callback(order, 'DEPOSIT-1', '10', '10'), 409)
  assert.equal(await callback(order, 'deposit-2', '6', '10'), 202)
  assert.equal((await buyer(path)).order.state, 'funded')
  await seller(path + '/submit', { body: 'version' })
  const event = (await buyer(path)).events.at(-1).id
  await buyer(path + '/accept', { id: event })
  await buyer(path + '/award', { awards: [{ id: event, cents: 701 }] }, 502)
  assert.ok((await buyer(path)).pending)
  await buyer(path + '/retry', {}, 409)
  await buyer(path + '/cancel', {}, 409)
  await buyer(path + '/reconcile', {})
  await buyer(path + '/retry', {})
  assert.equal((await buyer(path)).order.payouts.filter((p) => p.confirmed).length, 1)
  assert.equal((await buyer(path)).order.state, 'sending')
  await seller(path + '/reconcile', {}, 403)
  await buyer(path + '/reconcile', {})
  await buyer(path + '/reconcile', {}, 409)
  const final = (await buyer(path)).order
  assert.equal(final.state, 'paid')
  assert.deepEqual(
    final.payouts.map((p) => p.cents),
    [701, 299],
  )
  assert.ok(final.payouts.every((p) => p.confirmed))
  const next = await invoice()
  assert.equal(await callback(next.order, 'deposit-2', '6', '6', true), 409)
  assert.equal(await callback(next.order, 'third', '5', '5', true), 202)
  assert.equal(await callback(next.order, 'fourth', '10', '10'), 202)
  assert.equal((await buyer(next.path)).order.state, 'held')
  await buyer(next.path + '/cancel', {}, 409)
})
test('repeat migrations preserve split amounts, references and database integrity', () => {
  const command = "import {migrate,indexContent} from './server/store.js';migrate();indexContent()"
  for (let n = 0; n < 2; n++)
    execFileSync(process.execPath, ['--input-type=module', '-e', command], { env: site.env })
  const db = new DatabaseSync(site.env.DATA_DIR + '/owq.sqlite')
  try {
    assert.equal(db.prepare('select sum(cents) n from awards').get().n, 917)
    assert.equal(db.prepare('select count(*) n from sources').get().n, 1)
    assert.deepEqual(db.prepare('pragma foreign_key_check').all(), [])
    assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok')
  } finally {
    db.close()
  }
})

test('concurrent publish retries, normalized comments, ranking and idempotency conflicts', async () => {
  const header = { 'Idempotency-Key': randomUUID() }
  const data = { ...post, title: 'Typed language', tags: ['TypeScript'] }
  const [p, copy] = await Promise.all([a('posts', data, 200, header), a('posts', data, 200, header)])
  assert.equal(p.id, copy.id)
  await a('posts', post, 409, header)
  const path = 'posts/' + p.id
  await c(path + '/comment', { body: 'test message' })
  await c(path + '/comment', { body: 'TEST    message' }, 409)
  assert.ok((await guest('posts?sort=hot')).items.some((x) => x.id === p.id))
  assert.equal((await c('posts?sort=match')).items[0].id, p.id)
  await guest('posts?q=%00', undefined, 400)
})

test('object storage integrity failures do not return substituted bytes', async (t) => {
  const svc = await start(4160, {
    S3_BUCKET_URL: 'https://bucket.test',
    S3_KEY: 'test',
    S3_SECRET: 'fake',
    S3_REGION: 'auto',
    TEST_CORRUPT: 'yes',
  })
  t.after(svc.stop)
  const owner = client(svc)
  await owner('auth/register', creds('Storage'))
  const { id } = await owner('posts', { ...post, files: [file('one'), file('two')] })
  const { files } = await owner('posts/' + id)
  for (const f of files) await owner('files/' + f.id, undefined, 502)
})
