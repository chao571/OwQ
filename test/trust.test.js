import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
const normalized = (s) => s.toLowerCase()
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
test('credit components, distinct peers, concentration, cycles, reused work, wallet and moderation', async (t) => {
  const app = await start(4076)
  t.after(app.stop)
  const [a, b, c, d] = Array.from({ length: 4 }, () => client(app))
  for (const [i, user] of [a, b, c, d].entries())
    await user('auth/register', { name: 'Peer' + i, password: '1234567890' })
  const db = new DatabaseSync(app.env.DATA_DIR + '/owq.sqlite')
  t.after(() => db.close())
  const credit = async (id) => (await a('users/' + id)).trust
  assert.equal((await credit(1)).total, 100)
  let sequence = 0
  async function accept(owner, helper, body = 'different work ' + ++sequence) {
    const path = 'posts/' + (await owner('posts', { title: 'task', body: 'help' })).id
    db.prepare('update posts set created=created-20000 where id=?').run(+path.split('/')[1])
    const entry = await helper(path + '/submit', { body })
    await owner(path + '/accept', entry)
    await owner(path + '/close', {})
    return { path, ...entry }
  }
  const first = await accept(a, b)
  await accept(a, b)
  assert.equal((await credit(2)).total, 115)
  assert.equal((await credit(1)).total, 110)
  await accept(c, b)
  assert.equal((await credit(2)).parts.accepted, 21)
  await accept(b, c)
  assert.equal((await credit(2)).parts.accepted, 15)
  assert.equal((await credit(3)).total, 100)
  await accept(a, b)
  await accept(a, b)
  assert.equal((await credit(2)).total, 100)
  const dup = await accept(d, b, 'different work 1')
  assert.equal((await credit(2)).total, 100)
  const reasons = () =>
    db
      .prepare('select distinct reason from credit_flags')
      .all()
      .map((r) => r.reason)
  for (const flag of ['repeated work', 'reciprocal recognition', 'concentrated recognition'])
    assert.ok(reasons().includes(flag))
  const other = await accept(a, d)
  db.prepare("update events set dest='same' where id in (?,?)").run(first.id, other.id)
  assert.equal((await credit(4)).total, 100)
  assert.ok(reasons().includes('shared payout wallet'))
  await a(dup.path + '/report', { id: dup.id, reason: 'violation' })
  const cli = (action) =>
    execFileSync(process.execPath, ['server/moderate.js', action, '1'], { env: app.env })
  cli('hide')
  assert.equal((await credit(2)).parts.moderation, -20)
  cli('restore')
  assert.equal((await credit(2)).parts.moderation, 0)
})

test('credit uses PR, link and image identity, invalidates GitHub cache, excludes triangles and instant accepts', async (t) => {
  const app = await start(4183)
  t.after(app.stop)
  const [a, b, c, d] = Array.from({ length: 4 }, () => client(app))
  for (const [i, u] of [a, b, c, d].entries())
    await u('auth/register', { name: 'User' + i, password: 'testpassword' })
  const db = new DatabaseSync(app.env.DATA_DIR + '/owq.sqlite')
  db.function('fold', { deterministic: true }, normalized)
  t.after(() => db.close())
  const credit = async (id) => (await a('users/' + id)).trust
  async function accept(owner, user, body, { instant = false, pr, links = [], digest } = {}) {
    const { id } = await owner('posts', { title: 'test', body: 'detail' })
    const path = 'posts/' + id
    if (!instant) db.prepare('update posts set created=created-20000 where id=?').run(id)
    const entry = await user(path + '/submit', { body, links })
    if (digest)
      db.prepare('insert into files(post,event,digest) values(?,?,?)').run(id, entry.id, digest)
    if (pr) {
      db.prepare("update posts set repo='a/b' where id=?").run(id)
      db.prepare('update events set pr=? where id=?').run(
        JSON.stringify({ number: pr, sha: 'test', authorId: 1, state: 'merged' }),
        entry.id,
      )
    }
    await owner(path + '/accept', entry)
    await owner(path + '/close', {})
  }
  await accept(a, b, 'first')
  assert.equal((await credit(2)).total, 115)
  await accept(b, c, 'second')
  await accept(c, a, 'third')
  for (const id of [1, 2, 3]) assert.equal((await credit(id)).total, 100)
  await accept(a, d, 'instant', { instant: true })
  assert.equal((await credit(4)).total, 100)
  const reasons = (r) => db.prepare('select count(*) n from credit_flags where reason=?').get(r).n
  assert.equal(reasons('triangular recognition'), 3)
  assert.equal(reasons('instant recognition'), 1)
  await accept(a, d, '见 PR', { pr: 1 })
  await accept(b, d, '见 PR', { pr: 2 })
  await accept(c, d, '见链接', { links: ['https://example.org/1'] })
  await accept(c, d, '见链接', { links: ['https://example.org/2'] })
  await accept(b, d, '截图', { digest: 'image-a' })
  await accept(b, d, '截图', { digest: 'image-b' })
  const score = await credit(4)
  assert.equal(score.counts.merged, 2)
  assert.equal(score.counts.accepted, 3)
  assert.equal(reasons('repeated work'), 0)
  db.prepare("update users set github='123' where id=4").run()
  assert.equal((await credit(4)).total, score.total + 20)
})
