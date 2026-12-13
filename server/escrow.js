import { getAddress, verifyMessage } from 'ethers'
import { z } from 'zod'
import express from 'express'
import { atomic, one, run, activeSession, visible } from './store.js'
import { env, payEnabled, sandbox, check, token, equal } from './common.js'
import { awards, allocation } from './allocation.js'
import { changed } from './stream.js'
export const wallet = (u) =>
  sandbox ? 'sandbox-' + u : one('select wallet from users where id=?', u)?.wallet
async function payment(p, action, data = {}) {
  check(p.orderId && p.payMode === env.PAY_MODE, 'Payment mode mismatch', 409)
  let r
  try {
    r = await fetch((env.PAY_URL || 'http://127.0.0.1:3901') + '/internal/' + p.orderId + '/' + action, {
      method: 'POST',
      headers: {
        'X-OwQ-Mode': env.PAY_MODE,
        Authorization: 'Bearer ' + env.PAY_SECRET,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
  } catch {}
  check(r, 'Payment service offline / 支付服务不可用', 503)
  const result = await r.json()
  check(r.ok, result?.error || 'Payment error', r.status)
  if (result)
    check(
      result.mode === env.PAY_MODE &&
        result.id === p.orderId &&
        result.cents === p.price * 100 &&
        result.refund === p.refund,
      'Order mismatch',
      409,
    )
  if (result)
    run(
      'update posts set settlement=?,ledgerSeq=? where id=? and ledgerSeq<=? and (ledgerSeq<? or settlement is not ?)',
      result.state,
      result.entries.length,
      p.id,
      result.entries.length,
      result.entries.length,
      result.state,
    )
  return result
}
function requirePost(req, res, next) {
  const p = visible(z.coerce.number().int().positive().parse(req.params.id), req.uid)
  check(p, 'Not found / 未找到需求', 404)
  req.post = p
  req.owner = p.owner === req.uid
  next()
}
function finalize(p, decision, parts) {
  atomic(() => {
    const changed = run(
      "update posts set state=?,accepted=?,decision=null where id=? and state='open' and accepted is null and decision is ?",
      parts.length ? 'open' : 'cancelled',
      parts[0]?.id || null,
      p.id,
      decision,
    ).changes
    if (!changed) return
    for (const part of parts) {
      run('insert into awards values(?,?,?)', p.id, part.id, part.cents)
    }
  })
}
async function decide(req, decision) {
  const p = req.post
  check(
    !p.accepted && (!p.decision || p.decision === decision),
    'Reward already assigned or processing',
    409,
  )
  const parts = awards(decision, p.price * 100).map((part) => {
    const e = one(
      "select user,dest from events e join recognition r on e.id=r.event where e.post=? and e.kind='submit' and e.id=? and e.redacted=0 and e.user!=?",
      p.id,
      part.id,
      p.owner,
    )
    check(e, 'Accept before awarding / 请先采纳该成果', 409)
    if (p.orderId)
      check(e.dest && e.dest.toLowerCase() !== p.refund.toLowerCase(), 'Check payout wallet', 409)
    return { ...part, ...e }
  })
  if (!p.decision) {
    const r = await payment(p, 'read')
    check(
      r?.state === 'funded' || (!parts.length && (!r || ['creating', 'waiting'].includes(r.state))),
      'Funding required or paused',
      409,
    )
    atomic(() => {
      for (const part of parts)
        check(
          one(
            'select 1 from events where id=? and post=? and redacted=0 and dest=?',
            part.id,
            p.id,
            part.dest,
          ),
          'Contribution changed',
          409,
        )
      check(activeSession(req), 'Session expired', 401)
      check(
        run(
          "update posts set decision=? where id=? and hidden=0 and decision is null and accepted is null and state='open'",
          decision,
          p.id,
        ).changes,
        'Conflict',
        409,
      )
    })
  }
  let result
  try {
    result = await payment(p, 'decide', {
      decision,
      dest: parts[0]?.dest,
      destinations: parts.map((x) => x.dest),
      cents: p.price * 100,
      refund: p.refund,
    })
  } catch (e) {
    // Never unlock an ambiguous intent. Only a confirmed refusal without a ledger decision is reversible.
    if (e.codeHTTP === 409 || e.codeHTTP === 400) {
      const current = await payment(p, 'read')
      if (current && !current.decision)
        run(
          "update posts set decision=null where id=? and decision=? and state='open' and accepted is null",
          p.id,
          decision,
        )
    }
    changed(p.id, 'escrow')
    throw e
  }
  check(
    result?.decision === decision &&
      (parts.length ? ['paid', 'sending'] : ['refunded', 'cancelled', 'sending']).includes(result.state),
    'Reconciliation required',
    409,
  )
  finalize(p, decision, parts)
}
export async function orderFor(p, u) {
  if (!p.orderId) return
  let ledger
  try {
    ledger = await payment(p, 'read')
  } catch {
    return { state: 'offline', entries: [], payouts: [] }
  }
  const owner = p.owner === u
  const state = ledger?.state || 'new'
  return {
    state,
    mode: p.payMode,
    pending: !!p.decision,
    entries: ledger?.entries.map(({ state, at }) => ({ state, at })) || [],
    ...(owner
      ? { id: p.orderId, address: ledger?.address, amount: ledger?.amount, refund: p.refund }
      : {}),
    payouts:
      ledger?.payouts.map(({ event, cents, tx }) => ({
        event,
        cents,
        confirmed: !!tx,
        ...(owner || one('select 1 from events where id=? and user=?', event, u) ? { tx } : {}),
      })) || [],
  }
}
export function escrow(app, limit) {
  if (!payEnabled) return
  app.post('/internal/payment-changed', limit(120), express.json({ limit: '1kb' }), async (req, res) => {
    check(equal(req.get('authorization'), 'Bearer ' + env.PAY_SECRET), 'Forbidden', 403)
    const p = one('select * from posts where orderId=?', z.uuid().parse(req.body.id))
    if (p) {
      await payment(p, 'read')
      changed(p.id, 'escrow')
    }
    res.sendStatus(204)
  })
  app.use(['/api/challenge', '/api/wallet'], limit(12), (req, res, next) => {
    check(!sandbox && env.ORIGIN, 'Only on a configured testnet', 409)
    next()
  })
  app.post('/api/challenge', (req, res) => {
    const message = `Verify OwQ testnet payout and refund wallet only\nSite ${env.ORIGIN}\nUser ${req.uid}\nNonce ${token()}`
    run('update users set challenge=?,expires=? where id=?', message, Date.now() + 300000, req.uid)
    res.json({ message })
  })
  app.post('/api/wallet', (req, res) => {
    const u = one('select challenge,expires from users where id=?', req.uid)
    check(!sandbox && u.challenge && u.expires > Date.now())
    let address
    try {
      address = getAddress(req.body.address)
      check(verifyMessage(u.challenge, req.body.signature) === address)
    } catch {
      check(false, 'Invalid signature / 钱包签名无效')
    }
    check(!/^0x0{40}$/i.test(address), 'Invalid address')
    run('update users set wallet=?,challenge=null where id=?', address, req.uid)
    // A free request can be upgraded after a contribution. Never change a pinned destination.
    run(
      "update events set dest=? where user=? and kind='submit' and dest is null and post in (select id from posts where payMode=? and state='open' and decision is null and accepted is null)",
      address,
      req.uid,
      env.PAY_MODE,
    )
    res.json({ address })
  })
  app.post(
    [
      '/api/posts/:id/invoice',
      '/api/posts/:id/simulate',
      '/api/posts/:id/award',
      '/api/posts/:id/cancel',
      '/api/posts/:id/hold',
      '/api/posts/:id/retry',
      '/api/posts/:id/reconcile',
    ],
    limit(30),
    requirePost,
    async (req, res) => {
      const p = req.post,
        owner = req.owner,
        b = req.body,
        a = req.path.split('/').pop()
      check(p.mode === 'escrow' && p.orderId, 'Escrow only', 409)
      check(
        owner ||
          (a === 'hold' &&
            one(
              "select 1 from events where user=? and post=? and kind='submit' and redacted=0",
              req.uid,
              p.id,
            )),
        'Forbidden',
        403,
      )
      if (['award', 'cancel', 'retry'].includes(a)) {
        check(p.state === 'open', 'Closed', 409)
        if (a === 'award') check(b.awards === undefined || b.id === undefined, 'Specify one allocation')
        if (a === 'retry') check(p.decision)
        await decide(
          req,
          a === 'retry'
            ? p.decision
            : a === 'cancel'
              ? 'cancel'
              : b.awards !== undefined
                ? 'split-' + JSON.stringify(allocation(b.awards, p.price * 100))
                : 'accept-' + z.number().int().positive().parse(b.id),
        )
      } else {
        check(!p.decision || a === 'reconcile', 'Processing', 409)
        await payment(p, a, { cents: p.price * 100, refund: p.refund })
      }
      changed(p.id, 'escrow')
      res.json({ ok: true })
    },
  )
}
