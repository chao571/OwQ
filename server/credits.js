import { one, all, run, atomic, activity, votesFor } from './store.js'
import { check } from './common.js'
import { rules as r } from './rules.js'
import { alertParticipants } from './updates.js'

// All mutations run inside the caller's BEGIN IMMEDIATE. A journal insert is
// also the balance update (journal_apply), including the initial grant.
function entry(
  user,
  reason,
  ref,
  post,
  { delta = 0, held = 0, rep = 0, pool = null, event = null } = {},
) {
  run(
    'insert into journal(user,reason,ref,post,event,pool,delta,held,rep,created) values(?,?,?,?,?,?,?,?,?,?)',
    user,
    reason,
    String(ref),
    post,
    event,
    pool,
    delta,
    held,
    rep,
    Date.now(),
  )
}
export function account(user) {
  const a = one('select balance,frozen,reputation from users where id=?', user)
  return { ...a, reviewer: a.reputation >= r.reputation }
}
export function work(post, id) {
  const e = one("select * from events where post=? and id=? and kind='submit' and redacted=0", post, id)
  check(e, '成果不存在或已折叠', 404)
  return e
}
export function freeze(p, amount, parent = null) {
  check(Number.isSafeInteger(amount) && amount >= r.minimum && amount <= 1000000, '悬赏分数无效')
  check(account(p.owner).balance >= amount, '信用分不足', 409)
  if (parent) {
    const source = work(p.id, parent)
    check(
      source.user !== p.owner &&
        !one("select 1 from pools where parent=? and state in ('open','notice')", parent),
      '已有追加或无效父成果',
      409,
    )
  }
  const pool = run(
    'insert into pools(post,parent,amount,created) values(?,?,?,?)',
    p.id,
    parent,
    amount,
    Date.now(),
  ).lastInsertRowid
  entry(p.owner, parent ? 'relay' : 'freeze', pool, p.id, {
    pool,
    delta: -amount,
    held: amount,
    event: parent,
  })
  run("update posts set state='open' where id=?", p.id)
  return pool
}
export function choosePool(p, parent, user) {
  check(p.owner !== user, '不能提交自己的求助', 403)
  if (parent) check(work(p.id, parent).user !== user, '请选择他人的成果')
  const pool = one(
    "select * from pools where post=? and state='open' and (parent is ? or parent is null) order by parent is null limit 1",
    p.id,
    parent,
  )
  check(pool, '没有匹配的开放悬赏', 409)
  return pool.id
}
function reward(post, event, direction) {
  const day = Math.floor(Date.now() / 86400000) * 86400000
  for (const { user } of all(
    'select user from votes where post=? and event=? and valid and direction=?',
    post,
    event,
    direction,
  )) {
    const ref = post + '/' + event
    if (one("select 1 from journal where user=? and reason='review' and ref=?", user, ref)) continue
    if (
      one("select count(*) n from journal where user=? and reason='review' and created>=?", user, day)
        .n < r.daily
    )
      entry(user, 'review', ref, post, { delta: 1, event: event || null })
  }
}
function refresh(post) {
  if (!one("select 1 from pools where post=? and state in ('open','notice')", post)) {
    run("update posts set state='done' where id=?", post)
    run('delete from claims where post=?', post)
  }
}
function settle(p, b, e, now) {
  const fee = Math.round((b.amount * r.fee) / 100)
  const author = e.parent && one('select user from events where id=? and redacted=0', e.parent)?.user
  const share = author ? Math.round(((b.amount - fee) * r.parentShare) / 100) : 0
  check(
    run(
      "update pools set state='settled',winner=?,closed=?,fee=?,share=? where id=? and state in ('open','notice')",
      e.id,
      now,
      fee,
      share,
      b.id,
    ).changes,
    '已结算',
    409,
  )
  const ids = { pool: b.id, event: e.id }
  entry(p.owner, 'release', b.id, p.id, { ...ids, held: fee - b.amount })
  if (fee) entry(p.owner, 'fee', b.id, p.id, { ...ids, held: -fee })
  const a = Math.min(p.owner, e.user),
    c = Math.max(p.owner, e.user)
  const rep = one('select 1 from pairs where a=? and b=? and at>?', a, c, now - r.cooldown) ? 0 : 1
  run('insert or replace into pairs values(?,?,?)', a, c, now)
  entry(e.user, 'earned', b.id, p.id, { ...ids, delta: b.amount - fee - share, rep })
  if (share) entry(author, 'source', b.id, p.id, { ...ids, delta: share })
  run('insert into recognition(event,at) values(?,?)', e.id, now)
  if (!b.parent) run('update posts set accepted=? where id=?', e.id, p.id)
  reward(p.id, e.id, 1)
  if (!one("select 1 from pools where post=? and state='settled' and id!=?", p.id, b.id))
    reward(p.id, 0, 1)
  refresh(p.id)
  const id = activity(p.id, p.owner, 'accept', String(e.id))
  alertParticipants(p, id, 'accept', p.owner, e.user)
}
function decide(p, pool, now = Date.now()) {
  const b = one("select * from pools where id=? and post=? and state in ('open','notice')", pool, p.id)
  if (!b || p.hidden) return
  if (b.state === 'notice') {
    if (b.due <= now) settle(p, b, work(p.id, b.winner), now)
    return
  }
  const e = one(
    `select e.* from events e where pool=? and redacted=0 and (disputed is not null or created<=?)
 and (select sum(valid*direction) from votes where post=e.post and event=e.id)>=?
 order by created,id limit 1`,
    pool,
    now - r.timeout,
    r.threshold,
  )
  if (e) settle(p, b, e, now)
}
// The deadline is enforced even between timer ticks and after a restart.
export function advance(post) {
  const p = one('select * from posts where id=? and hidden=0', post)
  if (p)
    for (const b of all("select id from pools where post=? and state in ('open','notice')", post))
      decide(p, b.id)
}
export function sweep() {
  const now = Date.now()
  const rows = all(
    `select distinct post from pools b where (state='notice' and due<=?) or
 (state='open' and exists(select 1 from events e where e.pool=b.id and redacted=0 and (disputed is not null or created<=?)
 and (select sum(valid*direction) from votes where post=e.post and event=e.id)>=?)) limit 100`,
    now,
    now - r.timeout,
    r.threshold,
  )
  for (const row of rows) {
    try {
      atomic(() => advance(row.post))
    } catch (e) {
      console.warn('Settlement deferred', row.post, e.code)
    }
  }
  run('delete from claims where expires<=?', now)
}
export function review(p, id, accept) {
  const e = work(p.id, id)
  const b = one('select * from pools where id=?', e.pool)
  check(b?.state === 'open' && !e.disputed, '已处理或正在公示', 409)
  if (accept) {
    const due = Date.now() + r.notice
    run("update pools set state='notice',winner=?,due=? where id=?", id, due, b.id)
    if (!one("select 1 from pools where post=? and state='open'", p.id))
      run('delete from claims where post=?', p.id)
    activity(p.id, p.owner, 'notice', String(id))
    return { due }
  }
  run('update events set disputed=? where id=?', Date.now(), id)
  activity(p.id, p.owner, 'dispute', String(id))
  decide(p, b.id)
  return { ok: true }
}
function spamPost(p) {
  for (const b of all("select * from pools where post=? and state in ('open','notice')", p.id)) {
    run("update pools set state='burned',closed=? where id=?", Date.now(), b.id)
    entry(p.owner, 'burn', b.id, p.id, { held: -b.amount, pool: b.id })
  }
  entry(p.owner, 'post_penalty', p.id, p.id, { delta: -r.postPenalty })
  run("update posts set hidden=1,state='spam' where id=?", p.id)
  run('delete from claims where post=?', p.id)
}
function spamWork(p, e) {
  run('update events set redacted=1 where id=?', e.id)
  entry(e.user, 'work_penalty', e.id, p.id, {
    delta: -r.workPenalty,
    rep: account(e.user).reputation ? -1 : 0,
    event: e.id,
  })
  run("update pools set winner=null,due=null,state='open' where winner=? and state='notice'", e.id)
  // A deleted source cannot attract new submissions. Preserve already submitted work.
  for (const b of all(
    "select * from pools where state='open' and (parent=? or (id=? and exists(select 1 from events src where src.id=pools.parent and src.redacted!=0)))",
    e.id,
    e.pool,
  )) {
    if (!one('select 1 from events where pool=? and redacted=0', b.id)) {
      run("update pools set state='returned',closed=? where id=?", Date.now(), b.id)
      entry(p.owner, 'return', b.id, p.id, { held: -b.amount, delta: b.amount, pool: b.id })
    }
  }
  decide(p, e.pool)
  refresh(p.id)
}
export function vote(p, user, event, direction) {
  const e = event ? work(p.id, event) : null
  check((e?.user ?? p.owner) !== user, '不能给自己投票', 403)
  check(
    !one('select 1 from votes where post=? and event=? and user=?', p.id, event, user),
    '已经投票',
    409,
  )
  const valid = +account(user).reviewer
  check(!e || !one("select 1 from pools where winner=? and state='settled'", event), '已结算', 409)
  run('insert into votes values(?,?,?,?,?,?)', p.id, event, user, direction, valid, Date.now())
  run('insert into revisions values(?,1) on conflict(post) do update set version=version+1', p.id)
  const votes = votesFor(p.id, event, user)
  if (votes.net <= -r.threshold) {
    if (e) spamWork(p, e)
    else spamPost(p)
    reward(p.id, event, -1)
    return { votes, hidden: true }
  }
  if (e) decide(p, e.pool)
  return { votes }
}
export function claim(p, user) {
  check(
    p.owner !== user && one("select 1 from pools where post=? and state='open'", p.id),
    '任务不可认领',
    409,
  )
  const now = Date.now()
  const current = one(
    'select expires from claims where user=? and post=? and expires>?',
    user,
    p.id,
    now,
  )
  if (current) return current
  check(
    one('select count(*) n from claims where user=? and expires>?', user, now).n < r.maxClaims,
    '同时认领数量已达上限',
    409,
  )
  const expires = now + r.claim
  run('insert or replace into claims values(?,?,?)', p.id, user, expires)
  run('insert into revisions values(?,1) on conflict(post) do update set version=version+1', p.id)
  return { expires }
}
