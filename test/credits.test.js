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
test('公示后仅结算一次，余额与评审资格分离，双向重复结算不涨声誉', async (t) => {
  const {
    users: [a, b, c],
    db,
  } = await fixture(t, 4702, { REVIEW_REPUTATION: 1 })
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
  assert.equal((await me(a)).reputation, 0)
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
  assert.equal((await a(q)).pools[0].state, 'settled')
  assert.equal((await me(d)).balance, 21)
  assert.equal((await me(b)).reputation, 1)
})
test('净踩拦截公示，取消资格、声誉扣减，求助销毁全部冻结分并可扣负', async (t) => {
  const {
    users: [a, b, c, d, e, f, g],
    db,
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
  await a(p + '/accept', w, 404)
  assert.equal((await a(p)).pools[0].state, 'open')
  assert.deepEqual([(await me(b)).balance, (await me(b)).reputation], [15, 2])
  assert.equal((await me(g)).balance, 20)
  assert.equal((await me(d)).balance, 21)
  const next = await submit(c, p)
  await a(p + '/relay', { parent: next.id, bounty: 10 })
  await a(p + '/vote', { direction: -1 }, 403)
  for (const v of [d, e, f]) await v(p + '/vote', { direction: -1 })
  await b(p, undefined, 404)
  assert.deepEqual([(await me(a)).balance, (await me(a)).frozen], [-10, 0])
  await a('posts', draft, 409)
  assert.equal((await a('ledger')).items.filter((x) => x.reason === 'burn').length, 2)
  assert.equal((await b('tasks')).items.length, 0)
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
    detail.links.map((v) => [v.kind, v.ai_readable]),
    [
      ['github', true],
      ['drive', false],
      ['web', false],
    ],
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
test('AI 凭据最小权限、过滤、排序、非排他锁过期、提交和讨论闭环', async (t) => {
  const {
    users: [a, b, c],
    db,
  } = await fixture(t, 4707, { CREDIT_START: 200, CLAIM_MS: 450, CLAIM_LIMIT: 1 })
  const links = [{ url: 'https://gist.github.com/example/abc' }]
  const p = await create(a, { tags: ['node'], bounty: 30, links }),
    q = await create(a, { bounty: 25 }),
    r = await create(a, { bounty: 25 })
  const priv = await create(a, { private: true, title: 'private-text', bounty: 80 })
  const { token, id } = await b('tokens', { name: 'Codex' })
  const headers = { authorization: 'Bearer ' + token }
  const bot = (path, body, status) => c(path, body, status, headers)
  assert.ok(!JSON.stringify(await b('tokens')).includes(token))
  assert.notEqual(db.prepare('select digest from agent_tokens').get().digest, token)
  await bot('ledger', undefined, 403)
  await bot('posts', draft, 403)
  await bot(p + '/vote', { direction: 1 }, 403)
  await bot(priv, undefined, 404)
  const order = async () => (await bot('tasks')).items.map((x) => 'posts/' + x.id)
  assert.deepEqual(await order(), [p, q, r])
  assert.equal((await bot('tasks?kind=github&min=29&tag=NODE')).items.length, 1)
  assert.equal((await bot('tasks?kind=drive')).items.length, 0)
  const md = await (await c.request('tasks.md')).text()
  assert.ok(
    md.includes('/post/1?discussion=1') &&
      md.includes('/post/1?submit=1') &&
      !md.includes('private-text'),
  )
  await bot(p + '/claim', {})
  await c(p + '/claim', {})
  assert.equal((await bot(p)).claims.count, 2)
  assert.deepEqual(await order(), [q, r, p])
  await bot(q + '/claim', {}, 409)
  await sleep(480)
  assert.deepEqual(await order(), [p, q, r])
  assert.equal((await bot(p)).claims.count, 0)
  await bot(q + '/claim', {})
  const msg = await bot(q + '/comment', { body: '版本？' })
  await a(q + '/comment', { body: 'v1', replyTo: msg.id })
  const parent = await submit(c, q)
  const result = await bot(q + '/submit', { body: 'v2', method: '验证', parent: parent.id, links })
  const task = (await bot('tasks?id=2')).items[0]
  assert.equal(task.claims.count, 0)
  assert.equal(task.works[0].id, result.id)
  assert.equal(task.works[0].parent, parent.id)
  await b('tokens/' + id + '/revoke', {})
  await bot('tasks', undefined, 401)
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
test('高赞降权，追加后恢复优先级，扣罚使提交者余额转负', async (t) => {
  const {
    users: [a, b, c, d, e, f],
    db,
  } = await fixture(t, 4709, { CREDIT_START: 50 }, 6)
  reviewers(db, [3, 4, 5])
  const p = await create(a, { bounty: 25 }),
    q = await create(b, { bounty: 20 })
  const w = await submit(f, p)
  for (const v of [c, d, e]) await v(p + '/vote', { id: w.id, direction: 1 })
  assert.equal((await c('tasks')).items[0].id, +q.split('/')[1])
  await a(p + '/relay', { parent: w.id, bounty: 10 })
  assert.equal((await c('tasks')).items[0].id, +p.split('/')[1])
  await create(b, { bounty: 30 })
  const bad = await submit(b, p, { parent: w.id, body: '新成果' })
  for (const v of [c, d, e]) await v(p + '/vote', { id: bad.id, direction: -1 })
  assert.equal((await me(b)).balance, -5)
  await b('posts', draft, 409)
})
