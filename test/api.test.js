import { execFileSync } from 'node:child_process'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomUUID, randomBytes } from 'node:crypto'
import { Wallet } from 'ethers'
import { start } from './helpers.js'
let app
before(async () => {
  app = await start(4060, {
    AI_KEY: 'test',
    AI_BASE: 'https://ai.test/v1',
    GH_CLIENT: 'fake',
    GH_SECRET: 'test',
    GH_TOKEN_KEY: randomBytes(32).toString('hex'),
    ORIGIN: 'http://127.0.0.1:4060',
  })
})
after(async () => app?.stop())
function user(server = () => app) {
  let cookie = ''
  return async (path, body, status = 200) => {
    const headers = { cookie, 'x-owq': '1', 'Content-Type': 'application/json' }
    const r = await fetch(server().url + '/api/' + path, {
      headers,
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      redirect: 'manual',
    })
    const data = await r.text()
    assert.equal(r.status, status, path + ' ' + data.slice(0, 300))
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    if (status === 302) return r.headers.get('location')
    return r.headers.get('content-type')?.includes('json') ? JSON.parse(data) : data
  }
}
const alice = user(),
  bob = user(),
  guest = user()
const creds = (name) => ({ name, password: 'correct-horse-battery' })
const post = { title: 'Test request', body: 'Build this', mode: 'free', tags: ['tag'] }
test('authentication, CSRF and invalid URL', async () => {
  await alice('auth/register', creds('Alice'))
  await bob('auth/register', creds('Bob'))
  await bob('auth/logout', {})
  await bob('auth/login', { ...creds('Bob'), password: 'wrong-password' }, 401)
  await bob('auth/login', creds('Bob'))
  await guest('posts', post, 401)
  assert.equal((await fetch(app.url + '/api/auth/demo', { method: 'POST', body: '{}' })).status, 403)
  await alice('posts', { ...post, link: 'javascript:alert(1)' }, 400)
})
test('private request and attachment permissions across list, notifications and profiles', async () => {
  const { id } = await alice('posts', {
    ...post,
    private: true,
    file: { name: 'data.txt', data: btoa('private') },
  })
  const path = 'posts/' + id
  const file = 'files/' + (await alice(path)).files[0].id
  await bob(path, undefined, 404)
  await guest(file, undefined, 404)
  await alice(path + '/assist', { action: 'plan' }, 403)
  assert.equal((await guest('posts')).items.length, 0)
  await alice(path + '/invite', { name: 'Bob' })
  assert.equal((await bob('posts?scope=mine')).items.length, 1)
  assert.equal(await bob(file), 'private')
  await bob(path + '/submit', { body: 'solution' })
  assert.equal((await guest('users/2')).count, 0)
  assert.equal((await guest('home')).recent.length, 0)
  assert.equal((await alice('home')).inbox.length, 1)
})
test('all three paths, non-exclusive participation, duplicate clicks and reward records', async () => {
  for (const mode of ['free', 'direct', 'escrow']) {
    const { id } = await alice('posts', { ...post, mode, price: mode === 'free' ? 0 : 10 })
    const path = 'posts/' + id
    await bob(path + '/save', {})
    await bob(path + '/join', {})
    await bob(path + '/join', {}, 409)
    await bob(path + '/comment', { body: 'question' })
    await alice(path + '/submit', { body: 'self' }, 403)
    await bob(path + '/submit', { body: 'first' })
    await bob(path + '/submit', { body: 'revised' })
    const p = await alice(path),
      answer = { id: p.events.at(-1).id }
    assert.equal(p.people.length, 1)
    await bob(path + '/accept', answer, 403)
    if (mode === 'escrow') {
      await alice(path + '/accept', answer, 409)
      await alice(path + '/invoice', {})
      await bob(path + '/simulate', {}, 403)
      await alice(path + '/simulate', {})
      await alice(path + '/simulate', {}, 409)
    }
    await alice(path + '/accept', answer)
    await alice(path + '/accept', answer, 409)
    await alice(path + '/cancel', {}, 409)
    const done = await bob(path)
    assert.equal(done.accepted, answer.id)
    if (mode === 'escrow') {
      assert.equal(done.order.state, 'paid')
      assert.equal(done.order.entries.filter((e) => e.state === 'paid').length, 1)
      assert.equal(done.order.refund, undefined)
    }
  }
  assert.equal((await bob('users/2')).accepted, 3)
  assert.equal((await bob('posts?scope=saved&sort=match')).items.length, 3)
})
test('dispute freezes settlement and refund, cancellation refunds only once', async () => {
  for (const action of ['hold', 'refund', 'void']) {
    const { id } = await alice('posts', { ...post, mode: 'escrow', price: 25 })
    const path = 'posts/' + id
    if (action === 'void') {
      await alice(path + '/cancel', {})
      assert.equal((await alice(path)).order.state, 'cancelled')
      continue
    }
    await alice(path + '/invoice', {})
    await alice(path + '/simulate', {})
    if (action === 'hold') {
      await bob(path + '/hold', {}, 403)
      await bob(path + '/submit', { body: 'result' })
      await bob(path + '/hold', {})
      await alice(path + '/cancel', {}, 409)
      await alice(
        path + '/accept',
        { id: (await alice(path)).events.find((e) => e.kind === 'submit').id },
        409,
      )
      const order = (await alice(path)).order
      assert.equal(order.state, 'held')
      execFileSync(process.execPath, ['server/review.js', order.id, 'case-01'], { env: app.env })
      assert.equal((await alice(path)).order.state, 'funded')
      await alice(path + '/cancel', {})
    } else {
      await alice(path + '/cancel', {})
      await alice(path + '/cancel', {}, 409)
      assert.equal((await alice(path)).order.state, 'refunded')
    }
  }
})
test('GitHub OAuth state, repository, fork, PR ownership and checks with test provider', async () => {
  const { url } = await alice('github', {})
  const state = new URL(url).searchParams.get('state')
  const cb = 'github/callback?code=ok&state=' + state
  await bob(cb, undefined, 403)
  await alice(cb, undefined, 302)
  await alice(cb, undefined, 403)
  const { id } = await alice('posts', { ...post, repo: 'test/project' })
  assert.equal((await alice('posts/' + id)).project.stars, 6)
  await alice('unlink', {})
  const second = await bob('github', {})
  await bob(
    'github/callback?code=ok&state=' + new URL(second.url).searchParams.get('state'),
    undefined,
    302,
  )
  const path = 'posts/' + id
  await bob(path + '/fork', {})
  await bob(path + '/submit', { body: 'PR', pr: 41 }, 400)
  await bob(path + '/submit', { body: 'PR', pr: 42 })
  const e = (await alice(path)).events.at(-1)
  assert.equal(e.pr.ci, 'success')
  await bob(path + '/sync', { id: e.id })
})
test('testnet adapter verifies wallet signatures, HMAC, timestamps, replay, amount, destination and outgoing tx', async (t) => {
  const testnet = await start(4070, {
    PAY_MODE: 'shkeeper-test',
    ORIGIN: 'https://owq.test',
    TESTNET_CONFIRMED: 'yes',
    SHK_KEY: randomUUID(),
    SHK_BASIC: 'test:pass',
    SHK_URL: 'https://shkeeper.test',
    CALLBACK_BASE: 'https://pay.test',
  })
  t.after(testnet.stop)
  const buyer = user(() => testnet)
  await buyer('auth/register', creds('Buyer'))
  const { message } = await buyer('challenge', {})
  const wallet = Wallet.createRandom()
  const proof = { address: wallet.address, signature: await wallet.signMessage(message) }
  await buyer('wallet', { ...proof, address: Wallet.createRandom().address }, 400)
  await buyer('wallet', proof)
  await buyer('wallet', proof, 400)
  const { id } = await buyer('posts', { ...post, mode: 'escrow', price: 10 })
  const path = 'posts/' + id
  await buyer(path + '/invoice', {})
  const { order } = await buyer(path)
  assert.equal(order.refund, proof.address)
  const callback = async (payload, secret = testnet.env.SHK_KEY, ts = Math.floor(Date.now() / 1000)) => {
    const body = JSON.stringify(payload)
    const sig = createHmac('sha256', secret)
      .update(ts + '.' + body)
      .digest('hex')
    return (
      await fetch(testnet.env.PAY_URL + '/callback', {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-shkeeper-timestamp': String(ts),
          'x-shkeeper-signature': sig,
        },
      })
    ).status
  }
  const crypto = 'ETH-USDT',
    payment = {
      external_id: order.id,
      crypto,
      addr: order.address,
      fiat: 'USD',
      status: 'PAID',
      paid: true,
      balance_crypto: '10',
      transactions: [{ txid: 'deposit-tx', crypto, amount_crypto: '10.00000000' }],
    }
  assert.equal(await callback(payment, 'bad'), 401)
  assert.equal(await callback(payment, undefined, 1), 401)
  assert.equal(await callback({ ...payment, addr: 'wrong' }), 409)
  assert.equal(await callback(payment), 202)
  assert.equal(await callback(payment), 202)
  assert.equal((await buyer(path)).order.entries.filter((e) => e.state === 'funded').length, 1)
  await buyer(path + '/cancel', {})
  assert.equal((await buyer(path)).order.state, 'sending')
  const payout = {
    external_id: 'out-' + order.id,
    crypto,
    status: 'SUCCESS',
    tx_hash: 'payout-tx',
    amount: '10.0000',
  }
  assert.equal(await callback({ ...payout, tx_hash: 'unknown' }), 409)
  assert.equal(await callback(payout), 202)
  assert.equal(await callback(payout), 202)
  assert.equal((await buyer(path)).order.state, 'refunded')
})

test('AI is explicit, cached and rate limited', async () => {
  const { id } = await alice('posts', post)
  const path = 'posts/' + id + '/assist'
  assert.deepEqual(await alice(path, { action: 'plan' }), { value: 'Plan' })
  assert.deepEqual(await alice(path, { action: 'plan' }), { value: 'Plan' })
  await alice(path, { action: 'review' }, 429)
})
test('concurrent escrow decisions cannot produce two transfers', async () => {
  const { id } = await alice('posts', { ...post, mode: 'escrow', price: 15 })
  const path = 'posts/' + id
  await alice(path + '/invoice', {})
  await alice(path + '/simulate', {})
  await bob(path + '/submit', { body: 'deliver' })
  const submission = (await alice(path)).events.at(-1)
  await Promise.allSettled([alice(path + '/accept', { id: submission.id }), alice(path + '/cancel', {})])
  const closed = await alice(path)
  assert.equal(closed.order.entries.filter((e) => e.state === 'sending').length, 1)
  assert.equal(closed.order.state, closed.state === 'done' ? 'paid' : 'refunded')
  assert.equal(closed.events.filter((e) => ['accept', 'cancel'].includes(e.kind)).length, 1)
})
