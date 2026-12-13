import { database, env } from './common.js'
export const { one, all, run, exec, atomic } = database(env.DEMO === '1' ? 'demo' : 'owq')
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
    rows.map(({ owner, refund, decision, orderId, payMode, ...p }) => [
      p.id,
      {
        ...p,
        tags: p.tags.split(',').filter(Boolean),
        project: JSON.parse(p.project),
        pending: !!decision && p.state === 'open',
        people: [],
        awards: [],
        comments: 0,
        prs: 0,
        recognized: 0,
      },
    ]),
  )
  for (const { post, saved, cover, ...owner } of all(
    `select p.id post,u.id,u.name,u.avatar,u.login,
    exists(select 1 from saves s where s.post=p.id and s.user=?) saved,
    (select f.id from files f where f.post=p.id and f.event is null and f.thumb is not null order by f.id limit 1) cover
    from posts p join users u on p.owner=u.id where p.id in (select value from json_each(?))`,
    uid,
    ids,
  ))
    Object.assign(entries.get(post), { owner, saved: !!saved, cover: cover ?? undefined })
  for (const { post, ...stats } of all(
    `select e.post, count(r.event) recognized,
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
  return [...entries.values()]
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
    for (const [table, fields] of Object.entries({
      users: [
        'recovery text',
        "email text default ''",
        "webhook text default ''",
        `alerts text default '["submit","comment","accept","mention"]'`,
      ],
      work: ['generation integer default 0'],
      posts: ['updated integer', 'terms text', 'hidden integer default 0'],
      events: [
        'updated integer',
        'replyTo integer references events',
        'parent integer references events',
        'knowledge text',
        'stage text',
        'fingerprint text',
        'redacted integer default 0',
      ],
      files: ['objectKey text', 'thumb blob', 'digest text', 'bytes integer'],
    })) {
      const existing = all('pragma table_info(' + table + ')')
      for (const field of fields)
        if (!existing.some((c) => field.startsWith(c.name + ' ')))
          exec('alter table ' + table + ' add column ' + field)
    }
    exec(`create index if not exists fingerprints on events(fingerprint);
 insert or ignore into recognition select e.id,coalesce((select max(created) from events where post=p.id and kind='accept'),e.created) from posts p join events e on p.accepted=e.id and p.id=e.post where e.kind='submit';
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
 insert or ignore into pr_history select id,json_extract(pr,'$.sha'),json_extract(pr,'$.state'),json_extract(pr,'$.ci'),json_extract(pr,'$.at') from events where pr is not null and redacted=0 and not exists(select 1 from pr_history h where h.event=events.id);
 `)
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
