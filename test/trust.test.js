import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
test('credit components, distinct peers, concentration, cycles, reused work, wallet and moderation', async (t) => {
  const app = await start(4076)
  t.after(app.stop)
  const [a, b, c, d] = Array.from({ length: 4 }, () => client(app))
  for (const [i, user] of [a, b, c, d].entries())
    await user('auth/register', { name: 'Peer' + i, password: '12345678' })
  const db = new DatabaseSync(app.env.DATA_DIR + '/community.sqlite')
  t.after(() => db.close())
  const credit = async (id) => (await a('users/' + id)).trust
  assert.equal((await credit(1)).total, 100)
  let sequence = 0
  async function accept(owner, helper, body = 'different work ' + ++sequence) {
    const path = 'posts/' + (await owner('posts', { title: 'task', body: 'help' })).id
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
      .prepare('select distinct reason from flags')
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
