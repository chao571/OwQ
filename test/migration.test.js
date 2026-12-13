import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
test('copy previous community records, keep old file, rebuild previews and prevent accidental overwrite', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'owq-import-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'owq.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`
 create table users(id,name,password,recovery,avatar,github,login,secret);
 create table posts(id,owner,title,body,tags,link,price,terms,private,repo,project,created,state,hidden);
 create table members(post,user);
 create table saves(post,user);
 create table events(id,post,user,kind,body,link,pr,created,stage,knowledge,redacted);
 create table recognition(event,at);
 create table sources(event,source);
 create table reports(id,post,event,reporter,reason,created);
 create table files(id,post,event,name,data,objectKey,thumb,digest,bytes);
 alter table posts add column orderId text;
 alter table posts add column mode text;
 alter table posts add column payMode text;
 alter table posts add column refund text;
 alter table posts add column decision text;
 alter table posts add column accepted integer;
 alter table events add column dest text;
 alter table users add column wallet text;
 create table awards(post,event,cents);
 create table pr_history(event,sha,state,ci,at);
 insert into users(id,name) values(1,'Owner'),(2,'Guest');
 insert into posts values(3,1,'Poster','lake photo','Art','',0,null,1,'',null,123,'open',0,'order-id','escrow','sandbox','sandbox-1',null,9);
 insert into members values(3,2);
 insert into events(id,post,user,kind,body,created,redacted) values(8,3,2,'submit','first',234,0),(9,3,2,'submit','final',345,0);
 update events set dest='sandbox-2' where id=9;
 insert into awards values(3,9,300);
 insert into pr_history values(9,'before','open','success',450);
 insert into sources values(9,8);
 insert into recognition values(9,456);`)
  db.prepare("insert into files(id,post,name,data) values(5,3,'lake.jpg',?)").run(
    readFileSync('server/lake.jpg'),
  )
  db.prepare("insert into files(id,post,name,data) values(6,3,'old.html',?)").run(Buffer.from('<html>'))
  db.close()
  const before = readFileSync(file)
  const run = (script) =>
    spawnSync(process.execPath, [script], {
      env: { PATH: process.env.PATH, DATA_DIR: dir },
      encoding: 'utf8',
      timeout: 15000,
    })
  assert.match(run('server/web.js').stderr, /npm run migrate/)
  const imported = run('server/import.js')
  assert.equal(imported.status, 0, imported.stderr)
  assert.deepEqual(readFileSync(file), before)
  const copy = new DatabaseSync(join(dir, 'community.sqlite'), { readOnly: true })
  assert.equal(copy.prepare('pragma integrity_check').get().integrity_check, 'ok')
  assert.deepEqual(copy.prepare('pragma foreign_key_check').all(), [])
  assert.equal(copy.prepare("select post from docs where docs match 'poster'").get().post, 3)
  assert.equal(
    copy.prepare('select mime from files where id=5 and length(thumb)>0').get().mime,
    'image/webp',
  )
  assert.equal(
    copy.prepare('select source from sources join recognition using(event) where event=9').get().source,
    8,
  )
  assert.equal(
    copy.prepare('select user from posts join members on posts.id=members.post where private=1').get()
      .user,
    2,
  )
  assert.equal(copy.prepare('select mime from files where id=6').get().mime, null)
  assert.equal(copy.prepare('select orderId from posts where id=3').get().orderId, 'order-id')
  assert.equal(copy.prepare('select cents from awards where event=9').get().cents, 300)
  assert.equal(copy.prepare('select dest from events where id=9').get().dest, 'sandbox-2')
  assert.equal(copy.prepare('select sha from pr_history where event=9').get().sha, 'before')
  copy.close()
  assert.match(run('server/import.js').stderr, /Already imported/)
})
