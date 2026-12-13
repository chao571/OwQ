import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createHash, scryptSync } from 'node:crypto'
import { start, client } from './helpers.js'

const digest = (value) => createHash('sha256').update(value).digest('hex')
const schema = (name) =>
  readFileSync('test/fixtures/' + (name === 'community' ? 'latest' : 'ref8') + '.sql', 'utf8')
function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'owq-migration-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  return dir
}
function legacy(dir, name) {
  const db = new DatabaseSync(join(dir, name + '.sqlite'))
  db.exec(schema(name))
  db.exec(`insert into users(id,name) values(1,'Original'),(2,'Other');
 insert into posts(id,owner,title,body,tags,price,mode,private,created,link,repo)
 values(1,1,'Index recall','Benchmark a bilingual index','AI',0,'free',0,1000,'',''),(2,2,'Invisible','Private','',0,'free',1,1000,'','');
 insert into events(id,post,user,kind,body,created,link) values(10,1,2,'submit','first solution',2000,''),(11,1,2,'submit','second solution',3000,'');
 insert into sources values(11,10);
 insert into recognition(event,at) values(11,20000);
 insert into posts(id,owner,title,body,tags,price,mode,private,created,link,repo,orderId,payMode,refund,decision)
 values(3,1,'Paid','Escrow','',20,'escrow',0,123,'','','07028134-f551-4898-becb-e1982636f58e','sandbox','sandbox-1','accept-12');
 insert into events(id,post,user,kind,body,created,dest) values(12,3,2,'submit','paid',3000,'sandbox-2');
 insert into recognition(event,at) values(12,20000);
 insert into deliveries values('signed-hook',1234);`)
  const oldDraft = {
    title: 'Index recall',
    body: 'Benchmark a bilingual index',
    tags: ['AI'],
    terms: '',
    link: '',
    links: [],
    mode: 'direct',
    repo: '',
    price: 0,
    currency: 'USD',
    private: false,
  }
  if (name === 'community')
    db.prepare('insert into post_requests values(?,?,?,?,?)').run(
      1,
      'retry-token',
      digest(JSON.stringify([oldDraft, null])),
      1,
      Date.now(),
    )
  const pass = scryptSync('12345678', 'salt', 64, { N: 32768, maxmem: 67108864 }).toString('hex')
  db.prepare('update users set password=? where id=1').run('salt:' + pass)
  if (name === 'community') {
    db.exec(`update users set bio='developer',email='x@example.org',alerts='[]' where id=1;
 insert into direct_messages(id,sender,recipient,body,created) values(10,2,1,'retained chat',1000);
 update recognition set thanked=30000,received=40000 where event=11;
 update events set links='["https://example.org"]' where id=11;
 insert into flags values(1,11,'instant recognition');`)
    db.prepare('insert into invites values(2,?)').run(digest('a'.repeat(48)))
  } else
    db.exec(
      `insert into flags values(1,0,'model review');insert into insights values(1,'summary','historical result');`,
    )
  db.close()
}
for (const [i, name] of ['owq', 'community'].entries())
  test(
    'upgrade twice in place from ' + name + ' with credentials, live decisions and related data',
    async (t) => {
      const dir = directory(t)
      legacy(dir, name)
      for (let n = 0; n < 2; n++) {
        const app = await start(4240 + i * 4 + n * 2, { DATA_DIR: dir })
        try {
          const a = client(app)
          await a('auth/login', { name: 'Original', password: '12345678' })
          const home = await a('home')
          assert.equal(home.me.id, 1)
          assert.equal((await a('posts?q=solution')).items[0].title, 'Index recall')
          const post = await a('posts/1')
          assert.equal(post.events[1].sources[0].id, 10)
          assert.equal((await a('posts/3')).pending, true)
          if (name === 'community') {
            assert.equal(
              (
                await a(
                  'posts',
                  { title: 'Index recall', body: 'Benchmark a bilingual index', tags: ['AI'] },
                  200,
                  { 'Idempotency-Key': 'retry-token' },
                )
              ).id,
              1,
            )
            assert.equal((await a('messages/2')).items[0].body, 'retained chat')
            assert.deepEqual((await a('settings')).alerts, [])
            assert.equal(post.events[1].received, 40000)
            assert.deepEqual(post.events[1].links, ['https://example.org'])
            assert.equal((await a('invite/' + 'a'.repeat(48), {})).id, 2)
          } else assert.equal(post.insights.summary, 'historical result')
          await a('messages/2', { body: 'new chat ' + n })
          await a('posts/1/comment', { body: 'compatible ' + n })
        } finally {
          await app.stop()
        }
      }
      const db = new DatabaseSync(join(dir, name + '.sqlite'))
      try {
        assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok')
        assert.deepEqual(db.prepare('pragma foreign_key_check').all(), [])
        assert.equal(db.prepare('select decision from posts where id=3').get().decision, 'accept-12')
        assert.equal(db.prepare('select dest from events where id=12').get().dest, 'sandbox-2')
        assert.equal(db.prepare('select id from deliveries').get().id, 'signed-hook')
        if (name === 'owq')
          assert.ok(db.prepare("select 1 from flags where reason='model review'").get())
      } finally {
        db.close()
      }
    },
  )
