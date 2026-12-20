import { databaseName } from './database-name.js'
import { creditSchema } from './rules.js'
import { resources } from './resources.js'
import { database, env } from './common.js'
export const { one, all, run, exec, atomic, close } = database(databaseName())
exec(`
create table if not exists users(
 id integer primary key,name text unique collate nocase,password text,avatar integer,
 github text unique,login text,secret text,seen integer default 0);
create table if not exists sessions(id text primary key, user integer references users, expires integer, oauth text, deadline integer);
create table if not exists posts(
 id integer primary key,owner integer references users,title text,body text,tags text,link text,
 private integer,repo text,project text,created integer,state text default 'open',
 accepted integer);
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
// Project only the public image. Never attach linked account records to public profiles.
const photoSQL = `case when u.photo_file is not null then '/api/preview/'||u.photo_file
when coalesce(u.avatar,0)=0 then
(select a.avatar from oauth_accounts a where a.user_id=u.id and a.avatar like 'https://%'
order by a.created desc,a.provider limit 1) end as photo`
export const person = (id) =>
  one(`select id,name,avatar,login,reputation/10 reputation,${photoSQL} from users u where id=?`, id)
export function linksOf(row) {
  return [...new Set([row.link, ...JSON.parse(row.links || '[]')].filter(Boolean))]
}

export function people(ids) {
  const unique = [...new Set(ids.filter(Boolean))]
  const map = new Map()
  if (!unique.length) return map

  for (const row of all(
    `select id,name,avatar,login,reputation/10 reputation,${photoSQL} from users u where id in (select value from json_each(?))`,
    JSON.stringify(unique),
  ))
    map.set(row.id, row)
  return map
}
export function filesByDMs(dmIds) {
  const map = new Map()
  if (!dmIds.length) return map
  for (const row of all(
    "select id,dm,name,mime,bytes,width,height,1 preview from files where dm in (select value from json_each(?)) and (mime in ('image/png','image/jpeg','image/webp','image/gif') and digest is not null) order by id",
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
// Use an explicit field list for authorized rows, including older databases.
// Keep the same projection for /posts and /posts/:id.
export function summaries(rows, uid) {
  if (!rows.length) return []
  const ids = JSON.stringify(rows.map((p) => p.id))
  const entries = new Map(
    rows.map(
      ({
        id,
        title,
        body,
        created,
        updated,
        last_contribution,
        repo,
        project,
        state,
        private: isPrivate,
        tags,
        accepted,
        ...row
      }) => [
        id,
        {
          id,
          title,
          body,
          created,
          lastActivity: last_contribution ?? created,
          updated,
          repo,
          state,
          private: isPrivate,
          restricted: false,
          example: !!row.example,
          demo: row.demo || 0,
          accepted,
          links: resources(row),
          tags: (tags || '').split(',').filter(Boolean),
          project: JSON.parse(project),

          people: [],
          pools: [],
          comments: 0,
          works: 0,
          prs: 0,
          recognized: 0,
        },
      ],
    ),
  )
  // Non-public posts have no AI button; the contact itself is only in the detail view.
  for (const { post } of all(
    'select post from post_contacts where post in (select value from json_each(?))',
    ids,
  ))
    entries.get(post).restricted = true
  for (const { post, saved, cover, ...owner } of all(
    `select p.id post,u.id,u.name,u.avatar,${photoSQL},u.login,
    exists(select 1 from saves s where s.post=p.id and s.user=?) saved,
    (select f.id from files f where f.post=p.id and f.event is null and (f.thumb is not null or (f.mime='image/webp' or (f.id>cast((select value from meta where key='images-original-v1') as integer) and f.mime in ('image/png','image/jpeg','image/gif') and f.digest is not null))) order by f.id limit 1) cover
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
    `select e.post,u.id,u.name,u.avatar,${photoSQL},u.login from (
      select post,user,min(id) first_id from events indexed by public_participants
      where post in (select value from json_each(?)) and redacted=0 and kind in ('join','submit')
      group by post,user
    ) e join users u on e.user=u.id order by e.first_id`,
    ids,
  )) {
    const item = entries.get(post)
    if (item.owner.id !== person.id) item.people.push(person)
  }
  for (const pool of all(
    'select * from pools where post in(select value from json_each(?)) order by id',
    ids,
  ))
    entries.get(pool.post).pools.push(pool)
  for (const p of entries.values()) {
    p.bounty = Math.max(0, ...p.pools.filter((b) => b.state === 'open').map((b) => b.amount))
    p.original = p.pools.find((b) => !b.parent)?.amount || 0
    p.answer = one(
      "select e.id,substr(e.body,1,140) excerpt from events e left join recognition r on e.id=r.event where e.post=? and e.redacted=0 and e.kind='submit' order by r.at desc,e.id desc limit 1",
      p.id,
    )
    p.votes = votesFor(p.id, 0, uid)
    p.claims = claimStatus(p.id, uid)
  }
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

