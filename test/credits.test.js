import { spawnSync } from 'node:child_process'
function moderate(app, action, id, success = true) {
  const r = spawnSync(process.execPath, ['server/moderate.js', action, String(id)], {
    env: app.env,
    encoding: 'utf8',
  })
  assert.equal(r.status === 0, success, r.stderr)
}
async function penalize(app, user) {
  const { id } = (await user('security/moderation')).decisions[0]
  moderate(app, 'propose', id)
  moderate(app, 'penalize', id, false)
  await user('security/appeal', { report: id, reason: '申请复核' })
  moderate(app, 'penalize', id)
}
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { start, client } from './helpers.js'
import { readFileSync } from 'node:fs'
const draft = { title: '请求协作', body: '修复测试', bounty: 10 }
const create = async (a, extra = {}) => 'posts/' + (await a('posts', { ...draft, ...extra })).id
const submit = (a, path, data = {}) => a(path + '/submit', { body: '验证结果', ...data })
const me = async (a) => (await a('home')).me
const key = { 'Idempotency-Key': 'replay-key-123' }
async function fixture(t, port, options = {}, count = 3) {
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
      assert.deepEqual(db.prepare('pragma foreign_key_check').all(), [])
      assert.deepEqual(
        db
          .prepare(
            `select u.id from users u join journal j on u.id=j.user group by u.id
 having sum(j.delta)!=u.balance or sum(j.held)!=u.frozen or sum(j.rep)!=u.reputation or
 u.frozen!=coalesce((select sum(amount) from pools b join posts p on b.post=p.id where owner=u.id and b.state in ('open','notice')),0)`,
          )
          .all(),
        [],
      )
    } finally {
      db.close()
      await app.stop()
    }
  })
  return { app, users, db }
}
function reviewers(db, ids) {
  for (const uid of ids)
    db.prepare(
      "insert into journal(user,reason,ref,delta,held,rep,created) values(?,'fixture','reviewer',0,0,3,0)",
    ).run(uid)
}
async function waitFor(a, path, fn) {
  for (let i = 0; i < 60; i++) {
    const p = await a(path)
    if (fn(p)) return p
    await sleep(60)
  }
  assert.fail('timeout ' + path)
}
const settled = (a, path, n = 0) => waitFor(a, path, (p) => p.pools[n].state === 'settled')
test('启动赠分、发布并发去重、冲突和余额不足回滚，旧协议不可调用', async (t) => {
  const {
    users: [a, b],
    db,
  } = await fixture(t, 4701)
  assert.equal((await me(a)).balance, 20)
  for (const bounty of [0, 1, 9, 10.5, -10]) await a('posts', { ...draft, bounty }, 400)
  await a('posts', { ...draft, price: 10 }, 400)
  for (const route of ['challenge', 'wallet', 'posts/1/invoice', 'posts/1/simulate'])
    assert.equal((await a.request(route, {})).status, 404)
  const publish = () => a('posts', draft, 200, key)
  const [x, y] = await Promise.all([publish(), publish()])
  assert.deepEqual(x, y)
  await a('posts', { ...draft, title: 'changed' }, 409, key)
  const race = await Promise.all([a.request('posts', draft), a.request('posts', draft)])
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
  const ledger = await a('ledger')
  assert.deepEqual([ledger.balance, ledger.frozen, ledger.items.length], [0, 20, 3])
  assert.equal(db.prepare('select count(*) n from posts').get().n, 2)
  assert.throws(() => db.exec('update journal set delta=10'), /Immutable/)
  assert.equal((await b('users/1')).balance, undefined)
})
test('公示后仅结算一次，余额与评审资格分离，同一背书人重复结算不涨信任', async (t) => {
  const {
    users: [a, b, c],
    db,
  } = await fixture(t, 4702, { REVIEW_REPUTATION: 1 })
  reviewers(db, [1])
  const p = await create(a),
    first = await submit(b, p),
    second = await submit(c, p)
  await b(p + '/accept', first, 403)
  await a(p + '/accept', first)
  await a(p + '/accept', second, 409)
  assert.equal((await me(b)).balance, 20)
  await settled(a, p)
  await a(p + '/accept', first, 409)
  const m = await me(b)
  assert.deepEqual([m.balance, m.reputation, m.reviewer], [29, 1, true])
  const q = await create(b, { bounty: 29 })
  assert.equal((await me(b)).reviewer, true)
  await b(q + '/accept', await submit(a, q))
  await settled(b, q)
  assert.equal((await me(a)).reputation, 4)
  const z = await create(a)
  await a(z + '/accept', await submit(b, z))
  await settled(b, z)
  assert.deepEqual([(await me(b)).balance, (await me(b)).reputation], [9, 1])
  assert.equal(db.prepare("select count(*) n from journal where reason='fee'").get().n, 3)
})
test('独立追加与主动接力按扣费后余额分账，父成果必须同帖、非本人', async (t) => {
  const {
    users: [a, b, c],
  } = await fixture(t, 4703, { CREDIT_START: 100 })
  const p = await create(a, { bounty: 20 }),
    q = await create(a, { bounty: 20 })
  const first = await submit(b, p)
  await c(q + '/submit', { body: '跨帖', parent: first.id }, 404)
  await b(p + '/submit', { body: '本人', parent: first.id }, 400)
  const advanced = await submit(c, p, { parent: first.id })
  await a(p + '/accept', advanced)
  await settled(b, p)
  assert.equal((await me(b)).balance, 103)
  assert.equal((await me(c)).balance, 116)
  const source = await submit(b, q)
  await a(q + '/accept', source)
  await settled(a, q)
  const bonus = { parent: source.id, bounty: 20 }
  const replay = () => a(q + '/relay', bonus, 200, key)
  assert.deepEqual(await replay(), await replay())
  await a(q + '/relay', bonus, 409)
  await c(q + '/submit', { body: '无父成果' }, 409)
  await a(q + '/accept', await submit(c, q, { parent: source.id }))
  const done = await settled(a, q, 1)
  assert.deepEqual(
    done.pools.map((x) => [x.amount, x.fee, x.share]),
    [
      [20, 1, 0],
      [20, 1, 3],
    ],
  )
  assert.deepEqual([(await me(a)).balance, (await me(b)).balance, (await me(c)).balance], [40, 125, 132])
})
test('真实净赞兜底、展示票、每日奖励上限、拒收立即争议', async (t) => {
  const {
    users: [a, b, c, d, e, f, g],
    db,
  } = await fixture(t, 4704, { UNHANDLED_MS: 650, REVIEW_DAILY_CAP: 1 }, 7)
  reviewers(db, [4, 5, 6, 7])
  const p = await create(a),
    w = await submit(b, p)
  const up = { id: w.id, direction: 1 }
  await b(p + '/vote', up, 403)
  await c(p + '/vote', up)
  await c(p + '/vote', up, 409)
  for (const v of [d, e, f]) await v(p + '/vote', up)
  const votes = (await a(p)).events.at(-1).votes
  assert.deepEqual([votes.up, votes.validUp, votes.net], [4, 3, 3])
  assert.equal((await me(b)).balance, 20)
  await settled(a, p)
  assert.equal((await me(d)).balance, 21)
  assert.equal((await me(c)).balance, 20)
  const q = await create(a),
    v = await submit(b, q)
  for (const x of [d, e, f]) await x(q + '/vote', { id: v.id, direction: 1 })
  await a(q + '/reject', v)
  // Votes no longer settle at once: they open the same review window as an acceptance.
  const pool = (await a(q)).pools[0]
  assert.deepEqual([pool.state, pool.chosen], ['notice', 'votes'])
  await settled(a, q)
  assert.equal((await me(d)).balance, 21)
  // One endorsement per settlement, and d already vouched for b.
  assert.equal((await me(b)).reputation, 1)
})
test('净踩拦截公示，取消资格、声誉扣减，求助销毁全部冻结分并可扣负', async (t) => {
  const {
    users: [a, b, c, d, e, f, g],
    db,
    app,
  } = await fixture(t, 4705, { NOTICE_MS: 10000 }, 7)
  reviewers(db, [2, 4, 5, 6, 7])
  const p = await create(a),
    w = await submit(b, p)
  await a(p + '/accept', w)
  await g(p + '/vote', { id: w.id, direction: 1 })
  for (const v of [d, e, f]) await v(p + '/vote', { id: w.id, direction: -1 })
  assert.equal((await a(p)).pools[0].state, 'notice')
  await a(p + '/vote', { id: w.id, direction: -1 })
  assert.equal((await a(p)).pools[0].state, 'notice')
  reviewers(db, [3])
  await c(p + '/vote', { id: w.id, direction: -1 })
  assert.equal((await me(b)).balance, 20)
  assert.equal((await a(p)).paused, true)
  await penalize(app, b)
  await a(p + '/accept', w, 404)
  assert.equal((await a(p)).pools[0].state, 'open')
  assert.deepEqual([(await me(b)).balance, (await me(b)).reputation], [15, 0])
  assert.deepEqual([(await me(g)).reputation, (await me(d)).reputation], [2, 3])
  assert.equal((await me(g)).balance, 20)
  assert.equal((await me(d)).balance, 21)
  const next = await submit(c, p)
  await a(p + '/relay', { parent: next.id, bounty: 10 })
  await a(p + '/vote', { direction: -1 }, 403)
  for (const v of [d, e, f]) await v(p + '/vote', { direction: -1 })
  await b(p, undefined, 404)
  assert.equal((await me(a)).frozen, 20)
  await penalize(app, a)
  assert.deepEqual([(await me(a)).balance, (await me(a)).frozen], [-10, 0])
  await a('posts', draft, 409)
  assert.equal((await a('ledger')).items.filter((x) => x.reason === 'burn').length, 2)
})
test('外链安全、服务端分类、非图片伪装和图片 R2 签名读回', async (t) => {
  const {
    users: [a, b],
    db,
  } = await fixture(t, 4706, {
    R2_ENDPOINT: 'https://test.r2.cloudflarestorage.com',
    R2_BUCKET: 'shots',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
  })
  for (const url of [
    'javascript:alert(1)',
    'http://example.org',
    'https://localhost',
    'https://127.1',
    'https://0x7f000001',
    'https://[::1]/',
    'https://10.0.0.2/',
    'https://x.internal',
    'https://user@github.com',
    'https://github.com\\@evil.org',
    'https://127.0.0.1.nip.io',
    'https://ok.org/<script>',
  ])
    await a('posts', { ...draft, links: [{ url }] }, 400)
  const links = [
    { url: 'https://github.com/user/project', kind: 'drive' },
    { url: 'https://pan.baidu.com/s/abc', access_code: 'A3', note: '项目包' },
    { url: 'https://github.com.evil.org/' },
  ]
  const bad = { name: 'image.jpg', data: btoa('not an image') }
  await a('posts', { ...draft, file: bad }, 400)
  const file = { name: 'img.jpg', data: readFileSync('public/faces/1.jpg').toString('base64') }
  const p = await create(a, { links, file })
  await b(p + '/submit', { body: 'test', file: bad }, 400)
  await submit(b, p, { links, file })
  const detail = await a(p)
  assert.deepEqual(
    detail.links.map((v) => v.kind),
    ['github', 'drive', 'web'],
  )
  assert.equal(detail.events.at(-1).links[1].access_code, 'A3')
  for (const f of detail.files) {
    const buf = Buffer.from(await (await b.request('preview/' + f.id)).arrayBuffer())
    assert.equal(buf.subarray(8, 12).toString(), 'WEBP')
  }
  assert.equal(
    db.prepare('select count(*) n from files where data is null and objectKey is not null').get().n,
    2,
  )
  assert.equal(db.prepare('select count(*) n from pending_objects').get().n, 0)
})
test('仅网页会话可写，旧任务分发、配对与代交路径关闭', async (t) => {
  const {
    app,
    users: [a, b],
    db,
  } = await fixture(t, 4707)
  const p = await create(a)
  for (const path of [
    '/agent.md',
    '/agent.mjs',
    '/api/tasks',
    '/api/tasks.md',
    '/api/me/tasks',
    '/api/tokens',
    '/api/drafts/test',
  ]) {
    assert.equal((await fetch(app.url + path)).status, 404, path)
  }
  for (const path of ['tokens', 'device/start', 'device/poll', p + '/draft', p + '/confirm']) {
    assert.equal((await b.request(path, { body: '旧入口' }, key)).status, 404, path)
  }
  await b(p + '/submit', { body: '旧凭据' }, 401, { authorization: 'Bearer invalid' })
  assert.equal((await a(p)).events.filter((e) => e.kind === 'submit' || e.kind === 'comment').length, 0)
  assert.equal(
    db
      .prepare("select count(*) n from sqlite_master where name in ('devices','agent_tokens','drafts')")
      .get().n,
    0,
  )
  await submit(b, p)
})
test('公示候选互斥，结算写入失败全部回滚并在重启后自动补结算', async (t) => {
  const {
    users: [a, b, c],
    db,
  } = await fixture(t, 4708, { NOTICE_MS: 350 })
  const p = await create(a)
  const w = await submit(b, p),
    v = await submit(c, p)
  const res = await Promise.all([a.request(p + '/accept', w), a.request(p + '/accept', v)])
  assert.deepEqual(res.map((x) => x.status).sort(), [200, 409])
  const winner = (await a(p)).pools[0].winner
  db.exec(
    "create trigger fail_settle before insert on journal when new.reason='earned' begin select raise(abort,'test rollback'); end",
  )
  await sleep(450)
  assert.equal((await a.request(p + '/vote', { direction: -1 })).status, 500)
  assert.equal((await me(a)).frozen, 10)
  assert.equal((await a(p)).pools[0].state, 'notice')
  assert.equal(db.prepare("select count(*) n from journal where reason in ('release','fee')").get().n, 0)
  db.exec('drop trigger fail_settle')
  const { backup } = await import('node:sqlite')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'owq-restart-'))
  await backup(db, join(dir, 'owq.sqlite'))
  const copy = await start(4718, { DATA_DIR: dir })
  try {
    const guest = client(copy)
    assert.equal((await guest(p)).pools[0].state, 'settled')
    const helper = winner === w.id ? 2 : 3
    await guest('auth/login', { name: 'User' + helper, password: 'test-password-only' })
    assert.equal((await me(guest)).balance, 29)
    assert.equal((await guest('ledger')).items.filter((x) => x.reason === 'earned').length, 1)
  } finally {
    await copy.stop()
    rmSync(dir, { recursive: true, force: true })
  }
})
test('追加后扣罚使提交者余额转负', async (t) => {
  const {
    users: [a, b, c, d, e, f],
    db,
    app,
  } = await fixture(t, 4709, { CREDIT_START: 50 }, 6)
  reviewers(db, [3, 4, 5])
  const p = await create(a, { bounty: 25 })
  await create(b, { bounty: 20 })
  const w = await submit(f, p)
  for (const v of [c, d, e]) await v(p + '/vote', { id: w.id, direction: 1 })
  await a(p + '/relay', { parent: w.id, bounty: 10 })
  await create(b, { bounty: 30 })
  const bad = await submit(b, p, { parent: w.id, body: '新成果' })
  for (const v of [c, d, e]) await v(p + '/vote', { id: bad.id, direction: -1 })
  await penalize(app, b)
  assert.equal((await me(b)).balance, -5)
  await b('posts', draft, 409)
})

