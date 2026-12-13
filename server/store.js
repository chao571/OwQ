import { databaseName } from './database-name.js'
import { trust, syncTrust } from './trust.js'
import { database, env } from './common.js'
export const { one, all, run, exec, atomic, close } = database(databaseName())
exec(`
create table if not exists users(
 id integer primary key,name text unique collate nocase,password text,avatar integer,
 github text unique,login text,secret text,wallet text,challenge text,expires integer,seen integer default 0);
create table if not exists sessions(id text primary key, user integer references users, expires integer, oauth text, deadline integer);
create table if not exists posts(
 id integer primary key,owner integer references users,title text,body text,tags text,link text,
 mode text,price integer,private integer,repo text,project text,created integer,state text default 'open',
 accepted integer,orderId text unique,payMode text,refund text,decision text);
create table if not exists members(post integer references posts,user integer references users,primary key(post,user));
create table if not exists saves(post integer references posts,user integer references users,primary key(post,user));
create table if not exists events(
 id integer primary key,post integer references posts,user integer references users,kind text,body text,link text,
 pr text,created integer,dest text);
create index if not exists post_events on events(post,created);
create index if not exists recent on posts(created desc);
create index if not exists user_events on events(user,created);
create table if not exists files(id integer primary key,post integer references posts,event integer references events,name text,data blob);
create index if not exists bypost on files(post);
create table if not exists meta(key text primary key,value text);
`)
export const person = (id) => one('select id,name,avatar,login from users where id=?', id)
export function linksOf(row) {
  return [...new Set([row.link, ...JSON.parse(row.links || '[]')].filter(Boolean))]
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
export function filesByDMs(dmIds) {
  const map = new Map()
  if (!dmIds.length) return map
  for (const row of all(
    "select id,dm,name,mime,bytes,1 preview from files where dm in (select value from json_each(?)) and mime='image/webp' order by id",
    JSON.stringify(dmIds),
  )) {
    const { dm, ...item } = row
    if (!map.has(dm)) map.set(dm, [])
    map.get(dm).push(item)
  }
  return map
}
export const activity = (
  id,
  user,
  kind,
  body = '',
  link = '',
  pr = null,
  dest = null,
  time = Date.now(),
) =>
  run(
    'insert into events(post,user,kind,body,link,pr,created,dest) values(?,?,?,?,?,?,?,?)',
    id,
    user,
    kind,
    body,
    link,
    pr ? JSON.stringify(pr) : null,
    time,
    dest,
  ).lastInsertRowid
export const access = `(p.hidden=0 and (p.private=0 or p.owner=? or exists(select 1 from members m where m.post=p.id and m.user=?)))`
export const visible = (id, u) => one('select p.* from posts p where p.id=? and ' + access, id, u, u)
// Project a page of already-authorized rows in four bounded queries.
// Keep the same projection for /posts and /posts/:id. Never expose order secrets.
export function summaries(rows, uid) {
  if (!rows.length) return []
  const ids = JSON.stringify(rows.map((p) => p.id))
  const entries = new Map(
    rows.map(({ owner, refund, decision, orderId, payMode, ledgerSeq, ...p }) => [
      p.id,
      {
        ...p,
        links: linksOf(p),
        tags: (p.tags || '').split(',').filter(Boolean),
        project: JSON.parse(p.project),
        pending: !!decision && p.state === 'open',
        people: [],
        awards: [],
        comments: 0,
        works: 0,
        prs: 0,
        recognized: 0,
      },
    ]),
  )
  for (const { post, saved, cover, ...owner } of all(
    `select p.id post,u.id,u.name,u.avatar,u.login,
    exists(select 1 from saves s where s.post=p.id and s.user=?) saved,
    (select f.id from files f where f.post=p.id and f.event is null and (f.thumb is not null or f.mime='image/webp') order by f.id limit 1) cover
    from posts p join users u on p.owner=u.id where p.id in (select value from json_each(?))`,
    uid,
    ids,
  ))
    Object.assign(entries.get(post), { owner, saved: !!saved, cover: cover ?? undefined })
  for (const { post, ...stats } of all(
    `select e.post, count(r.event) recognized,count(*) filter(where e.kind='submit') works,
      count(*) filter(where e.kind='comment') comments,
      count(distinct json_extract(e.pr,'$.number')) filter(where e.pr is not null) prs
    from events e left join recognition r on e.id=r.event
    where e.post in (select value from json_each(?)) and e.redacted=0 group by e.post`,
    ids,
  ))
    Object.assign(entries.get(post), stats)
  for (const { post, ...person } of all(
    `select e.post,u.id,u.name,u.avatar,u.login from events e
    join users u on e.user=u.id where e.post in (select value from json_each(?))
    and e.redacted=0 and e.kind in ('join','submit') group by e.post,e.user order by min(e.id)`,
    ids,
  )) {
    const item = entries.get(post)
    if (item.owner.id !== person.id) item.people.push(person)
  }
  for (const { post, ...award } of all(
    `select a.post,a.event id,a.cents from awards a join events e on a.event=e.id
    where a.post in (select value from json_each(?)) and e.redacted=0 order by a.event`,
    ids,
  ))
    entries.get(post).awards.push(award)
  return [...entries.values()].map((p) => ({ ...p, preview: p.cover }))
}

// v2 keeps the v1 accepted pointer for the single bounty recipient only.
exec(`
create table if not exists recognition(event integer primary key references events, at integer not null);
create table if not exists reports(id integer primary key,post integer references posts, event integer default 0, reporter integer references users,reason text,created integer,status text default 'open',reviewed integer,unique(post,event,reporter));
create table if not exists flags(post integer references posts, event integer, reason text, primary key(post,event,reason));
create table if not exists work(post integer references posts,kind text, due integer, attempts integer default 0, primary key(post,kind));
create table if not exists insights(post integer references posts,kind text,value text,primary key(post,kind));
create table if not exists deliveries(id text primary key, at integer);
create index if not exists event_kind on events(kind,created);
`)
export function migrate() {
  atomic(() => {
    exec(`create table if not exists direct_messages(
 id integer primary key,sender integer not null references users,recipient integer not null references users,
 post integer references posts,body text not null,links text not null default '[]',created integer not null,read_at integer,
 hidden integer not null default 0,check(sender!=recipient));
create index if not exists dm_to on direct_messages(recipient,sender,id);
create index if not exists dm_from on direct_messages(sender,recipient,id);
create index if not exists dm_unread on direct_messages(recipient,read_at);
create table if not exists blocks(blocker integer references users,blocked integer references users,created integer,primary key(blocker,blocked));
create table if not exists dm_reports(id integer primary key,dm integer unique references direct_messages,reason text,created integer);
create table if not exists defaults_reviewed(post integer references posts,user integer references users,ref text not null,primary key(post,user));
create table if not exists credit_flags(post integer references posts,event integer references events,reason text,primary key(event,reason));`)
    if (all('pragma table_info(deliveries)').some((c) => c.name === 'key'))
      exec('alter table deliveries rename column key to id')
    if (all('pragma foreign_key_list(flags)').some((c) => c.from === 'event'))
      exec(`insert or ignore into credit_flags select * from flags;
        drop table flags;
        create table flags(post integer references posts,event integer,reason text,primary key(post,event,reason));`)
    for (const [table, fields] of Object.entries({
      users: [
        "bio text default ''",
        "tools text default ''",
        "links text default '[]'",
        "contact text default ''",
        'wallet text',
        'challenge text',
        'expires integer',
        'recovery text',
        "email text default ''",
        "webhook text default ''",
        `alerts text default '["submit","comment","accept","mention"]'`,
      ],
      recognition: ['thanked integer', 'received integer'],
      reports: ["status text default 'open'", 'reviewed integer'],
      work: ['generation integer default 0'],
      posts: [
        "links text default '[]'",
        "currency text default 'USD'",
        'settlement text',
        'ledgerSeq integer default 0',
        "mode text default 'direct'",
        'accepted integer',
        'orderId text',
        'payMode text',
        'refund text',
        'decision text',
        'updated integer',
        'terms text',
        'hidden integer default 0',
      ],
      events: [
        "links text default '[]'",
        'dest text',
        'updated integer',
        'replyTo integer references events',
        'parent integer references events',
        'knowledge text',
        'stage text',
        'fingerprint text',
        'redacted integer default 0',
      ],
      files: [
        'dm integer references direct_messages',
        'mime text',
        'objectKey text',
        'thumb blob',
        'digest text',
        'bytes integer',
      ],
    })) {
      const existing = all('pragma table_info(' + table + ')')
      for (const field of fields)
        if (!existing.some((c) => field.startsWith(c.name + ' ')))
          exec('alter table ' + table + ' add column ' + field)
    }
    exec(`create unique index if not exists orders on posts(orderId) where orderId is not null;
 create index if not exists dm_files on files(dm) where dm is not null;
 update posts set mode='free' where price=0 and mode='direct' and orderId is null;
 create index if not exists fingerprints on events(fingerprint);
 insert or ignore into recognition(event,at) select e.id,coalesce((select max(created) from events where post=p.id and kind='accept'),e.created) from posts p join events e on p.accepted=e.id and p.id=e.post where e.kind='submit';
 update posts set accepted=null where mode='free' and state='done';
 update posts set terms=body where price>0 and terms is null;
 create index if not exists active_posts on posts(private,hidden,created desc,id desc);
 create index if not exists owner_index on posts(owner,created desc);
 create index if not exists activity_index on events(post,user,kind,redacted);
 create index if not exists recent_events on events(created desc);
 create index if not exists pr_index on events(post) where pr is not null;
 create index if not exists project_index on posts(json_extract(project,'$.id')) where hidden=0;
 create index if not exists parent_index on events(parent);
 create index if not exists reviews_by_reporter on reports(reporter,id);

 create index if not exists files_object on files(objectKey) where objectKey is not null;
 create index if not exists request_cover on files(post,id) where event is null and thumb is not null;
 create index if not exists visible_work on events(kind,created desc,id desc) where redacted=0;
 create index if not exists user_memberships on members(user,post);
 create index if not exists files_event on files(event);
 create index if not exists file_digest on files(digest);
 create index if not exists scheduled on work(due);
 create index if not exists delivery_time on deliveries(at);
 create index if not exists sessions_expire on sessions(expires);
 create index if not exists sessions_user on sessions(user);
 create index if not exists event_flags on flags(event);
 create table if not exists invitations(post integer primary key references posts, digest text unique not null);
 create table if not exists github_flow(digest text primary key,session text,expires integer,returnTo text,popup integer);
 create table if not exists mentions(event integer references events,user integer references users, primary key(user,event));
 create index if not exists mention_event on mentions(event);
 create table if not exists revisions(post integer primary key references posts,version integer not null);
 create table if not exists awards(post integer references posts,event integer primary key references events,cents integer not null check(cents>0));
 create index if not exists post_awards on awards(post);
 insert or ignore into awards select p.id,e.id,p.price*100 from posts p join events e on p.accepted=e.id and e.post=p.id where p.price>0 and e.kind='submit';
 create table if not exists post_requests(user integer references users,key text,digest text,post integer references posts,created integer,primary key(user,key));
 create index if not exists requests_age on post_requests(created);
 create table if not exists sources(event integer references events,source integer references events,primary key(event,source));
 create index if not exists cited on sources(source);
 insert or ignore into sources select id,parent from events where parent is not null;
 create table if not exists appeals(id integer primary key,report integer unique references reports,author integer references users,reason text,created integer,status text default 'open',reviewed integer);
 create table if not exists ai_daily(day text,tier text,calls integer default 0,pending integer default 0,errors integer default 0,hits integer default 0,input integer default 0,output integer default 0,unmetered integer default 0,nanousd integer default 0,unpriced integer default 0,primary key(day,tier));
 create table if not exists ai_cache(key text primary key,post integer references posts,value text,expires integer);
 create index if not exists cache_expiry on ai_cache(expires);
 create table if not exists failed_work(post integer references posts,kind text,at integer,primary key(post,kind));
 create table if not exists pending_objects(key text primary key,at integer);
 create table if not exists pr_history(event integer references events,sha text,state text,ci text,at integer,primary key(event,at));
 insert or ignore into pr_history select id,json_extract(pr,'$.sha'),json_extract(pr,'$.state'),json_extract(pr,'$.ci'),coalesce(json_extract(pr,'$.at'),created) from events where pr is not null and redacted=0 and not exists(select 1 from pr_history h where h.event=events.id);
 `)
    exec(`create table if not exists notices(id integer primary key,user integer references users,post integer references posts,event integer references events,kind text,created integer);
          create index if not exists inbox on notices(user,id);`)
    if (!one("select 1 from meta where key='integrated-v1'")) {
      if (one("select 1 from sqlite_master where name='pr_queue'"))
        exec(
          `insert or ignore into work(post,kind,due) select e.post,'github-'||e.id,q.at from pr_queue q join events e on q.event=e.id where e.redacted=0;`,
        )
      if (one("select 1 from sqlite_master where name='tag_queue'") && (env.DECISION_KEY || env.AI_KEY))
        run(
          'insert or ignore into work(post,kind,due) select post,?,0 from tag_queue',
          env.DECISION_KEY ? 'classify' : 'tags',
        )
      if (one("select 1 from sqlite_master where name='calls'"))
        exec(`insert or ignore into ai_daily(day,tier,calls) select day,'AI',n from calls;
        insert or ignore into meta select 'usage-'||day,cast(n as text) from calls;`)
      // Refactor used the same flag for moderation and voluntary deletion.
      if (!one("select 1 from sqlite_master where name='invites'")) {
        exec(`update events set redacted=2 where redacted=1 and body='[已删除 / Deleted]';
          update posts set hidden=2 where hidden=1 and not exists(select 1 from meta where key='moderated-'||posts.id||'-0') and not exists(select 1 from reports where post=posts.id and status='redact');`)
      }
      if (one("select 1 from sqlite_master where name='invites'")) {
        exec(`insert or ignore into invitations select post,digest from invites;
        update reports set status='redact' where exists(select 1 from events where events.id=reports.event and redacted=1) or (coalesce(event,0)=0 and exists(select 1 from posts where posts.id=reports.post and hidden=1));
        update reports set event=0 where event is null;
        update users set seen=coalesce((select max(created) from notices where user=users.id and id<=users.seen),0);
        insert or ignore into mentions(event,user) select n.event,n.user from notices n join events e on e.id=n.event where n.kind='comment' and instr(lower(e.body),'@'||lower((select name from users where id=n.user)))>0;`)
      }
      exec(`update users set alerts='["submit","comment","accept","mention","dm"]'
        where email='' and webhook='' and alerts in ('[]','["submit","comment","accept","mention"]','["submit","comment","accept","dm"]','["submit","comment","accept"]');
        create trigger if not exists integrated_alerts after insert on users when new.email='' and new.webhook='' and json_array_length(new.alerts)<5
        begin update users set alerts='["submit","comment","accept","mention","dm"]' where id=new.id; end;
        insert into meta values('integrated-v1','1');`)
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

    // A transaction rolls back its invalidation too. Covers background jobs and moderation.
    for (const [table, key, changes] of [
      ['events', 'post', ['insert', 'update']],
      ['posts', 'id', ['update']],
      ['insights', 'post', ['insert', 'delete']],
    ]) {
      for (const op of changes)
        exec(`create trigger if not exists live_${table}_${op} after ${op} on ${table} begin
        insert into revisions values(${op === 'delete' ? 'old' : 'new'}.${key},1) on conflict(post) do update set version=version+1;
      end;`)
    }
  })
}

// Negative rowids identify the request, positive rowids identify individual contributions.
// Separate rows avoid rebuilding an entire thread for every new contribution.
export function indexContent() {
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

// The two clients used different names for the same GitHub fields.
export function pullSnapshot(value) {
  const pr = JSON.parse(value)
  return (
    pr && {
      ...pr,
      branch: pr.branch ?? pr.head?.ref,
      head: pr.head ?? { ref: pr.branch },
      files: pr.files ?? pr.changed_files,
      changed_files: pr.changed_files ?? pr.files,
    }
  )
}
