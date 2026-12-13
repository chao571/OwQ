import { database, env } from './common.js'
export const { one, all, run, exec, atomic } = database(
  env.DEMO === '1' ? 'community-demo' : 'community',
)
exec(`
create table if not exists users(
 id integer primary key,name text unique collate nocase,password text,recovery text,avatar integer,github text unique,login text,secret text,
 bio text default '',tools text default '',links text default '[]',contact text default '',
 email text default '',webhook text default '',alerts text default '["submit","comment","accept"]',seen integer default 0);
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
create table if not exists invites(post integer primary key references posts,digest text unique);
create table if not exists saves(post integer references posts,user integer references users,primary key(post,user));
create table if not exists events(
 id integer primary key,post integer references posts,user integer references users,kind text,body text,link text default '',
 pr text,created integer,updated integer,stage text,knowledge text,redacted integer default 0);
create index if not exists post_events on events(post,kind,created);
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
export const person = (id) => one('select id,name,avatar,login from users where id=?', id)
export const files = (post, event = null) =>
  all('select id,name,bytes,mime from files where post=? and event is ?', post, event)
export function summary(p, u) {
  return {
    ...p,
    owner: person(p.owner),
    tags: [...new Set(p.tags.split(',').filter(Boolean))],
    project: JSON.parse(p.project),
    saved: !!one('select 1 from saves where post=? and user=?', p.id, u),
    preview: one(
      "select id from files where post=? and event is null and mime='image/webp' limit 1",
      p.id,
    )?.id,
    ...one(
      "select count(*) filter(where kind='submit') works,count(*) filter(where kind='comment') comments from events where post=? and redacted=0",
      p.id,
    ),
  }
}
