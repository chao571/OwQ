import { spawnSync } from 'node:child_process'
function moderate(app, action, id, success = true) {
  const r = spawnSync(process.execPath, ['server/moderate.js', action, String(id)], {
    env: app.env,
    encoding: 'utf8',
  })
  assert.equal(r.status === 0, success, r.stderr)
}
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { start, client } from './helpers.js'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const draft = { title: '请求协作', body: '修复测试', bounty: 10 }
const create = async (a, extra = {}) => 'posts/' + (await a('posts', { ...draft, ...extra })).id
const submit = (a, path, data = {}) =>
  a(path + '/submit', { links: [{ url: 'https://github.com/owq/test' }], body: '验证结果', ...data })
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
  const file = { name: 'img.jpg', data: readFileSync('test/fixtures/picture.jpg').toString('base64') }
  const p = await create(a, { links, file })
  await b(
    p + '/submit',
    { links: [{ url: 'https://github.com/owq/test' }], body: 'test', file: bad },
    400,
  )
  // Work is a description with optional links to any public site, and may carry pictures.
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
test('旧任务分发、配对与代交路径关闭（新 AI 接入见 agents.test.js）', async (t) => {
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
  await b(p + '/submit', { links: [{ url: 'https://github.com/owq/test' }], body: '旧凭据' }, 401, {
    authorization: 'Bearer invalid',
  })
  assert.equal((await a(p)).events.filter((e) => e.kind === 'submit' || e.kind === 'comment').length, 0)
  assert.equal(
    db.prepare("select count(*) n from sqlite_master where name in ('devices','drafts','tokens')").get()
      .n,
    0,
  )
  await submit(b, p)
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

const vote = (u, path, id, emoji) => u(path + '/vote', { id, emoji })
const high = (db, ids) => {
  for (const uid of ids)
    db.prepare(
      "insert into journal(user,reason,ref,delta,held,rep,created) values(?,'fixture','high',0,0,100,0)",
    ).run(uid)
}
const balance = async (u) => (await me(u)).balance
const notices = async (u) =>
  (await u('home')).inbox.filter((n) => n.system).map((n) => n.kind + ':' + (n.detail ?? ''))
test('新人送分、发帖冻结，采纳拿全部悬赏、声誉 +5，也有帮助由网站另发', async (t) => {
  const {
    users: [a, b, c],
    db,
  } = await fixture(t, 4701, { CREDIT_START: '10' }, 3)
  assert.equal(await balance(a), 10)
  for (const bounty of [0, 9, 10.5, 11, 25]) await a('posts', { ...draft, bounty }, 400)
  const p = await create(a)
  assert.deepEqual([(await me(a)).balance, (await me(a)).frozen], [0, 10])
  await a('posts', draft, 409)
  const first = await submit(b, p),
    second = await submit(c, p),
    again = await submit(c, p, { body: '再交一次' })
  await b(p + '/accept', first, 403)
  await a(p + '/accept', { ...first, helpful: [999] }, 409)
  await a(p + '/accept', { ...first, helpful: [second.id, again.id] })
  await a(p + '/accept', second, 409)
  const [mb, mc] = [await me(b), await me(c)]
  assert.deepEqual([mb.balance, mb.reputation], [20, 5])
  // 20% of 10 once for c's two results, paid by the site on top of the bounty.
  assert.deepEqual([mc.balance, mc.reputation], [12, 0])
  assert.deepEqual(await notices(c), ['helpful:2'])
  assert.ok((await b('home')).inbox.some((n) => n.kind === 'accept'))
  assert.deepEqual([(await me(a)).balance, (await me(a)).frozen], [0, 0])
  assert.equal(db.prepare("select count(*) n from journal where reason='fee'").get().n, 0)
  assert.equal((await a(p)).pools[0].state, 'settled')
})
test('采纳后，截止前还能给别人的成果补勾也有帮助，每位作者一次', async (t) => {
  const {
    users: [a, b, c, d],
  } = await fixture(t, 4709, { CREDIT_START: '10' }, 4)
  const p = await create(a)
  const first = await submit(b, p),
    second = await submit(c, p),
    third = await submit(d, p),
    again = await submit(b, p, { body: '同一作者再交一次' })
  await a(p + '/helpful', second, 409)
  await a(p + '/accept', first)
  await c(p + '/helpful', second, 403)
  await a(p + '/helpful', first, 409)
  await a(p + '/helpful', again, 409)
  await a(p + '/helpful', second)
  await a(p + '/helpful', second, 409)
  await a(p + '/helpful', third)
  assert.deepEqual([(await me(c)).balance, (await me(d)).balance], [12, 12])
})
test('demo：开放的 demo 一直在许愿栏，每人交一次成果得 10 分，关闭后不再计分', async (t) => {
  const {
    users: [a, b],
    db,
  } = await fixture(t, 4719, { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123', DEMOS: '1' }, 2)
  const wishes = (await a('wishes')).items
  assert.equal(wishes.length, 4)
  const [first, second] = wishes.map((w) => 'posts/' + w.id)
  const detail = await a(first)
  assert.equal(detail.demo, 1)
  assert.equal(detail.pools[0].due, null)
  const start = await me(a)
  const paid = await submit(a, first)
  assert.ok((await a(first)).events.find((e) => e.id === paid.id).demoPaid)
  await a(first + '/delete', { id: paid.id }, 409)
  assert.equal((await me(a)).balance, start.balance + 10)
  // A second result on the same demo earns nothing more.
  const unpaid = await submit(a, first, { body: '再交一份' })
  await a(first + '/delete', { id: unpaid.id })
  assert.equal((await me(a)).balance, start.balance + 10)
  // A result with no link or picture earns nothing.
  await submit(b, first, { links: [], body: '只有一句话' })
  assert.equal((await me(b)).balance, start.balance)
  await submit(b, first)
  assert.equal((await me(b)).balance, start.balance + 10)
  // Closed: no more submissions, and it leaves the ticker.
  db.prepare('update posts set demo=2 where id=?').run(Number(second.split('/')[1]))
  await a(second + '/submit', { body: '关闭后', links: [] }, 409)
  assert.equal((await a('wishes')).items.length, 3)
})
test('demo 改写：旧措辞的 demo 换成新标题、新正文和新图片，只改一次', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'owq-demo-'))
  const options = { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123', DEMOS: '1', DATA_DIR: dir }
  let app = await start(4731, options)
  await app.stop()
  let db = new DatabaseSync(dir + '/owq.sqlite')
  db.function('fold', { deterministic: true }, (x) => String(x ?? '').toLowerCase())
  db.prepare("update posts set title='帮这个角色做一个 Live2D 模型', body='旧' where title like '%Live2D%'").run()
  db.prepare("update posts set title='帮我做一款 3D 塔防小游戏', body='旧' where title like '%角斗士棋%'").run()
  db.prepare("update files set name='live2d-character.png' where post in (select id from posts where demo>0)").run()
  db.prepare("delete from meta where key='demos-v3'").run()
  db.close()
  app = await start(4731, options)
  t.after(async () => {
    await app.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const a = client(app)
  const titles = (await a('wishes')).items.map((w) => w.title)
  assert.ok(titles.includes('给 OwQ 做一个拟人化 Live2D 模型'))
  assert.ok(titles.includes('给角斗士棋网页游戏创作新模式'))
  assert.ok(!titles.includes('帮我做一款 3D 塔防小游戏'))
  db = new DatabaseSync(dir + '/owq.sqlite')
  const live2d = db.prepare("select id,body from posts where title like '%Live2D%'").get()
  assert.match(live2d.body, /attachment:owq\.png/)
  assert.deepEqual(
    db.prepare('select name from files where post=? and event is null').all(live2d.id).map((f) => f.name),
    ['owq.png'],
  )
  assert.match(db.prepare("select body from posts where title like '%角斗士棋%'").get().body, /blockturf\.online/)
  db.close()
})
test('删除：作者删自己的回复和未得分的成果，求助者在没有成果时删帖并退款', async (t) => {
  const {
    users: [a, b, c],
  } = await fixture(t, 4724, {}, 3)
  const p = await create(a)
  const { id: reply } = await b(p + '/comment', { body: '一条回复' })
  await c(p + '/delete', { id: reply }, 403)
  await b(p + '/delete', { id: reply })
  assert.ok(!(await a(p)).events.some((e) => e.id === reply))
  const first = await submit(b, p),
    second = await submit(c, p)
  await b(p + '/vote', { emoji: '❤️' })
  await b(p + '/claim', {})
  await b(p + '/delete', { id: first.id })
  assert.equal((await b(p)).votes.reaction, null)
  assert.equal((await b(p)).claims.count, 0)
  assert.equal((await a(p)).events.find((e) => e.id === first.id).redacted, 2)
  await a(p + '/accept', second)
  await c(p + '/delete', { id: second.id }, 409)
  await a(p + '/delete', {}, 409)
  const q = await create(a)
  const before = (await me(a)).balance
  await b(q + '/delete', {}, 403)
  await a(q + '/delete', {})
  assert.equal((await me(a)).balance, before + 10)
})
test('到期平分给没被高声誉踩过的成果，没有成果就退回；有成果后不能取消', async (t) => {
  const {
    users: [a, b, c, d, e, f],
    db,
  } = await fixture(t, 4702, { ROUND_MS: '1500', CREDIT_START: '30' }, 6)
  high(db, [5])
  const p = await create(a, { bounty: 10 })
  const x = await submit(b, p),
    y = await submit(c, p),
    z = await submit(d, p)
  await a(p + '/cancel', { pool: (await a(p)).pools[0].id }, 409, { 'Idempotency-Key': 'cancel-1' })
  await submit(f, p)
  await vote(e, p, z.id, '👎')
  await vote(a, p, y.id, '👎')
  const q = await create(a, { bounty: 10 })
  await waitFor(a, p, (v) => v.pools[0].state === 'settled')
  await waitFor(a, q, (v) => v.pools[0].state === 'returned')
  // b is earliest, so it gets the odd point; a low-reputation downvote does not count.
  assert.deepEqual([await balance(b), await balance(c), await balance(d)], [34, 33, 30])
  assert.deepEqual([(await me(a)).balance, (await me(a)).frozen], [20, 0])
  assert.equal((await me(b)).reputation, 0)
  assert.deepEqual(await notices(b), ['split:4'])
  assert.deepEqual(await notices(d), [])
  assert.deepEqual((await notices(a)).sort(), ['expired:3', 'returned:10'])
  const stats = (await a('transparency')).stats
  assert.deepEqual([stats.split, stats.returned, stats.bounty], [1, 1, 20])
})
test('点赞加声誉：高声誉 +1、普通 +0.2，取消赞收回，自己赞自己不算', async (t) => {
  const {
    users: [a, b, c, d],
    db,
  } = await fixture(t, 4703, {}, 4)
  high(db, [3])
  const p = await create(a)
  const w = await submit(b, p)
  const tenths = (id) => db.prepare('select reputation r from users where id=?').get(id).r
  await vote(a, p, w.id, '👍')
  await vote(d, p, w.id, '❤️')
  assert.equal(tenths(2), 4)
  await vote(c, p, w.id, '👍')
  assert.equal(tenths(2), 14)
  assert.equal((await me(b)).reputation, 1)
  await vote(c, p, w.id, null)
  assert.equal(tenths(2), 4)
  await vote(b, p, w.id, '👍')
  assert.equal(tenths(2), 4)
  await vote(b, p, 0, '👍')
  assert.equal(tenths(1), 2)
  // An ordinary member's likes add at most 0.2 to the same person per day.
  const q = await create(a)
  const w2 = await submit(b, q)
  await vote(d, q, w2.id, '👍')
  await vote(a, q, w2.id, '❤️')
  assert.equal(tenths(2), 4)
  await vote(c, q, w2.id, '👍')
  assert.equal(tenths(2), 14)
})
test('同一个求助者采纳同一个人，只有第一次加声誉', async (t) => {
  const {
    users: [a, b, c],
  } = await fixture(t, 4733, {}, 3)
  for (const asker of [a, a, c]) {
    const p = await create(asker)
    await asker(p + '/accept', await submit(b, p))
  }
  const m = await me(b)
  assert.deepEqual([m.balance, m.reputation], [50, 10])
})
test('两个高声誉踩：没人赞就隐藏，有赞交管理员；确认垃圾扣 10 信用分和 5 声誉', async (t) => {
  const {
    app,
    users: [a, b, c, d, e],
    db,
  } = await fixture(t, 4704, { CREDIT_START: '30' }, 5)
  high(db, [3, 4, 2])
  const p = await create(a),
    q = await create(a)
  const spam = await submit(b, p, { body: '垃圾一号' })
  const liked = await submit(e, q, { body: '有人喜欢' })
  await vote(c, p, spam.id, '👎')
  assert.equal((await a(p)).events.find((x) => x.id === spam.id).redacted, 0)
  // The review queue: high-reputation members see downvoted content; others cannot.
  await a('transparency?tab=review', undefined, 403)
  const queue = await d('transparency?tab=review')
  assert.deepEqual(
    queue.voted.map((x) => [x.event, x.down, x.own]),
    [[spam.id, 1, false]],
  )
  assert.equal(queue.voted[0].spam, '👎')
  await vote(d, p, spam.id, '👎')
  await vote(a, q, liked.id, '👍')
  await vote(c, q, liked.id, '👎')
  await vote(d, q, liked.id, '👎')
  const reports = db
    .prepare("select id,event from reports where status='credit_review' order by id")
    .all()
  assert.deepEqual(
    reports.map((r) => r.event),
    [spam.id, liked.id],
  )
  assert.equal(db.prepare('select redacted from events where id=?').get(spam.id).redacted, 1)
  assert.equal(db.prepare('select redacted from events where id=?').get(liked.id).redacted, 0)
  assert.deepEqual(await notices(b), ['hidden:'])
  const waiting = (await c('transparency?tab=review')).waiting
  assert.deepEqual(
    waiting.map((x) => [x.event, x.disputed]),
    [
      [spam.id, false],
      [liked.id, true],
    ],
  )
  assert.equal((await c('transparency?tab=review')).voted.length, 0)
  moderate(app, 'penalize', reports[0].id)
  moderate(app, 'clear', reports[1].id)
  const m = await me(b)
  assert.deepEqual([m.balance, m.reputation], [20, 5])
  assert.equal(db.prepare('select redacted from events where id=?').get(liked.id).redacted, 0)
  assert.equal((await a('transparency')).stats.spam, 1)
  const board = await a('transparency?tab=board')
  assert.deepEqual(
    board.people.map((x) => x.reputation),
    [10, 10],
  )
})
test('新回合：只有求助者在成果上开，至少 10 分，上一回合结束后才能开', async (t) => {
  const {
    users: [a, b, c],
  } = await fixture(t, 4705, { CREDIT_START: '40' })
  const p = await create(a)
  const w = await submit(b, p)
  await a(p + '/relay', { parent: w.id, bounty: 10 }, 409)
  await a(p + '/accept', w)
  await a(p + '/relay', { parent: w.id, bounty: 9 }, 400)
  await c(p + '/relay', { parent: w.id, bounty: 10 }, 403)
  await a(p + '/relay', { parent: w.id, bounty: 12 }, 400)
  await a(p + '/relay', { parent: w.id, bounty: 20 })
  const next = await submit(c, p, { parent: w.id, body: '接着改' })
  await a(p + '/accept', next)
  // The new helper gets the whole new bounty; the original author gets nothing more.
  assert.deepEqual([await balance(b), await balance(c)], [50, 60])
})
test('同场先踩后交、求助者踩、多次提交均不改变按作者平分', async (t) => {
  const {
    users: [a, b, c],
    db,
  } = await fixture(t, 4911)
  high(db, [1, 2])
  const p = await create(a),
    x = await submit(c, p)
  await vote(a, p, x.id, '👎')
  await vote(b, p, x.id, '👎')
  await submit(b, p)
  await submit(b, p, { body: '补充方案' })
  db.exec('update pools set due=1')
  await waitFor(a, p, (v) => v.pools[0].state === 'settled')
  assert.equal(await balance(b), await balance(c))
  assert.equal((await me(a)).frozen, 0)
  assert.deepEqual(await notices(c), ['split:5'])
})
test('认领收通知，撤销未采纳，争议暂停，复核后恢复分配', async (t) => {
  const {
    app,
    users: [a, b, c],
    db,
  } = await fixture(t, 4912)
  const p = await create(a)
  await b(p + '/claim', {})
  assert.ok((await b('posts?scope=mine')).items.some((v) => 'posts/' + v.id === p))
  await a(p + '/edit', { title: '更改要求', body: '新的目标' })
  assert.ok((await notices(b)).includes('changed:'))
  const x = await submit(b, p)
  await a(p + '/reject', x)
  assert.ok(!(await b(p)).paused)
  await a(p + '/reject', x)
  assert.equal((await a(p)).events.find((v) => v.id === x.id).disputed, null)
  const request = { ...x, reason: '需要管理员核对交付内容' }
  await c(p + '/dispute', request, 403)
  await a(p + '/dispute', request)
  assert.ok((await b(p)).paused)
  await a(p + '/accept', x, 409)
  db.exec('update pools set due=1')
  moderate(app, 'clear', db.prepare('select id from reports where event=?').get(x.id).id)
  assert.deepEqual((await notices(b)).slice(0, 2), ['split:10', 'reviewed:'])
})
test('采纳时保存原文，主奖作者不重复拿奖励，任务链接禁止发帖和评论', async (t) => {
  const {
    users: [a, b],
  } = await fixture(t, 4913)
  const code = 'https://owq.ai/a/OWQ-AAAA-AAAA-AAAA'
  await a('posts', { ...draft, body: code }, 400)
  const p = await create(a)
  await a(p + '/edit', { ...draft, body: code.toLowerCase() }, 400)
  await b(p + '/comment', { body: code }, 400)
  const x = await submit(b, p),
    y = await submit(b, p, { body: '第二个成果' })
  await a(p + '/accept', { ...x, helpful: [y.id] })
  await b(p + '/edit', { id: x.id, body: '更改后的说明' })
  const result = (await a(p)).events.find((e) => e.id === x.id)
  assert.equal(result.acceptedCopy.body, '验证结果')
  assert.equal(result.body, '更改后的说明')
  assert.deepEqual(await notices(b), [])
})

test('帖子与成果从八种表情中任选三种，可跟点、换位、撤回', async (t) => {
  const {
    users: [a, b, c, d],
  } = await fixture(t, 4978, {}, 4)
  const path = await create(a)
  const work = await submit(b, path)
  for (const id of [0, work.id]) {
    const react = (actor, emoji, status = 200) => actor(path + '/vote', { id, emoji }, status)
    for (const symbol of ['❤️', '👍', '🔥', '💯', '👎', '😞', '😡', '💔']) {
      assert.equal((await react(a, symbol)).votes.reaction, symbol)
    }
    await react(a, '💯')
    for (const actor of [b, c]) {
      const { votes } = await react(actor, '👍')
      assert.deepEqual(votes.counts.map((item) => item.symbol), ['💯', '👍'])
    }
    await react(c, null)
    await react(b, null)
    await react(a, '🔥')
    await react(b, '💯')
    await react(c, '❤️', 409)
    await react(c, '👎')
    await react(d, '😞', 409)
    await react(d, '🔥')
    await react(a, '😞', 409)
    assert.equal((await react(b, '😡')).votes.counts.length, 3)
    await react(a, null)
    await react(d, '💔', 409)
    await react(c, null)
    await react(a, '🔥')
    assert.equal((await react(d, '💔')).votes.counts.length, 3)
  }
})

test('争议 3 天没人处理，自动按没问题继续结算', async (t) => {
  const {
    users: [a, b],
    db,
  } = await fixture(t, 4734, { DISPUTE_MS: '400' })
  const p = await create(a)
  const x = await submit(b, p)
  await a(p + '/dispute', { ...x, reason: '需要管理员核对交付内容' })
  assert.ok((await b(p)).paused)
  db.exec('update pools set due=1')
  await waitFor(a, p, (v) => !v.paused && v.pools[0].state === 'settled')
  assert.equal(db.prepare('select status from reports where event=?').get(x.id).status, 'cleared')
  assert.deepEqual((await notices(b)).slice(0, 2), ['split:10', 'reviewed:'])
})

test('旧封禁账号的无效表情在升级时清除，保留其他用户的回应', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'owq-ban-'))
  let app = await start(4786, { DATA_DIR: dir })
  t.after(async () => {
    await app.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const a = client(app), b = client(app)
  await a('auth/register', { name: 'Alice', password: 'test-password-only' })
  const user = await b('auth/register', { name: 'Bob', password: 'test-password-only' })
  const path = await create(a)
  await a(path + '/vote', { emoji: '👍' })
  await b(path + '/vote', { emoji: '❤️' })
  await app.stop()
  const db = new DatabaseSync(dir + '/owq.sqlite')
  db.function('fold', { deterministic: true }, (x) => String(x ?? '').toLowerCase())
  db.prepare('update users set banned=1 where id=?').run(user.id)
  db.prepare('update votes set valid=0 where user=?').run(user.id)
  db.exec("delete from meta where key='ban-reactions-v1'")
  db.close()
  app = await start(4786, { DATA_DIR: dir })
  assert.deepEqual((await client(app)(path)).votes.counts, [{ symbol: '👍', count: 1 }])
})
