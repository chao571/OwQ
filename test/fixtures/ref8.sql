-- SQLite table definitions from codex/owq-main-refactor at 8fa6b3e, without indexes or runtime triggers.
CREATE TABLE users(
 id integer primary key,name text unique collate nocase,password text,avatar integer,
 github text unique,login text,secret text,wallet text,challenge text,expires integer,seen integer default 0, recovery text, email text default '', webhook text default '', alerts text default '["submit","comment","accept","mention"]');
CREATE TABLE sessions(id text primary key, user integer references users, expires integer, oauth text, deadline integer);
CREATE TABLE posts(
 id integer primary key,owner integer references users,title text,body text,tags text,link text,
 mode text,price integer,private integer,repo text,project text,created integer,state text default 'open',
 accepted integer,orderId text unique,payMode text,refund text,decision text, updated integer, terms text, hidden integer default 0);
CREATE TABLE members(post integer references posts,user integer references users,primary key(post,user));
CREATE TABLE saves(post integer references posts,user integer references users,primary key(post,user));
CREATE TABLE events(
 id integer primary key,post integer references posts,user integer references users,kind text,body text,link text,
 pr text,created integer,dest text, updated integer, replyTo integer references events, parent integer references events, knowledge text, stage text, fingerprint text, redacted integer default 0);
CREATE TABLE files(id integer primary key,post integer references posts,event integer references events,name text,data blob, objectKey text, thumb blob, digest text, bytes integer);
CREATE TABLE meta(key text primary key,value text);
CREATE TABLE recognition(event integer primary key references events, at integer not null);
CREATE TABLE reports(id integer primary key,post integer references posts, event integer default 0, reporter integer references users,reason text,created integer,status text default 'open',reviewed integer,unique(post,event,reporter));
CREATE TABLE flags(post integer references posts, event integer, reason text, primary key(post,event,reason));
CREATE TABLE work(post integer references posts,kind text, due integer, attempts integer default 0, generation integer default 0, primary key(post,kind));
CREATE TABLE insights(post integer references posts,kind text,value text,primary key(post,kind));
CREATE TABLE deliveries(id text primary key, at integer);
CREATE TABLE invitations(post integer primary key references posts, digest text unique not null);
CREATE TABLE github_flow(digest text primary key,session text,expires integer,returnTo text,popup integer);
CREATE TABLE mentions(event integer references events,user integer references users, primary key(user,event));
CREATE TABLE revisions(post integer primary key references posts,version integer not null);
CREATE TABLE awards(post integer references posts,event integer primary key references events,cents integer not null check(cents>0));
CREATE TABLE post_requests(user integer references users,key text,digest text,post integer references posts,created integer,primary key(user,key));
CREATE TABLE sources(event integer references events,source integer references events,primary key(event,source));
CREATE TABLE appeals(id integer primary key,report integer unique references reports,author integer references users,reason text,created integer,status text default 'open',reviewed integer);
CREATE TABLE ai_daily(day text,tier text,calls integer default 0,pending integer default 0,errors integer default 0,hits integer default 0,input integer default 0,output integer default 0,unmetered integer default 0,nanousd integer default 0,unpriced integer default 0,primary key(day,tier));
CREATE TABLE ai_cache(key text primary key,post integer references posts,value text,expires integer);
CREATE TABLE failed_work(post integer references posts,kind text,at integer,primary key(post,kind));
CREATE TABLE pending_objects(key text primary key,at integer);
CREATE TABLE pr_history(event integer references events,sha text,state text,ci text,at integer,primary key(event,at));