create table if not exists credit_flags(post integer references posts,event integer references events,reason text,primary key(event,reason));`)
    if (all('pragma table_info(deliveries)').some((c) => c.name === 'key'))
      exec('alter table deliveries rename column key to id')
    if (all('pragma foreign_key_list(flags)').some((c) => c.from === 'event'))
      exec(`insert or ignore into credit_flags select * from flags;
        drop table flags;
        create table flags(post integer references posts,event integer,reason text,primary key(post,event,reason));`)
    for (const [table, fields] of Object.entries({
      sessions: ['oauth text', 'mfa integer not null default 0'],
      users: [
        'photo_file integer',
        'is_example integer not null default 0',
        "bio text default ''",
        "tools text default ''",
        "links text default '[]'",
        "contact text default ''",
        'balance integer not null default 0',
        'frozen integer not null default 0 check(frozen>=0)',
        'reputation integer not null default 0 check(reputation>=0)',
        'recovery text',
        "email text default ''",
        "webhook text default ''",
        `alerts text default '["submit","comment","accept","mention"]'`,
        'banned integer not null default 0',
        'admin integer not null default 0',
        'needs_name integer not null default 0',
        'totp text',
        'totp_on integer not null default 0',
        'totp_step integer not null default 0',
      ],
      recognition: ['thanked integer', 'received integer'],
      reports: ["status text default 'open'", 'reviewed integer'],
      work: ['generation integer default 0'],
      posts: [
        "links text default '[]'",
        'accepted integer',
        'last_contribution integer',
        'updated integer',
        'example integer default 0',

        'hidden integer default 0',
      ],
      events: [
        "links text default '[]'",
        'pool integer references pools',
        'disputed integer',
        'method text',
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
        'width integer',
        'height integer',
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
    exec(
      ` insert or ignore into recognition(event,at) select e.id,e.created from posts p join events e on p.accepted=e.id and p.id=e.post where e.kind='submit';`,
    )
    creditSchema({ one, run, exec })
    exec(`create index if not exists dm_files on files(dm) where dm is not null;
 create index if not exists fingerprints on events(fingerprint);

 create index if not exists active_posts on posts(private,hidden,created desc,id desc);
 create index if not exists owner_index on posts(owner,created desc);
 create index if not exists activity_index on events(post,user,kind,redacted);
 create index if not exists public_participants on events(post,user,id) where redacted=0 and kind in ('join','submit');
 create index if not exists visible_submissions on events(post,id) where redacted=0 and kind='submit';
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
 insert or ignore into meta(key,value) select 'images-original-v1',coalesce(max(id),0) from files;
 create table if not exists link_cards(url text primary key,kind text not null,provider text not null,data text not null,updated integer not null);
 create index if not exists link_cards_updated on link_cards(updated);
 create table if not exists translations(target_key text not null,lang text not null,text_hash text not null,translated text not null,updated integer not null,primary key(target_key,lang,text_hash));
 create table if not exists oauth_accounts(provider text not null,provider_id text not null,user_id integer not null references users(id),login text,email text,avatar text,trust_level integer,created integer not null,primary key(provider,provider_id),unique(user_id,provider));
 update users set is_example=1 where is_example=0 and bio='Demo account · 示例账号'
 and password is null and github is null and not exists(select 1 from oauth_accounts where user_id=users.id)
 and id in (select e.user from events e join posts p on p.id=e.post where p.example=1);
 create table if not exists oauth_flows(digest text primary key,provider text not null,session text,verifier text not null,expires integer not null,return_to text not null,popup integer not null);
 create index if not exists oauth_flows_expires on oauth_flows(expires);
 insert into oauth_accounts(provider,provider_id,user_id,login,created)
 select 'github',github,id,login,unixepoch()*1000 from users u where github is not null and github!=''
 and not exists(select 1 from oauth_accounts a where a.provider='github' and a.provider_id=u.github and a.user_id=u.id);
 create table if not exists github_flow(digest text primary key,session text,expires integer,returnTo text,popup integer);
 create table if not exists mentions(event integer references events,user integer references users, primary key(user,event));
 create index if not exists mention_event on mentions(event);
 create table if not exists signup_ips(user integer primary key references users on delete cascade,initial text not null,recent text not null);
 create index if not exists signup_initial on signup_ips(initial);
 create index if not exists signup_recent on signup_ips(recent);
 create table if not exists revisions(post integer primary key references posts,version integer not null);
 create table if not exists post_requests(user integer references users,key text,digest text,post integer references posts,created integer,primary key(user,key));
 create index if not exists requests_age on post_requests(created);
 create table if not exists sources(event integer references events,source integer references events,primary key(event,source));
 create index if not exists cited on sources(source);
 insert or ignore into sources select id,parent from events where parent is not null;
 create table if not exists appeals(id integer primary key,report integer unique references reports,author integer references users,reason text,created integer,status text default 'open',reviewed integer);
 create table if not exists failed_work(post integer references posts,kind text,at integer,primary key(post,kind));
 create table if not exists pending_objects(key text primary key,at integer);
 create table if not exists pr_history(event integer references events,sha text,state text,ci text,at integer,primary key(event,at));
 insert or ignore into pr_history select id,json_extract(pr,'$.sha'),json_extract(pr,'$.state'),json_extract(pr,'$.ci'),coalesce(json_extract(pr,'$.at'),created) from events where pr is not null and redacted=0 and not exists(select 1 from pr_history h where h.event=events.id);
 `)
    exec(
      'create table if not exists image_usage(uid integer primary key, used integer not null default 0, mb integer)',
    )
    if (!one("select 1 from meta where key='image-usage-v1'")) {
      exec(`insert into image_usage(uid,used)
        select coalesce(d.sender,e.user,p.owner) as uploader,sum(coalesce(f.bytes,length(f.data),0))
        from files f left join direct_messages d on d.id=f.dm left join events e on e.id=f.event
        left join posts p on p.id=f.post where uploader is not null group by uploader;
        insert into meta(key,value) values('image-usage-v1','1');`)
    }
    exec(`create table if not exists notices(id integer primary key,user integer references users,post integer references posts,event integer references events,kind text,created integer);
          create index if not exists inbox on notices(user,id);`)
    exec(`create table if not exists accepted_copy(event integer primary key references events,body text not null,links text,at integer not null);
    create index if not exists entries_by_round on events(pool,user,kind);
    create index if not exists notices_by_post on notices(post,user);
    create index if not exists current_claims on claims(post,expires);
    `)
    // Points and amounts for notices about rounds, e.g. a share of a split bounty.
    if (!all('pragma table_info(notices)').some((c) => c.name === 'detail'))
      exec('alter table notices add column detail text')
    if (!one("select 1 from meta where key='integrated-v1'")) {
      if (one("select 1 from sqlite_master where name='pr_queue'"))
        exec(
          `insert or ignore into work(post,kind,due) select e.post,'github-'||e.id,q.at from pr_queue q join events e on q.event=e.id where e.redacted=0;`,
        )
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
    // Keep latest-first reads indexed, including older posts with fresh replies.
    const visibleContribution = "redacted=0 and kind in ('comment','submit')"
    const latest = `(select max(created) from events where post=posts.id and ${visibleContribution})`
    exec(
      `create index if not exists thread_activity on events(post,created desc) where ${visibleContribution};`,
    )
    if (!one("select 1 from meta where key='activity-backfill-v1'")) {
      exec(`update posts set last_contribution=${latest}
        where id in (select post from events where ${visibleContribution});
        insert into meta(key,value) values('activity-backfill-v1','1');`)
    }
    exec(`create index if not exists latest_posts on posts(private,hidden,coalesce(last_contribution,created) desc,id desc);
      create trigger if not exists bump_thread after insert on events
      when new.redacted=0 and new.kind in ('comment','submit') begin
        update posts set last_contribution=new.created where id=new.post
          and new.created>coalesce(last_contribution,created);
      end;
      create trigger if not exists restore_thread_order after update of redacted on events
      when old.redacted<>new.redacted and new.kind in ('comment','submit') begin
        update posts set last_contribution=${latest} where id=new.post;
      end;
      create trigger if not exists remove_thread_activity after delete on events
      when old.redacted=0 and old.kind in ('comment','submit') begin
        update posts set last_contribution=${latest} where id=old.post;
      end;`)
    // A transaction rolls back its invalidation too. Covers background jobs and moderation.
    for (const [table, key, changes] of [
      ['events', 'post', ['insert', 'update']],
      ['claims', 'post', ['insert', 'delete']],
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
    'select 1 from sessions s join users u on u.id=s.user where s.user=? and s.id=? and s.expires>? and u.banned=0',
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

const voteSymbol = "coalesce(emoji,case direction when 1 then '👍' else '👎' end)"
export function voteCounts(post, event) {
  return all(
    `select ${voteSymbol} as symbol,count(*) as count from votes where post=? and event=? group by symbol order by min(created),min(rowid)`,
    post,
    event,
  )
}
export function votesFor(post, event, user) {
  const own = one(
    `select direction,${voteSymbol} as symbol from votes where post=? and event=? and user=?`,
    post,
    event,
    user,
  )
  const row = one('select * from vote_totals where post=? and event=?', post, event)
  return {
    ...(row || { up: 0, down: 0, validUp: 0, validDown: 0, net: 0 }),
    mine: own?.direction || 0,
    reaction: own?.symbol || null,
    counts: voteCounts(post, event),
  }
}
export function claimStatus(post, user) {
  return one(
    'select count(distinct user) count,min(expires) expires,max(expires) filter(where user=? and ai=0) mine, count(*) filter(where ai=1) ai from helping where post=? and expires>?',
    user,
    post,
    Date.now(),
  )
}
