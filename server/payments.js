import express from 'express'
import { createHmac } from 'node:crypto'
import { isAddress, parseUnits } from 'ethers'
import { z } from 'zod'
import { database, sandbox, env, equal, check, errors } from './common.js'
const { one, all, run, exec, atomic } = database('ledger-' + env.PAY_MODE)
const app = express(),
  coin = 'ETH-USDT'
app.disable('x-powered-by')
if (!sandbox) {
  check(
    env.TESTNET_CONFIRMED === 'yes' &&
      env.SHK_KEY &&
      env.SHK_BASIC &&
      /^https:\/\//.test(env.SHK_URL) &&
      /^https:\/\//.test(env.CALLBACK_BASE),
    'Configure isolated SHKeeper testnet',
  )
}
exec(`CREATE TABLE IF NOT EXISTS orders(
 id TEXT PRIMARY KEY, cents INTEGER NOT NULL, refund TEXT NOT NULL, address TEXT, amount TEXT,
 state TEXT NOT NULL, decision TEXT, dest TEXT, transfer TEXT UNIQUE, tx TEXT UNIQUE, task TEXT);
 CREATE TABLE IF NOT EXISTS entries(seq INTEGER PRIMARY KEY, id TEXT NOT NULL REFERENCES orders, state TEXT, at INTEGER, ref TEXT);
 CREATE TABLE IF NOT EXISTS receipts(tx TEXT PRIMARY KEY, id TEXT REFERENCES orders);`)
const get = (id) => one('select * from orders where id=?', id)
function record(id, state, ref = null) {
  run('update orders set state=? where id=?', state, id)
  run('insert into entries(id,state,at,ref) values(?,?,?,?)', id, state, Date.now(), ref)
}
function view(id) {
  const o = get(id)
  return o
    ? { ...o, entries: all('select state,at,ref from entries where id=? order by seq', id) }
    : null
}
function units(amount) {
  const s = String(amount)
  check(/^\d+(\.\d+)?$/.test(s))
  return parseUnits(s.replace(/(\.\d{6})0+$/, '$1'), 6)
}
async function provider(path, body, basic = false) {
  const headers = {
    'Content-Type': 'application/json',
    ...(basic
      ? { Authorization: 'Basic ' + Buffer.from(env.SHK_BASIC).toString('base64') }
      : { 'X-Shkeeper-Api-Key': env.SHK_KEY }),
  }
  try {
    const r = await fetch(env.SHK_URL + '/api/v1/' + coin + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (r.ok) return await r.json()
  } catch {}
  check(false, 'SHKeeper unavailable', 502)
}
// The public endpoint accepts only signed raw bytes. Never expose /internal.
app.post('/callback', express.raw({ type: 'application/json', limit: '128kb' }), async (req, res) => {
  check(!sandbox, 'Disabled', 404)
  const ts = req.get('X-Shkeeper-Timestamp'),
    sig = req.get('X-Shkeeper-Signature')
  check(
    Buffer.isBuffer(req.body) && /^\d+$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) <= 300,
    'Expired',
    401,
  )
  const expected = createHmac('sha256', env.SHK_KEY)
    .update(ts + '.')
    .update(req.body)
    .digest('hex')
  check(equal(sig, expected), 'Signature', 401)
  const p = JSON.parse(req.body.toString())
  check(p.crypto === coin && typeof p.external_id === 'string')
  if (p.external_id.startsWith('out-')) {
    const o = one('select * from orders where transfer=?', p.external_id)
    check(o && p.status === 'SUCCESS' && p.tx_hash && units(o.amount) === units(p.amount))
    const v = await provider('/payout/status?external_id=' + encodeURIComponent(o.transfer))
    check(
      v.external_id === o.transfer &&
        v.status === 'SUCCESS' &&
        v.crypto === coin &&
        v.txid === p.tx_hash &&
        v.destination.toLowerCase() === o.dest.toLowerCase() &&
        units(v.amount) === units(o.amount),
      'Check payout',
      409,
    )
    atomic(() => {
      const now = get(o.id)
      if (now.tx === v.txid) return
      check(now.state === 'sending', 'Check ledger', 409)
      run('update orders set tx=? where id=?', v.txid, o.id)
      record(o.id, o.decision === 'cancel' ? 'refunded' : 'paid', v.txid)
    })
  } else
    atomic(() => {
      const o = get(p.external_id)
      check(
        o?.address && o.address.toLowerCase() === p.addr?.toLowerCase() && p.fiat === 'USD',
        'Invoice mismatch',
        409,
      )
      const txs = p.transactions
      check(Array.isArray(txs) && txs.length > 0 && new Set(txs.map((t) => t.txid)).size === txs.length)
      let sum = 0n,
        fresh = false
      for (const t of txs) {
        check(t.crypto === coin && typeof t.txid === 'string' && t.txid && units(t.amount_crypto) > 0n)
        sum += units(t.amount_crypto)
        const existing = one('select id from receipts where tx=?', t.txid)
        if (existing) {
          check(existing.id === o.id)
          continue
        }
        fresh = true
        run('insert into receipts values(?,?)', t.txid, o.id)
      }
      if (!fresh) return
      const ref = txs.map((t) => t.txid).join(',')
      const exact =
        sum === units(o.amount) &&
        sum === units(p.balance_crypto) &&
        p.status === 'PAID' &&
        p.paid === true
      if (['waiting', 'partial'].includes(o.state)) {
        record(
          o.id,
          exact ? 'funded' : p.status === 'PARTIAL' && sum < units(o.amount) ? 'partial' : 'held',
          ref,
        )
      } else if (['cancelled', 'funded'].includes(o.state)) record(o.id, 'held', ref)
      else run('insert into entries(id,state,at,ref) values(?,?,?,?)', o.id, 'review', Date.now(), ref)
    })
  res.sendStatus(202)
})
app.use(
  '/internal',
  (req, res, next) => {
    check(equal(req.get('Authorization'), 'Bearer ' + env.PAY_SECRET), 'Forbidden', 403)
    next()
  },
  express.json(),
)
// The public statistics projection never returns addresses, transaction hashes or private notes.
app.post('/internal/statuses', (req, res) => {
  const ids = z.array(z.string().uuid()).max(500).parse(req.body.ids)
  res.json(
    all(
      `select id,state,exists(select 1 from entries e where e.id=o.id and ref='dispute') disputed,exists(select 1 from entries e where e.id=o.id and ref like 'resolved-%') resolved from orders o where id in (select value from json_each(?))`,
      JSON.stringify(ids),
    ),
  )
})
const wallet = z
  .string()
  .refine((s) => (sandbox ? /^sandbox-\d+$/.test(s) : isAddress(s) && !/^0x0{40}$/i.test(s)))
