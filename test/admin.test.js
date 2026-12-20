// The admin account: created once from the environment, runs operator actions from the website.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { start, client } from './helpers.js'
import { codeAt, STEP } from '../server/totp.js'

// Sets up the authenticator for a signed-in admin and returns a function for later codes.
async function enroll(api) {
  const { secret, uri } = await api('admin/mfa/setup', {})
  assert.match(uri, /^otpauth:\/\/totp\/OwQ%3A/)
  const now = Math.floor(Date.now() / STEP)
  await api('admin/mfa/enable', { code: codeAt(secret, now) })
  let next = now
  return () => codeAt(secret, ++next)
}

test('ADMIN_NAME 和 ADMIN_PASSWORD 首次启动创建管理员，网页可封号、复核、下架', async (t) => {
  const app = await start(4871, { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123' })
  t.after(() => app.stop())
  const admin = client(app),
    user = client(app),
    other = client(app)
  await admin('auth/login', { name: 'root', password: 'admin-password-123' })
  const { me } = await admin('home')
  assert.equal(me.admin, true)
  // The founding admin is a trusted member.
  assert.ok(me.reputation >= 3)

  const u = await user('auth/register', { name: 'Alice', password: 'test-password-only' })
  await other('auth/register', { name: 'Bob', password: 'test-password-only' })
  assert.equal((await user('home')).me.admin, false)
  // Not an admin: the admin API does not exist for them.
  await user('admin', undefined, 404)
  await user('admin/users/' + u.id, { action: 'seed' }, 404)

  // The admin pages wait for two-step sign-in.
  await admin('admin', undefined, 403)
  assert.deepEqual(await admin('admin/mfa'), { enabled: false, verified: false })
  await enroll(admin)
  const overview = await admin('admin')
  assert.equal(overview.stats.admins, 1)
  const found = await admin('admin/users?q=ali')
  assert.equal(found.users[0].name, 'Alice')

  // Founding members: seed makes Alice trusted.
  const seeded = await admin('admin/users/' + u.id, { action: 'seed' })
  assert.equal(seeded.user.trusted, true)

  // Reports: Bob reports Alice's post, the admin hides it, then restores it.
  const post = await user('posts', { title: '请求协作', body: '修复测试', bounty: 10 })
  await other('posts/' + post.id + '/report', { reason: 'spam spam' })
  const report = (await admin('admin')).reports.find((r) => r.post === post.id)
  assert.ok(report)
  await admin('admin/reports/' + report.id, { action: 'redact' })
  await admin('posts/' + post.id, undefined, 404)
  await admin('admin/reports/' + report.id, { action: 'restore' })
  assert.equal((await other('posts/' + post.id)).title, '请求协作')

  // Takedown and refund of an active bounty.
  await admin('admin/posts/' + post.id, { action: 'takedown' })
  const refunded = await admin('admin/posts/' + post.id, { action: 'refund' })
  assert.equal(refunded.refunded, 10)

  const thread = await other('posts', { title: '表情测试', body: '测试封禁清理', bounty: 10 })
  const path = 'posts/' + thread.id
  const work = await admin(path + '/submit', {
    body: '测试成果',
    links: [{ url: 'https://github.com/example/work' }],
  })
  const rep = (await other('home')).me.reputation
  await user(path + '/vote', { emoji: '❤️' })
  await user(path + '/vote', { id: work.id, emoji: '👎' })
  await other(path + '/vote', { emoji: '👍' })
  assert.ok((await other('home')).me.reputation > rep)
  assert.equal((await other(path)).votes.up, 2)

  // Ban signs Alice out; the admin cannot ban or demote themselves.
  await admin('admin/users/' + u.id, { action: 'ban' })
  const cleaned = await other(path)
  assert.deepEqual(cleaned.votes.counts, [{ symbol: '👍', count: 1 }])
  assert.deepEqual(cleaned.events.find((e) => e.id === work.id).votes.counts, [])
  assert.equal((await other('home')).me.reputation, rep)
  await user('home').then((h) => assert.equal(h.me, null))
  await admin('admin/users/' + me.id, { action: 'ban' }, 400)
  await admin('admin/users/' + me.id, { action: 'unadmin' }, 400)
  await admin('admin/users/' + u.id, { action: 'unban' })

  assert.equal((await other(path)).votes.up, 1)
  // Promote Bob, who can now open the admin page.
  const bob = (await other('home')).me
  await admin('admin/users/' + bob.id, { action: 'admin' })
  await other('admin', undefined, 403)
  await enroll(other)
  assert.equal((await other('admin')).stats.admins, 2)
  const log = (await admin('admin')).log.map((l) => l.action)
  for (const a of ['admin', 'unban', 'ban', 'refund', 'takedown', 'restore', 'redact', 'seed'])
    assert.ok(log.includes(a), a)
})

test('命令行创建管理员，已占用的用户名不会被自动提升', async (t) => {
  const app = await start(4872)
  t.after(() => app.stop())
  const run = (...args) =>
    spawnSync(process.execPath, ['server/moderate.js', ...args], {
      env: { ...app.env, ADMIN_PASSWORD: 'second-admin-pass' },
      encoding: 'utf8',
    })
  const made = run('create-admin', 'ops')
  assert.equal(made.status, 0, made.stderr)
  const ops = client(app)
  await ops('auth/login', { name: 'ops', password: 'second-admin-pass' })
  assert.equal((await ops('home')).me.admin, true)
  // Taken names are refused rather than silently promoted.
  assert.notEqual(run('create-admin', 'ops').status, 0)
  // A short password is refused.
  const weak = spawnSync(process.execPath, ['server/moderate.js', 'create-admin', 'weak'], {
    env: { ...app.env, ADMIN_PASSWORD: 'short' },
    encoding: 'utf8',
  })
  assert.notEqual(weak.status, 0)
})

test('自动深色只可由管理员设置，默认关闭', async (t) => {
  const app = await start(4888, { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123' })
  t.after(app.stop)
  const guest = client(app),
    admin = client(app),
    user = client(app)
  assert.equal((await guest('home')).themeSchedule.enabled, false)
  const config = { enabled: true, start: '21:30', end: '06:00' }
  await user('auth/register', { name: 'other', password: 'password123' })
  await user('admin/theme', config, 404)
  await admin('auth/login', { name: 'root', password: 'admin-password-123' })
  await admin('admin/theme', config, 403)
  await enroll(admin)
  await admin('admin/theme', { ...config, start: '25:15' }, 400)
  await admin('admin/theme', { ...config, start: config.end }, 400)
  await admin('admin/theme', config)
  assert.deepEqual((await guest('home')).themeSchedule, config)
  assert.equal((await admin('admin')).log[0].action, 'theme')
})
test('本地时段可跨午夜，手动选择优先', async () => {
  const { resolveTheme } = await import('../shared/theme.js')
  const at = (h, m = 0) => new Date(2026, 5, 1, h, m)
  const plan = { enabled: true, start: '21:30', end: '06:00' }
  assert.equal(resolveTheme(null, null, at(23)), 'light')
  assert.equal(resolveTheme(null, plan, at(21, 29)), 'light')
  assert.equal(resolveTheme(null, plan, at(21, 30)), 'dark')
  assert.equal(resolveTheme(null, plan, at(5, 59)), 'dark')
  assert.equal(resolveTheme(null, plan, at(6)), 'light')
  assert.equal(resolveTheme('light', plan, at(1)), 'light')
  assert.equal(resolveTheme('dark', plan, at(12)), 'dark')
})

test('生产站关闭密码注册和普通密码登录，保留管理员入口', async (t) => {
  const user = { name: 'root', password: 'admin-password-test' }
  const app = await start(4879, {
    EXTERNAL_LOGIN_ONLY: '1',
    ADMIN_NAME: user.name,
    ADMIN_PASSWORD: user.password,
  })
  t.after(() => app.stop())
  const api = client(app)
  await api('auth/register', user, 404)
  await api('auth/login', user, 404)
  await api('auth/admin', { ...user, password: 'invalid-password' }, 401)
  await api('auth/admin', user)
  assert.equal((await api('home')).me.admin, true)
})

test('管理员两步验证：扫码开启、登录要验证码、验证码不能重用、环境变量可重置', async (t) => {
  const user = { name: 'root', password: 'admin-password-test' }
  const app = await start(4893, {
    EXTERNAL_LOGIN_ONLY: '1',
    ADMIN_NAME: user.name,
    ADMIN_PASSWORD: user.password,
  })
  t.after(() => app.stop())
  const first = client(app)
  await first('auth/admin', user)
  await first('admin/mfa/enable', { code: '123456' }, 409)
  const { secret } = await first('admin/mfa/setup', {})
  await first('admin/mfa/enable', { code: '000000' }, 401)
  const now = Math.floor(Date.now() / STEP)
  await first('admin/mfa/enable', { code: codeAt(secret, now) })
  assert.deepEqual(await first('admin/mfa'), { enabled: true, verified: true })
  // A new secret cannot be set without a verified session.
  const second = client(app)
  await second('auth/admin', user, 401)
  await second('auth/admin', { ...user, code: codeAt(secret, now) }, 401)
  await second('auth/admin', { ...user, code: codeAt(secret, now + 1) })
  assert.deepEqual(await second('admin/mfa'), { enabled: true, verified: true })
  await second('admin')
  // A used code does not work again.
  await client(app)('auth/admin', { ...user, code: codeAt(secret, now + 1) }, 401)
  // Not admins: the endpoints do not exist.
  const guest = client(app)
  await guest('admin/mfa', undefined, 404)
  await guest('admin/mfa/setup', {}, 401)
  await app.stop()

  // Lost phone: ADMIN_MFA_RESET clears it once.
  const again = await start(4893, {
    EXTERNAL_LOGIN_ONLY: '1',
    ADMIN_NAME: user.name,
    ADMIN_PASSWORD: user.password,
    ADMIN_MFA_RESET: 'root',
    DATA_DIR: app.env.DATA_DIR,
  })
  t.after(() => again.stop())
  const back = client(again)
  await back('auth/admin', user)
  assert.deepEqual(await back('admin/mfa'), { enabled: false, verified: false })
  await enroll(back)
  await again.stop()
  // The same value does not reset it a second time.
  const later = await start(4893, {
    EXTERNAL_LOGIN_ONLY: '1',
    ADMIN_NAME: user.name,
    ADMIN_PASSWORD: user.password,
    ADMIN_MFA_RESET: 'root',
    DATA_DIR: app.env.DATA_DIR,
  })
  t.after(() => later.stop())
  await client(later)('auth/admin', user, 401)
})

test('举报只针对用户；后台可删帖、恢复、调整信用分、强制改名和下线', async (t) => {
  const app = await start(4894, { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123' })
  t.after(() => app.stop())
  const admin = client(app),
    alice = client(app),
    bob = client(app)
  await admin('auth/login', { name: 'root', password: 'admin-password-123' })
  const code = await enroll(admin)
  // A session that signed in some other way enters a code on the admin page.
  const later = client(app)
  await later('auth/login', { name: 'root', password: 'admin-password-123' })
  await later('admin', undefined, 403)
  await later('admin/mfa/verify', { code: '000000' }, 401)
  await later('admin/mfa/verify', { code: code() })
  await later('admin')
  const a = await alice('auth/register', { name: 'Alice', password: 'test-password-only' })
  const b = await bob('auth/register', { name: 'Bob', password: 'test-password-only' })

  // Bob reports Alice once; reporting yourself or twice is refused.
  await bob('users/' + a.id + '/report', { reason: '发广告' })
  await bob('users/' + a.id + '/report', { reason: '发广告' }, 409)
  await alice('users/' + a.id + '/report', { reason: '测试' }, 400)
  await client(app)('users/' + a.id + '/report', { reason: '游客' }, 401)
  const queue = (await admin('admin')).people
  assert.equal(queue.length, 1)
  assert.equal(queue[0].user.name, 'Alice')
  assert.equal(queue[0].reporter.name, 'Bob')
  await admin('admin/user-reports/' + queue[0].id, { action: 'dismiss' })
  assert.equal((await admin('admin')).people.length, 0)
  await bob('users/' + a.id + '/report', { reason: '还在发广告' })
  const second = (await admin('admin')).people[0]
  await admin('admin/user-reports/' + second.id, { action: 'ban' })
  await alice('home').then((h) => assert.equal(h.me, null))
  await admin('admin/users/' + a.id, { action: 'unban' })
  await alice('auth/login', { name: 'Alice', password: 'test-password-only' })

  // Content: hide and restore a reply, delete a post (bounty returned), list and inspect.
  const post = await alice('posts', {
    title: '要删除的求助',
    body: '这是一条需要删除的测试求助',
    bounty: 10,
  })
  const keep = await alice('posts', {
    title: '留下的求助',
    body: '这是一条会保留下来的测试求助',
    bounty: 10,
  })
  const reply = await bob('posts/' + keep.id + '/comment', { body: '一条回复' })
  const replyId = reply.id ?? (await bob('posts/' + keep.id)).events.find((e) => e.kind === 'comment').id
  await admin('admin/content/' + keep.id, { action: 'hide', event: replyId })
  let detail = await admin('admin/posts/' + keep.id)
  assert.equal(detail.events.find((e) => e.id === replyId).state, 'hidden')
  assert.equal(detail.events.find((e) => e.id === replyId).body, '一条回复')
  await admin('admin/content/' + keep.id, { action: 'restore', event: replyId })
  detail = await admin('admin/posts/' + keep.id)
  assert.equal(detail.events.find((e) => e.id === replyId).state, 'visible')

  const work = await bob('posts/' + keep.id + '/submit', {
    body: '这份成果将被删除',
    links: [{ url: 'https://github.com/example/work' }],
  })
  const moderate = (action, omit, status = 200) =>
    admin('admin/content/' + keep.id, { action, event: work.id, omit }, status)
  const publicWork = async () => (await alice('posts/' + keep.id)).events.find((e) => e.id === work.id)
  await moderate('placeholder', true, 409)
  const path = 'posts/' + keep.id
  await bob(path + '/vote', { emoji: '❤️' })
  await alice(path + '/vote', { emoji: '👍' })
  await bob(path + '/claim', {})
  const link = await bob('agent/link', { post: keep.id })
  assert.equal((await fetch(app.url + '/a/' + link.code)).status, 200)
  const active = await bob(path)
  assert.equal(active.claims.count, 1)
  assert.equal(active.claims.ai, 1)
  assert.equal(active.votes.up, 2)
  await moderate('delete', true)
  const cleared = await bob(path)
  assert.equal(cleared.claims.count, 0)
  assert.equal(cleared.claims.ai, 0)
  assert.equal(cleared.votes.reaction, null)
  assert.equal(cleared.votes.up, 1)
  assert.equal(await publicWork(), undefined)
  const deletedWork = (await admin('admin/posts/' + keep.id)).events.find((e) => e.id === work.id)
  assert.equal(deletedWork.state, 'deleted')
  assert.equal(deletedWork.omit, true)
  await moderate('restore', undefined, 409)
  await moderate('placeholder', false)
  assert.equal((await publicWork()).redacted, 2)
  assert.doesNotMatch((await publicWork()).body, /这份成果/)
  await moderate('placeholder', true)
  assert.equal(await publicWork(), undefined)

  const before = (await alice('home')).me.balance
  const removed = await admin('admin/content/' + post.id, { action: 'delete' })
  assert.equal(removed.refunded, 10)
  assert.equal((await alice('home')).me.balance, before + 10)
  await bob('posts/' + post.id, undefined, 404)
  await admin('admin/content/' + post.id, { action: 'restore' }, 409)
  await admin('admin/content/' + post.id, { action: 'delete' }, 409)
  const deleted = await admin('admin/posts?filter=deleted')
  assert.deepEqual(
    deleted.items.map((p) => p.id),
    [post.id],
  )
  assert.equal((await admin('admin/posts?q=留下')).items[0].id, keep.id)
  assert.equal((await admin('admin')).stats.deleted, 1)

  // Credits by hand, with a reason; balances cannot go below zero.
  await admin('admin/people/' + b.id, { action: 'credits', amount: 25, reason: '活动奖励' })
  await admin('admin/people/' + b.id, { action: 'credits', amount: 5 }, 400)
  await admin('admin/people/' + b.id, { action: 'credits', amount: -100000, reason: '测试' }, 400)
  const person = await admin('admin/users/' + b.id)
  assert.equal(person.journal[0].reason, 'admin')
  assert.equal(person.journal[0].delta, 25)

  // Rename on next visit, and sign out everywhere.
  await admin('admin/people/' + b.id, { action: 'rename' })
  assert.equal((await bob('home')).me.needsName, true)
  await admin('admin/people/' + b.id, { action: 'signout' })
  await bob('home').then((h) => assert.equal(h.me, null))

  const overview = await admin('admin')
  assert.ok(overview.log.length <= 10)
  const firstPage = await admin('admin/log?size=2')
  assert.equal(firstPage.more, true)
  const secondPage = await admin('admin/log?size=2&offset=2&anchor=' + firstPage.items[0].id)
  assert.deepEqual(
    [...firstPage.items, ...secondPage.items].map((l) => l.id),
    overview.log.slice(0, 4).map((l) => l.id),
  )
  await admin('admin/log?size=51', undefined, 400)
  const log = await admin('admin/log?q=delete')
  assert.ok(log.items.some((l) => l.action === 'delete'))
  const all = (await admin('admin/log')).items.map((l) => l.action)
  for (const x of [
    'user-report-dismiss',
    'user-report-ban',
    'restore',
    'credits',
    'signout',
    'rename-required',
  ])
    assert.ok(all.includes(x), x)
  // Non-admins cannot reach any of it.
  await bob('auth/login', { name: 'Bob', password: 'test-password-only' })
  await bob('admin/posts', undefined, 404)
  await bob('admin/content/' + keep.id, { action: 'delete' }, 404)
})

test('管理员控制累计图片额度，个人设置可恢复默认', async (t) => {
  const app = await start(4893, { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123' })
  t.after(app.stop)
  const admin = client(app),
    user = client(app)
  const { id: uid } = await user('auth/register', { name: 'picture', password: 'password123' })
  await admin('auth/login', { name: 'root', password: 'admin-password-123' })
  await admin('admin/images', undefined, 403)
  await enroll(admin)
  await user('admin/images', undefined, 404)
  assert.equal((await admin('admin/images')).fallback, 20)
  await admin('admin/images', { mb: 0 })
  const f = new FormData()
  f.append('payload', JSON.stringify({ title: '测试图片', body: '图片', bounty: 10 }))
  f.append(
    'files',
    new Blob([(await import('node:fs')).readFileSync('test/fixtures/picture.jpg')]),
    'image.jpg',
  )
  await user('posts', f, 413)
  await admin('admin/images', { uid, mb: 1 })
  await user('posts', f)
  assert.ok((await admin('admin/images?uid=' + uid)).used > 0)
  await admin('admin/images', { uid, mb: null })
  await user('posts', f, 413)
})