test('退款原子性、重放及认领/贡献/争议保护，追加独立取消', async (t) => {
  const {
    users: [a, b],
    db,
  } = await fixture(t, 4712, { CREDIT_START: 60 })
  const p = await create(a)
  const cancel = (path, pool, status = 200) =>
    a(path + '/cancel', { pool }, status, { 'Idempotency-Key': 'cancel-pool-' + pool })
  await b(p + '/cancel', { pool: 1 }, 403, key)
  // A claim alone no longer freezes the bounty.
  await b(p + '/claim', {})
  db.exec(
    "create trigger fail_cancel before insert on journal when new.reason='cancel' begin select raise(abort,'test rollback'); end",
  )
  await cancel(p, 1, 500)
  assert.equal((await a(p)).pools[0].state, 'open')
  assert.equal((await me(a)).frozen, 10)
  db.exec('drop trigger fail_cancel')
  const [x, y] = await Promise.all([cancel(p, 1), cancel(p, 1)])
  assert.deepEqual(x, y)
  assert.equal((await me(a)).balance, 60)
  assert.equal((await a(p)).state, 'cancelled')
  await a(p + '/cancel', { pool: 1 }, 409, key)
  await b(p + '/submit', { body: '晚到' }, 409)
  const q = await create(a),
    w = await submit(b, q)
  await cancel(q, 2, 409)
  // Rejected work without valid upvotes no longer blocks a refund.
  await a(q + '/reject', w)
  await cancel(q, 2)
  const r = await create(a),
    z = await submit(b, r)
  const { pool } = await a(r + '/relay', { parent: z.id, bounty: 15 })
  await cancel(r, 3, 409)
  await cancel(r, pool)
  assert.equal((await me(a)).frozen, 10)
  assert.equal((await a('ledger')).items.filter((x) => x.reason === 'cancel').length, 3)
})
test('低质量不罚，利害关系票无效，申诉成功恢复公示并仅结算一次', async (t) => {
  const {
    app,
    users: [a, b, c, d, e],
    db,
  } = await fixture(t, 4713, { REVIEW_THRESHOLD: 1, NOTICE_MS: 10000 }, 5)
  reviewers(db, [1, 3, 4, 5])
  const p = await create(a),
    w = await submit(b, p)
  await submit(c, p)
  db.exec('insert into pairs values(2,4,' + Date.now() + ')')
  for (const voter of [a, c, d])
    assert.equal((await voter(p + '/vote', { id: w.id, direction: -1 })).votes.net, 0)
  await e(p + '/vote', { id: w.id, direction: -1 })
  moderate(app, 'quality', 1)
  assert.equal((await me(b)).balance, 20)
  assert.equal((await a(p)).paused, false)
  assert.ok((await a(p)).events.find((x) => x.id === w.id).redacted)
  const q = await create(a),
    v = await submit(b, q)
  await a(q + '/accept', v)
  await e(q + '/vote', { id: v.id, direction: -1 })
  db.exec('update pools set due=1 where post=2')
  await sleep(1100)
  assert.equal((await a(q)).pools[0].state, 'notice')
  moderate(app, 'propose', 2)
  const appeal = { report: 2, reason: '核对原文' }
  await c('security/appeal', appeal, 404)
  await b('security/appeal', appeal)
  await b('security/appeal', appeal, 409)
  moderate(app, 'clear', 2)
  assert.equal((await b('security/moderation')).decisions[0].appeal, 'restored')
  assert.equal((await a(q)).pools[0].state, 'settled')
  assert.equal((await me(b)).balance, 29)
  assert.equal((await me(e)).balance, 20)
  assert.equal((await me(e)).reputation, 2)
  moderate(app, 'penalize', 2, false)
})

