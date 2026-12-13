import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { Wallet } from 'ethers'
import { ledger as start } from './ledger.js'
import { client } from './helpers.js'
const creds = (name) => ({ name, password: 'password' })
const post = { title: 'Test split', body: 'review', terms: 'delivery', mode: 'escrow', price: 10 }
test('isolated sandbox, split balance, dispute and reviewed credit, idempotent payout', async (t) => {
  const app = await start(4064)
  t.after(app.stop)
  const [a, b, c] = [client(app), client(app), client(app)]
  await a('auth/register', creds('buyer'))
  const { id: user } = await b('auth/register', creds('helper'))
  await c('auth/register', creds('partner'))
  const { id } = await a('posts', post),
    p = 'posts/' + id
  await b(p + '/invoice', {}, 403)
  await a(p + '/invoice', {})
  await a(p + '/simulate', {})
  const x = await b(p + '/submit', { body: 'part one' }),
    y = await c(p + '/submit', { body: 'part two' })
  await a(p + '/award', x, 409)
  await a(p + '/accept', x)
  await a(p + '/accept', y)
  await b(p + '/hold', {})
  await a(p + '/award', x, 409)
  await a(p + '/cancel', {}, 409)
  await a(p + '/close', {}, 409)
  const order = (await a(p)).order
  assert.equal(order.state, 'held')
  const cli = (...args) => execFileSync(process.execPath, args, { env: app.env })
  cli('server/moderate.js', 'breach', String(id), String(user), 'case-23')
  assert.equal((await b('users/' + user)).trust.parts.breach, -50)
  cli('server/review.js', order.id, 'case-23')
  await a(
    p + '/award',
    {
      awards: [
        { ...x, cents: 600 },
        { ...y, cents: 500 },
      ],
    },
    400,
  )
  const body = {
    awards: [
      { ...x, cents: 350 },
      { ...y, cents: 500 },
    ],
  }
  const responses = await Promise.all([a.request(p + '/award', body), a.request(p + '/award', body)])
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  const result = await b(p)
  assert.equal(result.order.state, 'paid')
  assert.deepEqual(
    result.order.payouts.map((r) => r.cents),
    [350, 500, 150],
  )
  assert.equal(result.order.id, undefined)
  assert.equal(result.order.refund, undefined)
  assert.equal(result.events[0].dest, undefined)
  assert.equal(result.order.payouts[1].tx, undefined)
  assert.equal((await b('users/' + user)).trust.parts.received, 8)
  assert.equal((await a('users/1')).trust.parts.paid, 11)
  await a(p + '/cancel', {}, 409)
  const other = 'posts/' + (await a('posts', post)).id
  await a(other + '/invoice', {})
  await a(other + '/simulate', {})
  await a(other + '/cancel', {})
  assert.equal((await a(other)).order.state, 'refunded')
  await a(other + '/cancel', {}, 409)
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
  const buyer = client(testnet)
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
  assert.ok((await buyer(path)).order.pending)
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
