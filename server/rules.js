import { env, check } from './common.js'
function setting(name, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(env[name] ?? fallback)
  check(Number.isSafeInteger(n) && n >= min && n <= max, 'Invalid ' + name)
  return n
}
const day = 86400000
export const rules = Object.freeze({
  starter: setting('CREDIT_START', 10, 0, 1000000),
  minimum: Math.ceil(setting('CREDIT_MIN', 10, 1, 1000000) / 10) * 10,
  // Reputation is shown as one number and stored in tenths: a like from an ordinary member is +0.2.
  // REVIEW_REPUTATION is the "high reputation" line, in whole points.
  reputation: setting('REVIEW_REPUTATION', 10, 1),
  accepted: 50,
  likeHigh: 10,
  likeLow: 2,
  // Two downvotes from high-reputation members hide work nobody has liked.
  threshold: setting('REVIEW_THRESHOLD', 2, 1),
  // The asker may mark other results as "also helpful": each gets this share of the bounty,
  // at most helpfulMax points, paid by the site on top of the bounty.
  helpfulPercent: 20,
  helpfulMax: 10,
  // A round stays open this long; then the bounty is split among eligible authors.
  round: setting('ROUND_MS', 7 * day, 1),
  // Each open demo pays this much to anyone who submits a result to it, once per demo.
  demoReward: setting('DEMO_REWARD', 10, 1, 1000),
  // The wish ticker shows requests from high-reputation members with at least this bounty.
  wish: setting('WISH_MIN', 20, 1),
  appeal: 3 * day,
  // An asker's dispute an admin leaves alone this long is treated as no problem.
  disputeWait: setting('DISPUTE_MS', 3 * day, 1),
  notice: setting('NOTICE_MS', day, 1),
  timeout: setting('UNHANDLED_MS', 2 * day, 1),
  cooldown: setting('PAIR_COOLDOWN_MS', 7 * day, 1),
  // Trust: each trusted member endorses a person at most once, and at most
  // VOUCH_LIMIT new people per VOUCH_WINDOW_MS.
  vouchLimit: setting('VOUCH_LIMIT', 3, 1),
  vouchWindow: setting('VOUCH_WINDOW_MS', 7 * day, 1),
  postPenalty: setting('POST_PENALTY', 10, 1),
  workPenalty: setting('WORK_PENALTY', 10, 1),
  repPenalty: 50,
  claim: setting('CLAIM_MS', 7200000, 1),
  maxClaims: setting('CLAIM_LIMIT', 3, 1),
  // Bounties from an untrusted account younger than NEWCOMER_MS pay out only
  // after HOLD_MS; a malicious verdict or a ban in that window voids the payout.
  // Either set to 0 turns the hold off.
  newcomer: setting('NEWCOMER_MS', 0),
  hold: setting('HOLD_MS', 0),
  // A rejected contributor waits this long before submitting to the same request again.
  resubmit: setting('RESUBMIT_MS', 0),
})
// Called inside the same IMMEDIATE transaction as the compatibility migration.
export function creditSchema({ exec, run, one }) {
  exec(`
 create table if not exists pools(
 id integer primary key,post integer not null references posts,parent integer references events,
 amount integer not null check(amount>0),created integer not null,
 state text not null default 'open' check(state in ('open','notice','settled','burned','returned')),
 winner integer references events,due integer,closed integer,fee integer,share integer);
 create unique index if not exists one_base on pools(post) where parent is null;
 create unique index if not exists pending_relay on pools(post,parent) where state in ('open','notice');
 create index if not exists deadlines on pools(state,due);
 create index if not exists post_pools on pools(post);
 create table if not exists votes(post integer not null references posts,event integer not null default 0,
 user integer not null references users,direction integer not null check(direction in(-1,1)),
 valid integer not null check(valid in (0,1)),created integer not null,primary key(post,event,user));
 create table if not exists pairs(a integer references users,b integer references users,at integer not null,primary key(a,b),check(a<b));
 create table if not exists claims(post integer references posts,user integer references users,expires integer not null,primary key(post,user));
 create index if not exists claims_user on claims(user,expires);
 create index if not exists credit_review on reports(post,status,event);
 create table if not exists operations(user integer references users,key text,digest text not null,result text not null,primary key(user,key));
 create table if not exists journal(
 id integer primary key,user integer not null references users,reason text not null,ref text not null,
 post integer references posts,event integer references events,pool integer references pools,
 delta integer not null,held integer not null,rep integer not null,created integer not null,
 unique(user,reason,ref));
 create index if not exists journal_user on journal(user,id);
 create index if not exists journal_daily on journal(user,reason,created);
 create index if not exists journal_helpful_pool on journal(pool,event,delta) where reason='helpful';
 create index if not exists journal_event_reason on journal(event,reason,delta);
 create index if not exists vouch_given on journal(ref,created) where reason='vouch';
 create trigger if not exists journal_apply after insert on journal begin
 update users set balance=balance+new.delta,frozen=frozen+new.held,reputation=reputation+new.rep where id=new.user;
 end;
 create trigger if not exists journal_no_update before update on journal begin select raise(abort,'Immutable journal'); end;
 create trigger if not exists journal_no_delete before delete on journal begin select raise(abort,'Immutable journal'); end;
 create trigger if not exists initial_grant after insert on users begin
 insert into journal(user,reason,ref,delta,held,rep,created) values(new.id,'starter','signup',(select cast(value as integer) from meta where key='credit-start'),0,0,cast(unixepoch('subsec')*1000 as integer));
 end;
 create index if not exists work_pool on events(pool,redacted,created);
 create table if not exists holds(
 id integer primary key,pool integer not null references pools,user integer not null references users,
 reason text not null check(reason in ('earned','source')),post integer references posts,event integer references events,
 amount integer not null check(amount>0),due integer not null,
 state text not null default 'pending' check(state in ('pending','paid','void')),unique(pool,user,reason));
 create index if not exists holds_due on holds(state,due);
 create index if not exists holds_user on holds(user,state);
 create view if not exists vote_totals as select post,event,count(*) filter(where direction=1) up,count(*) filter(where direction=-1) down,
 count(*) filter(where direction=1 and valid) validUp,count(*) filter(where direction=-1 and valid) validDown,sum(direction*valid) net from votes group by post,event;
 `)
  if (!one("select 1 from pragma_table_info('votes') where name='emoji'"))
    exec('alter table votes add column emoji text')
  // 'votes' marks a review window opened by community votes rather than the asker.
  if (!one("select 1 from pragma_table_info('pools') where name='chosen'"))
    exec('alter table pools add column chosen text')
  // Reputation a like gave the author, so removing the like takes back the same amount.
  if (!one("select 1 from pragma_table_info('votes') where name='rep'"))
    exec('alter table votes add column rep integer not null default 0')
  exec('create index if not exists votes_user_created on votes(user,created)')
  // Contact details of a non-public post, shown only to the owner and high-reputation members.
  exec(
    'create table if not exists post_contacts(post integer primary key references posts,contact text not null)',
  )
  run("insert or replace into meta values('credit-start',?)", String(rules.starter))
  if (!one("select 1 from meta where key='credit-v1'")) {
    run(
      "insert into journal(user,reason,ref,delta,held,rep,created) select id,'starter','signup',?,0,0,? from users",
      rules.starter,
      Date.now(),
    )
    // Only auditable public recognitions count. Credit the earliest contribution
    // per unordered pair and retain the latest timestamp for the cooldown.
    exec(`insert into journal(user,reason,ref,post,event,delta,held,rep,created)
 select user,'legacy',cast(id as text),post,id,0,0,1,at from (
 select e.id,e.post,e.user,r.at,row_number() over (
 partition by min(e.user,p.owner),max(e.user,p.owner) order by r.at,e.id) seq
 from recognition r join events e on e.id=r.event join posts p on p.id=e.post
 where p.private=0 and p.hidden=0 and e.kind='submit' and e.redacted=0 and p.owner!=e.user
 and not exists(select 1 from flags f where f.post=e.post and (f.event=0 or f.event=e.id))
 and not exists(select 1 from credit_flags f where f.event=e.id)
 ) where seq=1;
 insert into pairs(a,b,at)
 select min(e.user,p.owner),max(e.user,p.owner),max(r.at)
 from recognition r join events e on e.id=r.event join posts p on p.id=e.post
 where e.user!=p.owner and e.kind='submit'
 group by min(e.user,p.owner),max(e.user,p.owner);
 insert into meta values('credit-v1','1')`)
  }
  if (!one("select 1 from meta where key='credit-v2'")) {
    // Switch to the Dec 2026 rules: reputation in tenths, every open round gets a full
    // deadline from now, and invitation-only posts become public (the owner chose this).
    exec(`update users set reputation=reputation*10;
 update pools set due=null where state='open';
 update posts set private=0 where private=1;
 insert into meta values('credit-v2','1')`)
  }
  // Open demos never expire, so their rounds keep no deadline.
  const demos = one("select 1 from pragma_table_info('posts') where name='demo'")
  run(
    "update pools set due=? where state='open' and due is null" +
      (demos ? ' and post not in (select id from posts where demo>0)' : ''),
    Date.now() + rules.round,
  )
}
