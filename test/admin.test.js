// The admin account: created once from the environment, runs operator actions from the website.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { start, client } from './helpers.js'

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

  // Ban signs Alice out; the admin cannot ban or demote themselves.
  await admin('admin/users/' + u.id, { action: 'ban' })
  await user('home').then((h) => assert.equal(h.me, null))
  await admin('admin/users/' + me.id, { action: 'ban' }, 400)
  await admin('admin/users/' + me.id, { action: 'unadmin' }, 400)
  await admin('admin/users/' + u.id, { action: 'unban' })

  // Promote Bob, who can now open the admin page.
  const bob = (await other('home')).me
  await admin('admin/users/' + bob.id, { action: 'admin' })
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
