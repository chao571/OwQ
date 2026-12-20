// Regression tests for the risks found in the December 2026 review.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { start, client } from './helpers.js'
const draft = { title: '请求协作', body: '修复测试', bounty: 10 }
const create = async (a) => 'posts/' + (await a('posts', draft)).id
const submit = (a, path) =>
  a(path + '/submit', { links: [{ url: 'https://github.com/owq/test' }], body: '验证结果' })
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

test('运营可下架带赏池的内容并退款', async (t) => {
  const {
    app,
    users: [a, b, c],
  } = await setup(t, 4854, { NOTICE_MS: 60000 })
  const p = await create(a)
  await submit(b, p)
  const id = +p.split('/')[1]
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

test('封禁精确限制注册和最近地址，保留同网登录及邻近地址注册，解封解除限制', async (t) => {
  const { app, db } = await setup(
    t,
    4787,
    {
      PROXY_HOPS: '1',
      GOOGLE_CLIENT_ID: 'o',
      GOOGLE_CLIENT_SECRET: 'g',
    },
    0,
  )
  const ip = (address) => ({ 'X-Forwarded-For': address })
  const first = ip('203.0.113.5')
  const next = ip('2001:db8::1')
  const credentials = (name) => ({ name, password: 'test-password-only' })
  const a = client(app)
  const u = await a('auth/register', credentials('First'), 200, first)
  await client(app)('auth/register', credentials('Friend'), 200, first)
  await a('home', undefined, 200, next)
  moderate(app, 'ban', u.id)
  const register = (headers, status) =>
    client(app)('auth/register', credentials('Another'), status, headers)
  await register(ip('::ffff:203.0.113.5'), 403)
  await register(ip('2001:db8:0:0::1'), 403)
  await client(app)('auth/login', credentials('Friend'), 200, first)
  await client(app)('auth/register', credentials('Neighbor'), 200, ip('203.0.113.6'))
  const guest = client(app)
  const { url } = await guest('oauth/google', { returnTo: '/account' }, 200, first)
  const state = new URL(url).searchParams.get('state')
  const result = await guest.request(
    'oauth/google/callback?state=' + state + '&code=ok',
    undefined,
    first,
  )
  assert.match(result.headers.get('location'), /google-error=/)
  assert.equal(db.prepare('select count(*) n from users').get().n, 3)
  // A legacy ban has no address until a verified sign-in attempt.
  db.prepare('delete from signup_ips where user=?').run(u.id)
  await client(app)('auth/login', { ...credentials('First'), password: 'wrong-password' }, 401, first)
  assert.equal(db.prepare('select 1 from signup_ips where user=?').get(u.id), undefined)
  await client(app)('auth/login', credentials('First'), 403, first)
  await register(first, 403)
  moderate(app, 'unban', u.id)
  await register(first, 200)
})
