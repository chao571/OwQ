-- SQLite table definitions from main at 2909499, without indexes or runtime triggers.
CREATE TABLE users(
 id integer primary key,name text unique collate nocase,password text,recovery text,avatar integer,github text unique,login text,secret text,
 bio text default '',tools text default '',links text default '[]',contact text default '',
 email text default '',webhook text default '',alerts text default '["submit","comment","accept","dm"]',seen integer default 0, wallet text, challenge text, expires integer);
CREATE TABLE sessions(id text primary key,user integer references users,expires integer);
CREATE TABLE oauth(state text primary key,session text,expires integer,returnTo text);
CREATE TABLE posts(
 id integer primary key,owner integer references users,title text,body text,tags text,link text default '',
 price integer default 0,currency text default 'USD',terms text default '',private integer default 0,repo text default '',project text,
 created integer,updated integer,state text default 'open',hidden integer default 0, links text default '[]', mode text default 'direct', accepted integer, orderId text, payMode text, refund text, decision text, settlement text, ledgerSeq integer default 0);
CREATE TABLE members(post integer references posts,user integer references users,primary key(post,user));
CREATE TABLE invites(post integer primary key references posts,digest text unique);
CREATE TABLE saves(post integer references posts,user integer references users,primary key(post,user));
CREATE TABLE events(
 id integer primary key,post integer references posts,user integer references users,kind text,body text,link text default '',
 pr text,created integer,updated integer,stage text,knowledge text,redacted integer default 0, links text default '[]', replyTo integer references events, dest text);
CREATE TABLE sources(event integer references events,source integer references events,primary key(event,source));
CREATE TABLE recognition(event integer primary key references events,at integer not null,thanked integer,received integer);
CREATE TABLE files(id integer primary key,post integer references posts,event integer references events,name text,data blob,objectKey text,thumb blob,digest text,bytes integer,mime text, dm integer references direct_messages);
CREATE TABLE pending_objects(key text primary key,at integer);
CREATE TABLE reports(id integer primary key,post integer references posts,event integer, reporter integer references users,reason text,created integer,unique(post,event,reporter));
CREATE TABLE notices(id integer primary key,user integer references users,post integer references posts,event integer references events,kind text,created integer);
CREATE TABLE post_requests(user integer references users,key text,digest text,post integer references posts,created integer,primary key(user,key));
CREATE TABLE translations(key text primary key,value text,expires integer);
CREATE TABLE calls(day text primary key,n integer);
CREATE TABLE tag_queue(post integer primary key references posts);
CREATE TABLE direct_messages(
 id integer primary key,sender integer not null references users,recipient integer not null references users,
 post integer references posts,body text not null,links text not null default '[]',created integer not null,read_at integer,
 hidden integer not null default 0,check(sender!=recipient));
CREATE TABLE blocks(blocker integer references users,blocked integer references users,created integer,primary key(blocker,blocked));
CREATE TABLE dm_reports(id integer primary key,dm integer unique references direct_messages,reason text,created integer);
CREATE TABLE deliveries(key text primary key,at integer);
CREATE TABLE pr_history(event integer references events,sha text,state text,ci text,at integer,primary key(event,at));
CREATE TABLE pr_queue(event integer primary key references events,at integer,attempt integer default 0);
CREATE TABLE awards(post integer references posts,event integer primary key references events,cents integer not null check(cents>0));
CREATE TABLE flags(post integer references posts,event integer references events,reason text,primary key(event,reason));
CREATE TABLE defaults_reviewed(post integer references posts,user integer references users,ref text not null,primary key(post,user));
CREATE TABLE credit_version(id integer primary key,n integer);
