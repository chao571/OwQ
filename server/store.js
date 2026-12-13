import { trust, syncTrust } from './trust.js'
import { database, env } from './common.js'
export const { one, all, run, exec, atomic, close } = database(
  env.DEMO === '1' ? 'community-demo' : 'community',
)
exec(`
create table if not exists users(
 id integer primary key,name text unique collate nocase,password text,recovery text,avatar integer,github text unique,login text,secret text,
 bio text default '',tools text default '',links text default '[]',contact text default '',
 email text default '',webhook text default '',alerts text default '["submit","comment","accept","dm"]',seen integer default 0);
create table if not exists sessions(id text primary key,user integer references users,expires integer);
create index if not exists sessions_user on sessions(user);
create index if not exists expiry on sessions(expires);
create table if not exists oauth(state text primary key,session text,expires integer,returnTo text);
create table if not exists posts(
 id integer primary key,owner integer references users,title text,body text,tags text,link text default '',
 price integer default 0,currency text default 'USD',terms text default '',private integer default 0,repo text default '',project text,
 created integer,updated integer,state text default 'open',hidden integer default 0);
create index if not exists recent on posts(private,hidden,created desc,id desc);
create index if not exists owned on posts(owner,created desc);
create table if not exists members(post integer references posts,user integer references users,primary key(post,user));
create index if not exists members_user on members(user,post);
create table if not exists invites(post integer primary key references posts,digest text unique);
create table if not exists saves(post integer references posts,user integer references users,primary key(post,user));
create index if not exists saves_user on saves(user,post);
create table if not exists events(
 id integer primary key,post integer references posts,user integer references users,kind text,body text,link text default '',
 pr text,created integer,updated integer,stage text,knowledge text,redacted integer default 0);
create index if not exists post_events on events(post,kind,created);
create index if not exists events_post_active on events(post,redacted,kind,created,id);
create index if not exists events_gallery on events(kind,redacted,created desc);
create index if not exists user_events on events(user,created);
create table if not exists sources(event integer references events,source integer references events,primary key(event,source));
create index if not exists cited on sources(source);
create table if not exists recognition(event integer primary key references events,at integer not null,thanked integer,received integer);
create table if not exists files(id integer primary key,post integer references posts,event integer references events,name text,data blob,objectKey text,thumb blob,digest text,bytes integer,mime text);
create index if not exists bypost on files(post,event);
create index if not exists byevent on files(event);
create table if not exists pending_objects(key text primary key,at integer);
create table if not exists reports(id integer primary key,post integer references posts,event integer, reporter integer references users,reason text,created integer,unique(post,event,reporter));
create table if not exists notices(id integer primary key,user integer references users,post integer references posts,event integer references events,kind text,created integer);
create index if not exists inbox on notices(user,id);
create table if not exists post_requests(user integer references users,key text,digest text,post integer references posts,created integer,primary key(user,key));
create table if not exists translations(key text primary key,value text,expires integer);
create table if not exists calls(day text primary key,n integer);
create table if not exists tag_queue(post integer primary key references posts);
`)
if (!all('pragma table_info(oauth)').some((column) => column.name === 'returnTo'))
  exec('alter table oauth add column returnTo text')
exec(`
create table if not exists direct_messages(
 id integer primary key,sender integer not null references users,recipient integer not null references users,
 post integer references posts,body text not null,links text not null default '[]',created integer not null,read_at integer,
 hidden integer not null default 0,check(sender!=recipient));
create index if not exists dm_to on direct_messages(recipient,sender,id);
create index if not exists dm_from on direct_messages(sender,recipient,id);
create index if not exists dm_unread on direct_messages(recipient,read_at);
create table if not exists blocks(blocker integer references users,blocked integer references users,created integer,primary key(blocker,blocked));
create table if not exists dm_reports(id integer primary key,dm integer unique references direct_messages,reason text,created integer);
create table if not exists deliveries(key text primary key,at integer);
create table if not exists pr_history(event integer references events,sha text,state text,ci text,at integer,primary key(event,at));
create table if not exists pr_queue(event integer primary key references events,at integer,attempt integer default 0);
create table if not exists awards(post integer references posts,event integer primary key references events,cents integer not null check(cents>0));
create index if not exists post_awards on awards(post);
create table if not exists flags(post integer references posts,event integer references events,reason text,primary key(event,reason));
create table if not exists defaults_reviewed(post integer references posts,user integer references users,ref text not null,primary key(post,user));
`)
atomic(() => {
  for (const [table, fields] of Object.entries({
    users: ['wallet text', 'challenge text', 'expires integer'],
    posts: [
      "links text default '[]'",
      "mode text default 'direct'",
      'accepted integer',
      'orderId text',
      'payMode text',
      'refund text',
      'decision text',
      'settlement text',
      'ledgerSeq integer default 0',
    ],
    events: ["links text default '[]'", 'replyTo integer references events', 'dest text'],
    files: ['dm integer references direct_messages'],
  })) {
    const cols = all('pragma table_info(' + table + ')')
    for (const field of fields)
      if (!cols.some((c) => c.name === field.split(' ')[0]))
        exec('alter table ' + table + ' add column ' + field)
  }
  exec(`create unique index if not exists orders on posts(orderId) where orderId is not null;
 create index if not exists dm_files on files(dm) where dm is not null;
 insert or ignore into pr_history select id,json_extract(pr,'$.sha'),json_extract(pr,'$.state'),json_extract(pr,'$.ci'),coalesce(json_extract(pr,'$.at'),created) from events where pr is not null and not exists(select 1 from pr_history h where h.event=events.id);`)
})
export function linksOf(row) {
  return [...new Set([row.link, ...JSON.parse(row.links || '[]')].filter(Boolean))]
}

