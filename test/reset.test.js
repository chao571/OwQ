import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { start, client } from './helpers.js'

const admin = { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123' }
test('一次性清空：先备份数据库和图片，再只留管理员，并发出 4 个 demo', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'owq-reset-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const bucket = join(dir, 'bucket')
  // A site with members, a request, a result, a discussion and a stored picture.
  let app = await start(4721, { ...admin, DATA_DIR: dir })
  const a = client(app),
    b = client(app)
  await a('auth/register', { name: 'Alice', password: 'test-password-only' })
  await b('auth/register', { name: 'Bob', password: 'test-password-only' })
  const { id } = await a('posts', { title: '旧求助', body: '旧内容旧内容', bounty: 10, links: [] })
  const work = await b('posts/' + id + '/submit', { body: '旧成果', links: [] })
  await a('posts/' + id + '/accept', { id: work.id })
  // A second round built on that result: rounds and results then point at each other.
  await a('posts/' + id + '/relay', { parent: work.id, bounty: 10 })
  await b('posts/' + id + '/comment', { body: '旧讨论' })
  await app.stop()
  mkdirSync(join(bucket, 'owq'), { recursive: true })
  writeFileSync(join(bucket, 'owq', 'old-picture'), 'picture-bytes')

  app = await start(4722, { ...admin, DATA_DIR: dir, OWQ_RESET: 'once', OWQ_RESET_FOLDER: bucket })
  try {
    const guest = client(app)
    const home = await guest('posts')
    assert.deepEqual(
      home.items.map((p) => p.demo),
      [1, 1, 1, 1],
    )
    assert.equal((await guest('wishes')).items.length, 4)
  } finally {
    await app.stop()
  }

  const label = 'backup/' + new Date().toISOString().slice(0, 10) + '-prereset'
  const report = JSON.parse(readFileSync(join(bucket, label, 'report.json'), 'utf8'))
  assert.equal(report.error, undefined)
  assert.ok(report.backedUp && report.done)
  assert.equal(report.demos.length, 4)
  const saved = JSON.parse(readFileSync(join(bucket, label, 'database.json'), 'utf8'))
  assert.equal(saved.tables.users.length, 3)
  assert.equal(saved.tables.posts.length, 1)
  assert.equal(readFileSync(join(bucket, label, 'owq', 'old-picture'), 'utf8'), 'picture-bytes')
  assert.ok(!existsSync(join(bucket, 'owq', 'old-picture')))

  const db = new DatabaseSync(join(dir, 'owq.sqlite'))
  try {
    assert.deepEqual(
      db.prepare('select name,admin from users').all().map((u) => [u.name, u.admin]),
      [['root', 1]],
    )
    assert.equal(db.prepare("select count(*) n from posts where demo=0").get().n, 0)
    assert.equal(db.prepare("select count(*) n from events where kind<>'post'").get().n, 0)
    assert.deepEqual(db.prepare('pragma foreign_key_check').all(), [])
    const u = db.prepare('select * from users').get()
    const sums = db
      .prepare('select sum(delta) d,sum(held) h,sum(rep) r from journal where user=?')
      .get(u.id)
    assert.deepEqual([u.balance, u.frozen, u.reputation], [sums.d, sums.h, sums.r])
    assert.equal(u.frozen, 40)
    // The trigger that keeps the ledger immutable is back.
    assert.throws(() => db.exec('delete from journal'))
  } finally {
    db.close()
  }
  // Starting again with the same secret does nothing.
  app = await start(4723, { ...admin, DATA_DIR: dir, OWQ_RESET: 'once', OWQ_RESET_FOLDER: bucket })
  assert.equal((await client(app)('posts')).items.length, 4)
  await app.stop()
})