test('offline snapshot is non-destructive, refuses overwrite, and ambiguous stores require explicit selection', (t) => {
  const dir = directory(t)
  legacy(dir, 'owq')
  const src = join(dir, 'owq.sqlite'),
    before = readFileSync(src)
  const run = (args, options) =>
    spawnSync(process.execPath, args, { encoding: 'utf8', env: { DATA_DIR: dir, ...options } })
  const imported = run(['server/import.js'])
  assert.equal(imported.status, 0, imported.stderr)
  assert.deepEqual(readFileSync(src), before)
  assert.notEqual(run(['server/import.js']).status, 0)
  const inspect = [
    '--input-type=module',
    '-e',
    "import {databaseName} from './server/database-name.js';console.log(databaseName())",
  ]
  assert.match(run(inspect).stdout, /community/)
  const db = new DatabaseSync(join(dir, 'community.sqlite'))
  db.exec('pragma user_version=0')
  db.close()
  assert.match(run(inspect).stderr, /Ambiguous/)
  assert.match(run(inspect, { OWQ_DATABASE: 'owq' }).stdout, /owq/)
})

test('community-only configuration cannot enable escrow without payment credentials', async (t) => {
  const site = await start(4250, { PAY_MODE: '', PAY_SECRET: '' })
  t.after(site.stop)
  const member = client(site)
  await member('auth/register', { name: 'Community', password: 'test-secret-pass' })
  assert.equal((await member('home')).escrow, null)
  await member('posts', {
    title: 'Paper',
    body: 'Peer review',
    price: 4,
    currency: 'CNY',
    terms: 'feedback',
  })
  await member('posts', { title: 'No credentials', body: 'Peer review', price: 4, mode: 'escrow' }, 400)
  await member('posts/1/edit', { mode: 'escrow', currency: 'USD' }, 400)
  await member('challenge', {}, 409)
  assert.equal((await member('users/1')).credit, 100)
  assert.equal((await member('transparency')).funds, null)
})

test('dev prefers demo when both demo databases contain users and allows explicit selection', (t) => {
  const dir = directory(t)
  const choose = (value = '') =>
    spawnSync(
      process.execPath,
      ['-e', "import {databaseName} from './server/database-name.js';console.log(databaseName())"],
      {
        env: {
          ...process.env,
          DEMO: '1',
          DATA_DIR: dir,
          OWQ_DATABASE: 'community',
          OWQ_DEMO_DATABASE: value,
        },
        encoding: 'utf8',
      },
    )
  for (const name of ['community-demo', 'demo']) {
    const db = new DatabaseSync(join(dir, name + '.sqlite'))
    db.exec('CREATE TABLE users(id INTEGER); INSERT INTO users VALUES(1)')
    db.close()
    assert.equal(choose().stdout.trim(), name)
  }
  assert.equal(choose('community-demo').stdout.trim(), 'community-demo')
  assert.notEqual(choose('owq').status, 0)
})