// Existing SQLite tables retain their original column default. Preserve configured opt-outs.
if (!one("select 1 from sqlite_master where type='trigger' and name='default_dm'"))
  exec(`create trigger if not exists default_dm after insert on users when new.alerts='["submit","comment","accept"]' and new.email='' and new.webhook=''
 begin update users set alerts=json_insert(alerts,'$[#]','dm') where id=new.id; end;
update users set alerts=json_insert(alerts,'$[#]','dm') where alerts='["submit","comment","accept"]' and email='' and webhook='';`)
export const access = `(p.hidden=0 and (p.private=0 or p.owner=? or exists(select 1 from members m where m.post=p.id and m.user=?)))`
export const visible = (id, u) => one('select p.* from posts p where p.id=? and ' + access, id, u, u)
// Negative rowids identify the request, positive rowids identify individual contributions.
// Separate rows avoid rebuilding an entire thread for every new contribution.
function indexContent() {
  atomic(() => {
    if (one("select 1 from sqlite_master where name='docs'")) return
    const post = (a) =>
      `-${a}.id,${a}.id,fold(${a}.title),fold(${a}.tags),fold(coalesce(${a}.repo,'')||' '||${a}.body)`
    const work = (a) =>
      `${a}.id,${a}.post,'','',fold(${a}.body||' '||coalesce((select group_concat(atom,' ') from json_tree(${a}.knowledge) where type='text'),''))`
    exec(`create virtual table docs using fts5(post unindexed,title,tags,body,tokenize='trigram');
   insert into docs(rowid,post,title,tags,body) select ${post('p')} from posts p where p.hidden=0;
   insert into docs(rowid,post,title,tags,body) select ${work('e')} from events e where e.kind='submit' and e.redacted=0;`)
    for (const [table, fields, key, values, visible] of [
      ['posts', 'title,tags,repo,body,hidden', '-old.id', post('new'), 'new.hidden=0'],
      [
        'events',
        'body,knowledge,redacted',
        'old.id',
        work('new'),
        "new.kind='submit' and new.redacted=0",
      ],
    ]) {
      const insert = `insert into docs(rowid,post,title,tags,body) select ${values} where ${visible};`
      const remove = `delete from docs where rowid=${key};`
      exec(`create trigger ${table}_add after insert on ${table} begin ${insert} end;
    create trigger ${table}_change after update of ${fields} on ${table} begin ${remove} ${insert} end;
    create trigger ${table}_remove after delete on ${table} begin ${remove} end;`)
    }
  })
}
export function activeSession(req) {
  return !!one(
    'select 1 from sessions where user=? and id=? and expires>?',
    req.uid,
    req.sid,
    Date.now(),
  )
}
indexContent()
export function person(id) {
  const row = one('select id,name,avatar,login from users where id=?', id)
  return row && { ...row, credit: trust(id).total }
}
export function people(ids) {
  const unique = [...new Set(ids.filter(Boolean))]
  const map = new Map()
  if (!unique.length) return map
  syncTrust()
  for (const row of all(
    'select id,name,avatar,login from users where id in (select value from json_each(?))',
    JSON.stringify(unique),
  ))
    map.set(row.id, { ...row, credit: trust(row.id, true).total })
  return map
}
export const files = (post, event = null) =>
  all(
    "select id,name,bytes,mime from files where post=? and event is ? and dm is null and mime='image/webp'",
    post,
    event,
  )
