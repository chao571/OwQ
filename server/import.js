// Explicit, one-time copy. The old database is never modified.
import { existsSync } from 'node:fs'
import { env, check, hash } from './common.js'
import { one, all, atomic, exec, run } from './store.js'
import { prepare } from './storage.js'
const file = (env.DATA_DIR || 'data') + '/owq.sqlite'
check(env.DEMO !== '1' && existsSync(file), 'Expected the previous owq.sqlite in DATA_DIR')
const version = one('pragma user_version').user_version
check(version !== 3, 'Already imported')
if (version !== 2) {
  run('attach database ? as legacy', file)
  atomic(() => {
    check(!one('select 1 from users'), 'Import into an empty community database')
    for (const [table, columns, where] of [
      ['users', 'id,name,password,recovery,avatar,github,login,secret'],
      ['posts', 'id,owner,title,body,tags,link,price,terms,private,repo,project,created,state,hidden'],
      ['members', 'post,user'],
      ['saves', 'post,user'],
      [
        'events',
        'id,post,user,kind,body,link,pr,created,stage,knowledge,redacted',
        "where kind in ('comment','submit','join')",
      ],
      ['recognition', 'event,at'],
      ['sources', 'event,source'],
      ['reports', 'id,post,event,reporter,reason,created'],
    ])
      exec(`insert into ${table}(${columns}) select ${columns} from legacy.${table} ${where || ''}`)
    exec(
      "update posts set terms=coalesce(terms,''),state=case when state='open' then 'open' else 'done' end",
    )
    exec(
      'insert into files(id,post,event,name,data,objectKey,thumb,digest,bytes) select id,post,event,name,data,objectKey,thumb,digest,bytes from legacy.files',
    )
    // Preserve immutable addresses and decisions when importing a payment-capable main database.
    if (all('pragma legacy.table_info(posts)').some((c) => c.name === 'orderId')) {
      exec(`update users set wallet=(select wallet from legacy.users u where u.id=users.id);
       update posts set (mode,orderId,payMode,refund,decision,accepted)=
       (select mode,orderId,payMode,refund,decision,accepted from legacy.posts p where p.id=posts.id);
       update events set dest=(select dest from legacy.events e where e.id=events.id);
       insert into awards select a.post,a.event,a.cents from legacy.awards a join events e on e.id=a.event;
       insert into pr_history select h.event,h.sha,h.state,h.ci,h.at from legacy.pr_history h join events e on e.id=h.event;`)
    }
    exec("update files set mime='image/webp' where thumb is not null and objectKey is not null")
    exec('pragma user_version=2')
  })
  exec('detach database legacy')
}
for (const { id } of all('select id from files where data is not null')) {
  const { name, data } = one('select name,data from files where id=?', id)
  const f = await prepare(name, Buffer.from(data)).catch((e) => {
    if (e.codeHTTP) return { thumb: null, mime: null }
    throw e
  })
  run(
    'update files set thumb=?,mime=?,bytes=?,digest=? where id=?',
    f.thumb,
    f.mime,
    data.length,
    hash(data),
    id,
  )
}
check(!one('pragma foreign_key_check'), 'Import integrity error')
exec('pragma user_version=3')
console.log('Imported', one('select count(*) posts from posts'))