test('先投票再参赛取消有效票，注册限流不重复赠分', async (t) => {
  const {
    app,
    db,
    users: [a, b, c],
  } = await fixture(t, 4714, {}, 8)
  await client(app)('auth/register', { name: 'Overflow', password: 'test-password-only' }, 429)
  assert.equal(db.prepare("select count(*) n from journal where reason='starter'").get().n, 8)
  reviewers(db, [3])
  const p = await create(a),
    w = await submit(b, p)
  assert.equal((await c(p + '/vote', { id: w.id, direction: 1 })).votes.validUp, 1)
  await submit(c, p)
  const votes = (await a(p)).events.find((e) => e.id === w.id).votes
  assert.deepEqual([votes.up, votes.validUp], [1, 0])
})
test('接力追加后公示禁止退款，私有参与仍可交付', async (t) => {
  const {
    users: [a, b, c],
  } = await fixture(t, 4715, { CREDIT_START: 80, NOTICE_MS: 10000 })
  const p = await create(a),
    parent = await submit(b, p)
  await a(p + '/relay', { parent: parent.id, bounty: 20 })
  await a(p + '/accept', parent)
  await a(p + '/cancel', { pool: 1 }, 409, key)
  const q = await create(a, { private: true })
  await a(q + '/invite', { name: 'User3' })
  await submit(c, q)
})

