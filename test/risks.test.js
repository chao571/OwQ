// Regression tests for the risks found in the December 2026 review.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { start, client } from './helpers.js'
const draft = { title: '请求协作', body: '修复测试', bounty: 10 }
const create = async (a) => 'posts/' + (await a('posts', draft)).id
const submit = (a, path) => a(path + '/submit', { body: '验证结果' })
const ledger = (a) => a('ledger')
function moderate(app, ...args) {
  const r = spawnSync(process.execPath, ['server/moderate.js', ...args.map(String)], {
    env: app.env,
    encoding: 'utf8',
  })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}
async function setup(t, port, options = {}, count = 3) {
  const app = await start(port, { NOTICE_MS: 150, ...options })
  const db = new DatabaseSync(app.env.DATA_DIR + '/owq.sqlite')
  db.exec('pragma busy_timeout=5000')
  const users = []
  for (let i = 1; i <= count; i++) {
    const a = client(app)
    await a('auth/register', { name: 'User' + i, password: 'test-password-only' })
    users.push(a)
  }
  t.after(async () => {
    try {
      assert.deepEqual(
        db
          .prepare(
            `select u.id from users u join journal j on u.id=j.user group by u.id
 having sum(j.delta)!=u.balance or sum(j.held)!=u.frozen or sum(j.rep)!=u.reputation`,
          )
          .all(),
        [],
      )
    } finally {
      db.close()
      await app.stop()
    }
  })
  const trust = (...ids) => {
    for (const id of ids)
      db.prepare(
        "insert into journal(user,reason,ref,delta,held,rep,created) values(?,'fixture','reviewer',0,0,3,0)",
      ).run(id)
  }
  return { app, db, users, trust }
}
async function until(fn, label) {
  for (let i = 0; i < 80; i++) {
    if (await fn()) return
    await sleep(60)
  }
  assert.fail('timeout ' + label)
}

test('新号发出的悬赏先暂存再到账，封号或恶意终判时作废', async (t) => {
  const {
    app,
    users: [alt, main, alt2],
  } = await setup(t, 4851, { NEWCOMER_MS: 604800000, HOLD_MS: 600 })
  const p = await create(alt),
    w = await submit(main, p)
  await alt(p + '/accept', w)
  await until(async () => (await alt(p)).pools[0].state === 'settled', 'settled')
  let m = await ledger(main)
  assert.equal(m.balance, 20)
  assert.ok(m.pending > 0)
  const pending = m.pending
  await until(async () => (await ledger(main)).balance === 20 + pending, 'release')
  assert.equal((await ledger(main)).pending, 0)
  // A second alt funnels its credit, then gets banned before the hold ends.
  const q = await create(alt2),
    v = await submit(main, q)
  await alt2(q + '/accept', v)
  await until(async () => (await ledger(main)).pending > 0, 'held')
  moderate(app, 'ban', 3)
  m = await ledger(main)
  assert.deepEqual([m.balance, m.pending], [20 + pending, 0])
  await alt2('ledger', undefined, 401)
  await client(app)('auth/login', { name: 'User3', password: 'test-password-only' }, 403)
  moderate(app, 'unban', 3)
  await client(app)('auth/login', { name: 'User3', password: 'test-password-only' })
})

test('投票选出的成果也进入公示，求助者举报即暂停，每次结算只背书一次', async (t) => {
  const {
    app,
    db,
    users: [a, b, c, d, e],
    trust,
  } = await setup(t, 4852, { NOTICE_MS: 300 }, 5)
  trust(3, 4, 5)
  const p = await create(a),
    w = await submit(b, p)
  for (const x of [c, d, e]) await x(p + '/vote', { id: w.id, direction: 1 })
  await a(p + '/reject', w)
  let pool = (await a(p)).pools[0]
  assert.deepEqual([pool.state, pool.chosen], ['notice', 'votes'])
  const { report } = await a(p + '/report', { id: w.id, reason: '串通刷票' })
  await sleep(1500)
  pool = (await a(p)).pools[0]
  assert.equal(pool.state, 'notice')
  assert.equal((await ledger(b)).balance, 20)
  moderate(app, 'dismiss', report)
  await until(async () => (await a(p)).pools[0].state === 'settled', 'settled')
  // Three colluding reviewers give one endorsement, not three.
  assert.equal((await ledger(b)).reputation, 1)
  // Upvoting the request itself earns nothing.
  const q = await create(a)
  await c(q + '/vote', { direction: 1 })
  const y = await submit(b, q)
  await a(q + '/accept', y)
  await until(async () => (await a(q)).pools[0].state === 'settled', 'q settled')
  assert.equal(
    db.prepare("select count(*) n from journal where reason='reward' and post=?").get(+q.split('/')[1])
      .n,
    0,
  )
})

test('拒收垃圾成果后可取消，有效赞的拒收成果保留一段时间，被拒者需等待再提交', async (t) => {
  const {
    users: [a, b, c],
    trust,
  } = await setup(t, 4853, { UNHANDLED_MS: 600, RESUBMIT_MS: 60000 })
  trust(3)
  let n = 0
  const cancel = (p, pool, status = 200) =>
    a(p + '/cancel', { pool }, status, { 'Idempotency-Key': 'cancel-attempt-' + ++n })
  const p = await create(a),
    junk = await submit(b, p)
  await cancel(p, 1, 409)
  await a(p + '/reject', junk)
  await submit(b, p).then(
    () => assert.fail('resubmitted too soon'),
    (e) => assert.match(e.message, /409/),
  )
  assert.equal((await a(p)).pools[0].cancellable, true)
  await cancel(p, 1)
  const q = await create(a),
    good = await submit(b, q)
  await c(q + '/vote', { id: good.id, direction: 1 })
  await a(q + '/reject', good)
  await cancel(q, 2, 409)
  await sleep(800)
  await cancel(q, 2)
})

test('运营可下架带赏池的内容、退款并重新开放被下架的公示成果', async (t) => {
  const {
    app,
    users: [a, b, c],
  } = await setup(t, 4854, { NOTICE_MS: 60000 })
  const p = await create(a),
    w = await submit(b, p)
  await a(p + '/accept', w)
  assert.equal((await a(p)).pools[0].state, 'notice')
  const id = +p.split('/')[1]
  moderate(app, 'takedown', id, w.id)
  assert.equal((await a(p)).pools[0].state, 'open')
  await submit(c, p)
  moderate(app, 'takedown', id)
  const before = await ledger(a)
  assert.equal(JSON.parse(moderate(app, 'refund', id)).refunded, 10)
  const after = await ledger(a)
  assert.deepEqual([after.balance, after.frozen], [before.balance + 10, before.frozen - 10])
})

test('注册按网段限流，代理层数决定访客 IP', async (t) => {
  const { app } = await setup(t, 4855, { PROXY_HOPS: '1', SIGNUP_SUBNET_HOURLY: '2' }, 0)
  const register = (ip, name, status = 200) =>
    client(app)('auth/register', { name, password: 'test-password-only' }, status, {
      'X-Forwarded-For': ip,
    })
  await register('203.0.113.5', 'Alt1')
  await register('203.0.113.6', 'Alt2')
  await register('203.0.113.7', 'Alt3', 429)
  await register('198.51.100.9', 'Other')
})