app.post('/internal/:id/:action', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id),
    a = req.params.action
  let o = get(id)
  if (a === 'invoice') {
    const { cents, refund } = z
      .object({ cents: z.number().int().positive().max(10000000), refund: wallet })
      .parse(req.body)
    if (!o) {
      atomic(() => {
        run("insert into orders(id,cents,refund,state) values(?,?,?,'creating')", id, cents, refund)
        record(id, 'creating')
      })
      o = get(id)
    }
    check(o.refund === refund && o.cents === cents)
    if (o.state === 'creating') {
      const amount = (cents / 100).toFixed(2)
      const result = sandbox
        ? { wallet: 'sandbox', amount, status: 'success' }
        : await provider('/payment_request', {
            external_id: id,
            fiat: 'USD',
            amount,
            callback_url: env.CALLBACK_BASE + '/callback',
          })
      check(
        result.status === 'success' &&
          units(result.amount) > 0n &&
          (sandbox || isAddress(result.wallet)),
        'Invalid invoice',
        502,
      )
      atomic(() => {
        if (get(id).state !== 'creating') return
        run('update orders set address=?,amount=? where id=?', result.wallet, String(result.amount), id)
        record(id, 'waiting')
      })
    }
  } else if (a === 'decide' && !o && req.body.decision === 'cancel') {
    const { cents, refund } = z
      .object({ cents: z.number().int().positive(), refund: wallet })
      .parse(req.body)
    atomic(() => {
      run(
        "insert into orders(id,cents,refund,state,decision,dest) values(?,?,?,'cancelled','cancel',?)",
        id,
        cents,
        refund,
        refund,
      )
      record(id, 'cancelled')
    })
  } else if (a !== 'read') {
    check(o, 'Order missing', 404)
    if (a === 'simulate') {
      check(sandbox && o.state === 'waiting', 'Cannot simulate', 409)
      atomic(() => record(id, 'funded', 'sandbox-in-' + id))
    } else if (a === 'hold') {
      check(o.state === 'funded', 'Cannot pause', 409)
      atomic(() => record(id, 'held', 'dispute'))
    } else if (a === 'decide') {
      const { decision } = z
        .object({ decision: z.string().regex(/^(cancel|accept-\d+)$/) })
        .parse(req.body)
      const dest = decision === 'cancel' ? o.refund : wallet.parse(req.body.dest)
      if (o.decision) check(o.decision === decision && o.dest === dest, 'Decision conflict', 409)
      else {
        const unfunded = decision === 'cancel' && ['creating', 'waiting'].includes(o.state)
        check(unfunded || o.state === 'funded', 'Order is not ready / 订单未就绪或已暂停', 409)
        const transfer = 'out-' + id
        atomic(() => {
          run('update orders set decision=?,dest=?,transfer=? where id=?', decision, dest, transfer, id)
          record(id, unfunded ? 'cancelled' : 'sending')
          if (!unfunded && sandbox) {
            run('update orders set tx=? where id=?', 'sandbox-' + transfer, id)
            record(id, decision === 'cancel' ? 'refunded' : 'paid', 'sandbox-' + transfer)
          }
        })
        // Persist the intent BEFORE dispatch. Never retry an ambiguous payout automatically.
        if (!unfunded && !sandbox) {
          const result = await provider(
            '/payout',
            {
              amount: o.amount,
              destination: dest,
              fee: '1',
              external_id: transfer,
              callback_url: env.CALLBACK_BASE + '/callback',
            },
            true,
          )
          check(result.task_id, 'Reconciliation required', 502)
          run('update orders set task=? where id=?', result.task_id, id)
        }
      }
    } else check(false)
  }
  res.json(view(id))
})
app.get('/health', (_, res) => res.json({ ok: true }))
app.use(errors)
app.listen(Number(env.PAY_PORT || 3901), env.PAY_HOST || '127.0.0.1', () =>
  console.log('Payment service', env.PAY_MODE),
)