test('表情互斥、撤回、旧票兼容，按评审方向结算和复核', async (t) => {
  const {
    users: [a, b, c, d, e],
    db,
  } = await fixture(t, 4716, { REVIEW_THRESHOLD: 2 }, 5)
  reviewers(db, [3, 4])
  const p = await create(a),
    w = await submit(b, p)
  const path = p + '/vote'
  await a(path, { emoji: '❤️' }, 403)
  await b(path, { id: w.id, emoji: '🔥' }, 403)
  await c(path, { emoji: '🤔' }, 400)
  await c(path, { emoji: '👍', direction: -1 }, 400)
  await c(path, { direction: 1 })
  assert.equal((await c(p)).votes.reaction, '👍')
  assert.deepEqual((await c(path, { emoji: null })).votes.counts, [])
  for (const [symbol, net] of [
    ['❤️', 1],
    ['👍', 1],
    ['💯', 1],
    ['🔥', 1],
    ['🔥', 1],
    ['👎', -1],
    ['😞', -1],
    ['😡', -1],
    ['💔', -1],
  ]) {
    const { votes } = await c(path, { emoji: symbol })
    assert.deepEqual(votes.counts, [{ symbol, count: 1 }])
    assert.equal(votes.net, net)
  }
  const { votes } = await e(path, { emoji: '💔' })
  assert.equal(votes.net, -1)
  assert.equal(votes.counts[0].count, 2)
  for (let i = 0; i < 2; i++) assert.equal((await c(path, { emoji: null })).votes.net, 0)
  await a(p + '/reject', w)
  await c(path, { id: w.id, emoji: '🔥' })
  await d(path, { id: w.id, emoji: '💯' })
  assert.equal((await a(p)).pools[0].state, 'notice')
  await settled(a, p)
  await d(path, { id: w.id, emoji: null }, 409)
  const q = await create(a)
  await c(q + '/vote', { emoji: '😞' })
  await d(q + '/vote', { emoji: '👍' })
  assert.equal((await d(q + '/vote', { emoji: '👎' })).pending, true)
  assert.equal(db.prepare("select count(*) n from reports where status='credit_review'").get().n, 1)
})

