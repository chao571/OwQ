import { signalLedger } from './pay-notify.js'
import { awards } from './allocation.js'
import { formatUnits } from 'ethers'
import express from 'express'
import { createHmac } from 'node:crypto'
import { isAddress, parseUnits } from 'ethers'
import { z } from 'zod'
import { database, sandbox, env, equal, check, errors } from './common.js'
const { one, all, run, exec, atomic, close } = database('ledger-' + env.PAY_MODE)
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
atomic(() => {
  if (!all('pragma table_info(receipts)').some((c) => c.name === 'units'))
    exec('alter table receipts add column units text')
  exec(`create index if not exists by_order on entries(id,seq);
 create index if not exists receipt_case on receipts(tx collate nocase);create index if not exists receipt_order on receipts(id);
 create table if not exists payouts(transfer text primary key,id text not null references orders,event integer,cents integer not null,dest text not null,amount text not null,tx text unique,task text,started integer);
 create index if not exists payout_tx on payouts(tx collate nocase);
 create index if not exists payment_order on payouts(id);
 insert or ignore into payouts(transfer,id,event,cents,dest,amount,tx,task,started)
 select transfer,id,case when decision!='cancel' then cast(substr(decision,8) as integer) end,cents,dest,amount,tx,task,1 from orders where transfer is not null and amount is not null and state in ('sending','paid','refunded') and decision not like 'split-%';`)
})
const payouts = (id) => all('select * from payouts where id=? order by rowid', id)
const get = (id) => one('select * from orders where id=?', id)
function record(id, state, ref = null) {
  run('update orders set state=? where id=?', state, id)
  run('insert into entries(id,state,at,ref) values(?,?,?,?)', id, state, Date.now(), ref)
}
function view(id) {
  const o = get(id)
  return o
    ? {
        ...o,
        mode: env.PAY_MODE,
        payouts: payouts(id),
        entries: all('select state,at,ref from entries where id=? order by seq', id),
      }
    : null
}
function units(amount) {
  const s = String(amount)
  check(/^\d{1,18}(\.\d{1,6}0{0,12})?$/.test(s))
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
// Confirm using a separate gateway read. Both callbacks and recovery use this path.
async function confirm(item, expectedTx) {
  const v = await provider('/payout/status?external_id=' + encodeURIComponent(item.transfer))
  check(
    v.external_id === item.transfer &&
      v.status === 'SUCCESS' &&
      v.crypto === coin &&
      typeof v.txid === 'string' &&
      v.txid.length > 0 &&
      v.txid.length <= 200 &&
      (!expectedTx || expectedTx === v.txid) &&
      typeof v.destination === 'string' &&
      v.destination.toLowerCase() === item.dest.toLowerCase() &&
      units(v.amount) === units(item.amount),
    'Check payout',
    409,
  )
  atomic(() => {
    const current = one('select * from payouts where transfer=?', item.transfer)
    if (current.tx === v.txid) return
    check(
      !current.tx &&
        get(item.id).state === 'sending' &&
        !one('select 1 from payouts where tx=? collate nocase', v.txid),
      'Check ledger',
      409,
    )
    finish(item, v.txid)
  })
}
function finish(item, tx) {
  run('update payouts set tx=? where transfer=?', tx, item.transfer)
  const rows = payouts(item.id)
  if (rows.every((r) => r.tx)) {
    if (rows.length === 1) run('update orders set tx=? where id=?', tx, item.id)
    record(item.id, get(item.id).decision === 'cancel' ? 'refunded' : 'paid', tx)
  } else run("insert into entries(id,state,at,ref) values(?,'sending',?,?)", item.id, Date.now(), tx)
}
function prepare(o, decision, destinations) {
  const parts = awards(decision, o.cents)
  check(parts.length === destinations.length)
  const balance = o.cents - parts.reduce((n, p) => n + p.cents, 0)
  if (balance) parts.push({ id: null, cents: balance })
  const total = units(o.amount)
  let remaining = total
  return parts.map(({ id, cents }, i) => {
    const dest = id === null ? o.refund : wallet.parse(destinations[i])
    check(id === null || dest.toLowerCase() !== o.refund.toLowerCase(), 'Self-payment blocked', 409)
    const amount = i === parts.length - 1 ? remaining : (total * BigInt(cents)) / BigInt(o.cents)
    check(amount > 0n, 'Amount below precision')
    remaining -= amount
    return {
      transfer: 'out-' + o.id + (parts.length === 1 ? '' : '-' + i),
      id: o.id,
      event: id,
      cents,
      dest,
      amount: formatUnits(amount, 6),
    }
  })
}
async function dispatch(id) {
  // Claim each leg exactly once. Recovery can only send previously unclaimed legs.
  for (const item of payouts(id)) {
    // An in-flight or unacknowledged transfer blocks subsequent legs until reconciled.
    if (item.started) {
      check(item.task || item.tx, 'Reconciliation required', 409)
      continue
    }
    if (
      !run(
        'update payouts set started=? where transfer=? and started is null and tx is null',
        Date.now(),
        item.transfer,
      ).changes
    )
      continue
    const result = await provider(
      '/payout',
      {
        amount: item.amount,
        destination: item.dest,
        fee: '1',
        external_id: item.transfer,
        callback_url: env.CALLBACK_BASE + '/callback',
      },
      true,
    )
    check(
      result.task_id && (!result.external_id || result.external_id === item.transfer),
      'Reconciliation required',
      502,
    )
    run('update payouts set task=? where transfer=?', result.task_id, item.transfer)
    run('update orders set task=? where transfer=?', result.task_id, item.transfer)
  }
}
const invoices = new Set()
// The public endpoint accepts only signed raw bytes. Never expose /internal.
app.post(
  '/callback',
  express.raw({ type: 'application/json', limit: '128kb', inflate: false }),
  async (req, res) => {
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
    const p = z
      .looseObject({ crypto: z.string(), external_id: z.string() })
      .parse(JSON.parse(req.body.toString()))
    check(p.crypto === coin && typeof p.external_id === 'string')
    if (p.external_id.startsWith('out-')) {
      const item = one('select * from payouts where transfer=?', p.external_id)
      check(
        item?.started &&
          p.status === 'SUCCESS' &&
          typeof p.tx_hash === 'string' &&
          p.tx_hash &&
          units(item.amount) === units(p.amount),
      )
      if (item.tx) check(item.tx === p.tx_hash, 'Check payout', 409)
      else await confirm(item, p.tx_hash)
    } else
      atomic(() => {
        const o = get(p.external_id)
        check(
          o?.address &&
            typeof p.addr === 'string' &&
            o.address.toLowerCase() === p.addr.toLowerCase() &&
            p.fiat === 'USD',
          'Invoice mismatch',
          409,
        )
        const txs = z
          .array(
            z.object({
              txid: z
                .string()
                .trim()
                .min(1)
                .max(200)
                .transform((s) => s.toLowerCase()),
              crypto: z.string(),
              amount_crypto: z.union([z.number(), z.string()]),
            }),
          )
          .min(1)
          .max(512)
          .parse(p.transactions)
        check(
          Array.isArray(txs) && txs.length > 0 && new Set(txs.map((t) => t.txid)).size === txs.length,
        )
        let fresh = false
        for (const t of txs) {
          check(t.crypto === coin && typeof t.txid === 'string' && t.txid && units(t.amount_crypto) > 0n)

          const existing = one('select id,units from receipts where tx=? collate nocase', t.txid)
          if (existing) {
            check(
              existing.id === o.id &&
                (existing.units === null || existing.units === String(units(t.amount_crypto))),
              'Receipt conflict',
              409,
            )
            if (existing.units === null)
              run(
                'update receipts set units=? where tx=? collate nocase',
                String(units(t.amount_crypto)),
                t.txid,
              )
            continue
          }
          fresh = true
          run(
            'insert into receipts(tx,id,units) values(?,?,?)',
            t.txid,
            o.id,
            String(units(t.amount_crypto)),
          )
        }
        if (!fresh && o.state !== 'partial') return
        const receipts = all('select units from receipts where id=?', o.id)
        const sum = receipts.reduce((s, r) => s + BigInt(r.units || 0), 0n)
        const complete = receipts.every((r) => r.units !== null) && sum === units(p.balance_crypto)
        if (!fresh && (!complete || p.status !== 'PAID' || p.paid !== true)) return
        const ref = txs.map((t) => t.txid).join(',')
        const exact =
          sum === units(o.amount) &&
          complete &&
          (p.fee_percent === undefined || units(p.fee_percent) === 0n) &&
          (p.balance_fiat === undefined || units(p.balance_fiat) === BigInt(o.cents) * 10000n) &&
          p.status === 'PAID' &&
          p.paid === true
        if (['waiting', 'partial'].includes(o.state)) {
          record(
            o.id,
            exact
              ? 'funded'
              : complete && p.status === 'PARTIAL' && sum < units(o.amount)
                ? 'partial'
                : 'held',
            ref,
          )
        } else if (['cancelled', 'funded'].includes(o.state)) record(o.id, 'held', ref)
        else run('insert into entries(id,state,at,ref) values(?,?,?,?)', o.id, 'review', Date.now(), ref)
      })
    await signalLedger(
      p.external_id.startsWith('out-')
        ? one('select id from payouts where transfer=?', p.external_id).id
        : p.external_id,
    )
    res.sendStatus(202)
  },
)
app.use(
  '/internal',
  (req, res, next) => {
    check(equal(req.get('Authorization'), 'Bearer ' + env.PAY_SECRET), 'Forbidden', 403)
    check(req.get('x-owq-mode') === env.PAY_MODE, 'Mode mismatch', 409)
    next()
  },
  express.json(),
)
// The public statistics projection never returns addresses, transaction hashes or private notes.
app.post('/internal/statuses', (req, res) => {
  const ids = z.array(z.string().uuid()).max(500).parse(req.body.ids)
  res.json(
    all(
      `select id,state,cents,(select coalesce(sum(cents),0) from payouts where id=o.id and event is null and tx is not null) returned,exists(select 1 from entries e where e.id=o.id and ref='dispute') disputed,exists(select 1 from entries e where e.id=o.id and ref like 'resolved-%') resolved from orders o where id in (select value from json_each(?))`,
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
      check(!invoices.has(id), 'Invoice in progress', 409)
      invoices.add(id)
      try {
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
            (sandbox || wallet.safeParse(result.wallet).success),
          'Invalid invoice',
          502,
        )
        atomic(() => {
          if (get(id).state !== 'creating') return
          run(
            'update orders set address=?,amount=? where id=?',
            result.wallet,
            String(result.amount),
            id,
          )
          record(id, 'waiting')
        })
      } finally {
        invoices.delete(id)
      }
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
    } else if (a === 'reconcile') {
      check(!sandbox && o.state === 'sending', 'No transfer pending', 409)
      let unresolved = false
      for (const item of payouts(id)) {
        if (!item.started || item.tx) continue
        try {
          await confirm(item)
        } catch (e) {
          if (e.codeHTTP !== 409) throw e
          unresolved = true
        }
      }
      check(!unresolved, 'Check pending payouts', 409)
    } else if (a === 'decide') {
      const decision = z.string().max(1200).parse(req.body.decision)
      check(o.cents === req.body.cents && o.refund === req.body.refund, 'Order mismatch', 409)
      check(!invoices.has(id), 'Invoice in progress', 409)
      const unfunded = decision === 'cancel' && ['waiting', 'creating', 'cancelled'].includes(o.state)
      const destinations =
        decision === 'cancel'
          ? []
          : decision.startsWith('accept-')
            ? [req.body.dest]
            : z.array(wallet).parse(req.body.destinations)
      const plan = unfunded ? [] : prepare(o, decision, destinations)
      if (o.decision) {
        check(
          o.decision === decision &&
            JSON.stringify(payouts(id).map((r) => r.dest)) === JSON.stringify(plan.map((p) => p.dest)),
          'Decision conflict',
          409,
        )
      } else {
        check(unfunded || o.state === 'funded', 'Order is not ready', 409)
        atomic(() => {
          run(
            'update orders set decision=?,dest=?,transfer=? where id=?',
            decision,
            unfunded ? o.refund : plan.length === 1 ? plan[0].dest : null,
            plan.length === 1 ? plan[0].transfer : null,
            id,
          )
          record(id, unfunded ? 'cancelled' : 'sending')
          for (const p of plan)
            run(
              'insert into payouts(transfer,id,event,cents,dest,amount) values(?,?,?,?,?,?)',
              p.transfer,
              id,
              p.event,
              p.cents,
              p.dest,
              p.amount,
            )
          if (sandbox) for (const p of plan) finish(p, 'sandbox-' + p.transfer)
        })
      }
      if (!sandbox && get(id).state === 'sending') await dispatch(id)
    } else check(false)
  }
  res.json(view(id))
})
app.get('/health', (_, res) => res.json({ ok: true }))
app.use(errors)
const server = app.listen(Number(env.PAY_PORT || 3901), env.PAY_HOST || '127.0.0.1', () =>
  console.log('Payment service', env.PAY_MODE),
)
server.keepAliveTimeout = 65000
server.headersTimeout = 66000
let stopping = false
function shutdown() {
  if (stopping) return
  stopping = true
  server.closeIdleConnections?.()
  const force = setTimeout(() => {
    try {
      close()
    } catch {}
    process.exit(0)
  }, 4000)
  force.unref()
  server.close(() => {
    try {
      close()
    } catch {}
    process.exit(0)
  })
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, shutdown)
