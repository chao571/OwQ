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
export const access = `(p.private=0 or p.owner=? or exists(select 1 from members m where m.post=p.id and m.user=?))`
export const visible = (id, u) => one('select p.* from posts p where p.id=? and ' + access, id, u, u)
export function summary(p, u) {
  const { owner, refund, decision, orderId, payMode, ...post } = p
  const people = all(
    "select distinct user from events where post=? and kind in ('join','submit') and user!=?",
    p.id,
    owner,
  ).map((x) => person(x.user))
  const comments = one("select count(*) n from events where post=? and kind='comment'", p.id).n
  return {
    ...post,
    tags: p.tags.split(',').filter(Boolean),
    project: JSON.parse(p.project),
    owner: person(owner),
    people,
    comments,
    saved: !!one('select 1 from saves where post=? and user=?', p.id, u),
    pending: !!decision && p.state === 'open',
  }
}