test('旧票表连续升级保留表情方向与快照', async (t) => {
  const {
    users: [a, b, c],
    db,
  } = await fixture(t, 4717)
  const p = await create(a)
  reviewers(db, [2])
  await b(p + '/vote', { direction: 1 })
  await c(p + '/vote', { direction: -1 })
  const { creditSchema } = await import('../server/rules.js')
  const adapter = {
    exec: (sql) => db.exec(sql),
    one: (sql, ...args) => db.prepare(sql).get(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
  }
  db.exec('begin immediate; alter table votes drop column emoji')
  creditSchema(adapter)
  creditSchema(adapter)
  db.exec('commit')
  const { votes } = await b(p)
  assert.deepEqual([votes.reaction, votes.up, votes.down, votes.net], ['👍', 1, 1, 1])
  assert.equal((await c(p)).votes.reaction, '👎')
  assert.equal((await c(p + '/vote', { emoji: '❤️' })).votes.up, 2)
})

test('信任只来自不同可信者，背书限额，恶意清零并连带背书人和赞同者', async (t) => {
  const {
    app,
    db,
    users: [a, b, c, d, e, f],
  } = await fixture(t, 4718, { CREDIT_START: 100, VOUCH_LIMIT: 2, REVIEW_THRESHOLD: 1 }, 6)
  const pay = async (payer, helper) => {
    const p = await create(payer)
    await payer(p + '/accept', await submit(helper, p))
    await settled(payer, p)
  }
  for (let i = 0; i < 3; i++) await pay(a, b)
  assert.deepEqual([(await me(b)).reputation, (await me(b)).reviewer], [0, false])
  moderate(app, 'seed', 1)
  moderate(app, 'seed', 1)
  assert.deepEqual([(await me(a)).reputation, (await me(a)).reviewer], [3, true])
  await pay(a, b)
  await pay(a, b)
  await pay(a, c)
  await pay(a, d)
  assert.deepEqual(await Promise.all([b, c, d].map(async (x) => (await me(x)).reputation)), [1, 1, 0])
  reviewers(db, [2, 4, 6])
  const q = await create(e),
    w = await submit(c, q)
  await f(q + '/vote', { id: w.id, direction: 1 })
  await b(q + '/vote', { id: w.id, direction: -1 })
  assert.equal((await d(q + '/vote', { id: w.id, direction: -1 })).pending, true)
  await penalize(app, c)
  assert.deepEqual(
    await Promise.all([a, b, c, d, f].map(async (x) => (await me(x)).reputation)),
    [2, 4, 0, 3, 2],
  )
})

test('投票赚分：结果一致的有效赞得 1 分，采纳后才投的不得分', async (t) => {
  const {
    db,
    users: [a, b, c, d, e],
  } = await fixture(t, 4719, { NOTICE_MS: 1500 }, 5)
  reviewers(db, [3, 4])
  const p = await create(a),
    w = await submit(b, p)
  await c(p + '/vote', { id: w.id, direction: 1 })
  await e(p + '/vote', { id: w.id, direction: 1 })
  await a(p + '/accept', w)
  await d(p + '/vote', { id: w.id, direction: 1 })
  await settled(a, p)
  assert.deepEqual(await Promise.all([c, d, e].map(async (x) => (await me(x)).balance)), [21, 20, 20])
})