export function filesByEvents(eventIds) {
  const map = new Map()
  if (!eventIds.length) return map
  for (const row of all(
    "select id,event,name,bytes,mime from files where event in (select value from json_each(?)) and dm is null and mime='image/webp' order by id",
    JSON.stringify(eventIds),
  )) {
    const { event, ...item } = row
    if (!map.has(event)) map.set(event, [])
    map.get(event).push(item)
  }
  return map
}
export function filesByDMs(dmIds) {
  const map = new Map()
  if (!dmIds.length) return map
  for (const row of all(
    "select id,dm,name,mime,bytes from files where dm in (select value from json_each(?)) and mime='image/webp' order by id",
    JSON.stringify(dmIds),
  )) {
    const { dm, ...item } = row
    if (!map.has(dm)) map.set(dm, [])
    map.get(dm).push(item)
  }
  return map
}
export function summary(p, u) {
  const { orderId, payMode, refund, decision, ledgerSeq, accepted, ...safe } = p
  return {
    ...safe,
    mode: p.price ? p.mode : 'free',
    links: linksOf(p),
    owner: person(p.owner),
    tags: [...new Set(p.tags.split(',').filter(Boolean))],
    project: JSON.parse(p.project),
    saved: !!u && !!one('select 1 from saves where post=? and user=?', p.id, u),
    preview: one(
      "select id from files where post=? and event is null and dm is null and mime='image/webp' limit 1",
      p.id,
    )?.id,
    ...one(
      "select count(*) filter(where kind='submit') works,count(*) filter(where kind='comment') comments from events where post=? and redacted=0",
      p.id,
    ),
  }
}
export function summaries(posts, u) {
  if (!posts.length) return []
  const ids = JSON.stringify(posts.map((p) => p.id))
  const owners = people(posts.map((p) => p.owner))
  const saved = u
    ? new Set(
        all(
          'select post from saves where user=? and post in (select value from json_each(?))',
          u,
          ids,
        ).map((r) => r.post),
      )
    : new Set()
  const previews = new Map(
    all(
      "select post,min(id) id from files where post in (select value from json_each(?)) and event is null and dm is null and mime='image/webp' group by post",
      ids,
    ).map((r) => [r.post, r.id]),
  )
  const counts = new Map(
    all(
      "select post,count(*) filter(where kind='submit') works,count(*) filter(where kind='comment') comments from events where post in (select value from json_each(?)) and redacted=0 group by post",
      ids,
    ).map((r) => [r.post, r]),
  )
  return posts.map((p) => {
    const { orderId, payMode, refund, decision, ledgerSeq, accepted, ...safe } = p
    const c = counts.get(p.id)
    return {
      ...safe,
      mode: p.price ? p.mode : 'free',
      links: linksOf(p),
      owner: owners.get(p.owner),
      tags: [...new Set(p.tags.split(',').filter(Boolean))],
      project: JSON.parse(p.project),
      saved: saved.has(p.id),
      preview: previews.get(p.id),
      works: c?.works || 0,
      comments: c?.comments || 0,
    }
  })
}
// Invalidate once for any scoring input, including command line moderation in another process.
exec(`create index if not exists manual_post_penalty on posts(owner) where hidden=1;
create index if not exists manual_work_penalty on events(user) where redacted=1;
create index if not exists manual_dm_penalty on direct_messages(sender) where hidden=1;
create table if not exists credit_version(id integer primary key,n integer);
insert or ignore into credit_version values(1,0);
create trigger if not exists credit_github after update of github on users when new.github is not old.github begin update credit_version set n=n+1; end;
create trigger if not exists credit_links after update of links,link on events when new.kind='submit' begin update credit_version set n=n+1; end;
create trigger if not exists credit_digest after update of digest on files when new.event is not null begin update credit_version set n=n+1; end;`)
for (const [table, changes] of Object.entries({
  events: 'body,pr,dest,redacted',
  posts: 'state,hidden,settlement',
  recognition: 'at',
  awards: 'cents',
  defaults_reviewed: 'ref',
  direct_messages: 'hidden',
})) {
  for (const op of table === 'direct_messages'
    ? ['update of hidden']
    : ['insert', 'delete', 'update of ' + changes])
    exec(`create trigger if not exists credit_${table}_${op.split(' ')[0]} after ${op} on ${table}
 ${table === 'events' ? 'when ' + (op === 'delete' ? 'old' : 'new') + ".kind='submit'" : ''}
 begin update credit_version set n=n+1; end`)
}
