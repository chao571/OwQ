import { directionFor } from './reactions.js'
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
  const { pending } = one(
    "select coalesce(sum(amount),0) pending from holds where user=? and state='pending'",
    user,
  )
  return { ...a, pending, reviewer: a.reputation >= r.reputation }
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
  check(
    !one(
      "select 1 from events where post=? and user=? and kind='submit' and disputed>?",
      p.id,
      user,
      Date.now() - r.resubmit,
    ),
    '成果刚被拒收，请稍后再提交',
    409,
  )
  if (parent) check(work(p.id, parent).user !== user, '请选择他人的成果')
  const pool = one(
    "select * from pools where post=? and state='open' and (parent is ? or parent is null) order by parent is null limit 1",
    p.id,
    parent,
  )
  check(pool, '没有匹配的开放悬赏', 409)
  return pool.id
}
// Voting is a way to earn credit: a valid vote that matches the final outcome
// earns 1 credit, at most REVIEW_DAILY_CAP per UTC day. Votes cast after the
// outcome was already known (cutoff) earn nothing.
function reward(post, event, direction, cutoff = Date.now()) {
  if (!r.daily) return
  const day = Math.floor(Date.now() / 86400000) * 86400000
  for (const { user } of all(
    'select user from votes where post=? and event=? and valid and direction=? and created<=? order by created',
    post,
    event,
    direction,
    cutoff,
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
// Trust score T = number of distinct trusted members who have endorsed you.
function vouch(from, to, post, ids, now) {
  if (from === to || !account(from).reviewer) return
  const ref = String(from)
  if (one("select 1 from journal where user=? and reason='vouch' and ref=?", to, ref)) return
  const given = one(
    "select count(*) n from journal where reason='vouch' and ref=? and created>?",
    ref,
    now - r.vouchWindow,
  ).n
  if (given < r.vouchLimit) entry(to, 'vouch', ref, post, { ...ids, rep: 1 })
}
// A human verdict that overturns your valid vote, or condemns someone you vouched
// for, costs 1 trust. At most once per case.
function slash(user, report, post, event) {
  const ref = 'report-' + report
  if (!account(user).reputation) return
  if (one("select 1 from journal where user=? and reason='misjudge' and ref=?", user, ref)) return
  entry(user, 'misjudge', ref, post, { rep: -1, event: event || null })
}
function condemn(user, report, post, event) {
  const backers = all("select ref from journal where user=? and reason='vouch'", user)
  for (const { ref } of backers) slash(Number(ref), report, post, event)
}
export function seed(user) {
  const a = one('select reputation from users where id=?', user)
  check(a, 'User not found', 404)
  if (a.reputation < r.reputation)
    entry(user, 'seed', Date.now(), null, { rep: r.reputation - a.reputation })
  return account(user)
}
function refresh(post) {
  if (!one("select 1 from pools where post=? and state in ('open','notice')", post)) {
    run("update posts set state='done' where id=?", post)
    run('delete from claims where post=?', post)
  }
}
// A bounty posted by an untrusted account in its first NEWCOMER_MS days.
function newcomerPool(owner, b) {
  if (!r.newcomer || !r.hold || account(owner).reviewer) return false
  const since = one('select min(created) t from journal where user=?', owner).t
  return since == null || since > b.created - r.newcomer
}
// A malicious verdict or a ban voids payouts still on hold, both to and from that account.
export function voidHolds(user) {
  return run(
    `update holds set state='void' where state='pending' and (user=? or pool in
 (select b.id from pools b join posts p on p.id=b.post where p.owner=?))`,
    user,
    user,
  ).changes
}
export function releaseHolds(now = Date.now()) {
  for (const h of all("select * from holds where state='pending' and due<=? order by id limit 100", now))
    try {
      atomic(() => {
        if (run("update holds set state='paid' where id=? and state='pending'", h.id).changes)
          entry(h.user, h.reason, h.pool, h.post, { pool: h.pool, event: h.event, delta: h.amount })
      })
    } catch (e) {
      console.warn('Hold deferred', h.id, e.message)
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
  run('insert or replace into pairs values(?,?,?)', a, c, now)
  const held = newcomerPool(p.owner, b)
  const pay = (user, reason, amount) => {
    if (!amount) return
    if (held)
      run(
        'insert into holds(pool,user,reason,post,event,amount,due) values(?,?,?,?,?,?,?)',
        b.id,
        user,
        reason,
        p.id,
        e.id,
        amount,
        now + r.hold,
      )
    else entry(user, reason, b.id, p.id, { ...ids, delta: amount })
  }
  pay(e.user, 'earned', b.amount - fee - share)
  if (share) pay(author, 'source', share)
  // Once the outcome was public (accepted, or chosen by votes), later votes neither earn nor endorse.
  const cutoff = b.state === 'notice' && b.due ? b.due - r.notice : now
  // One endorsement per settlement: the payer if trusted, otherwise the earliest valid upvoter.
  const voucher = account(p.owner).reviewer
    ? p.owner
    : one(
        'select user from votes where post=? and event=? and valid and direction=1 and created<=? order by created limit 1',
        p.id,
        e.id,
        cutoff,
      )?.user
  if (voucher) vouch(voucher, e.user, p.id, ids, now)
  run('insert into recognition(event,at) values(?,?)', e.id, now)
  if (!b.parent) run('update posts set accepted=? where id=?', e.id, p.id)
  // Only votes on the chosen result earn, not votes on the request itself.
  reward(p.id, e.id, 1, cutoff)
  refresh(p.id)
  const id = activity(p.id, p.owner, 'accept', String(e.id))
  alertParticipants(p, id, 'accept', p.owner, e.user)
}
export function paused(post) {
  return !!one("select 1 from reports where post=? and status in ('credit_review','proposed')", post)
}
// Claims never block a refund. Work blocks it until the asker rejects it, and
// rejected work that trusted members upvoted keeps it open for UNHANDLED_MS more.
export function cancelBlocked(post, pool, now = Date.now()) {
  return (
    paused(post) ||
    !!one("select 1 from reports where post=? and status='open' and event=0", post) ||
    !!one(
      `select 1 from events e where e.pool=? and e.kind='submit' and e.redacted=0 and (e.disputed is null or
 (e.disputed>? and (select coalesce(sum(valid*direction),0) from votes where post=e.post and event=e.id)>0))`,
      pool,
      now - r.timeout,
    )
  )
}
export function cancel(p, pool) {
  const b = one("select * from pools where id=? and post=? and state='open'", pool, p.id)
  const now = Date.now()
  check(b && !cancelBlocked(p.id, pool, now), '还有未处理的成果或待处理举报，无法取消', 409)
  run("update pools set state='returned',closed=? where id=?", now, pool)
  entry(p.owner, 'cancel', pool, p.id, { delta: b.amount, held: -b.amount, pool })
  refresh(p.id)
  if (!b.parent) run("update posts set state='cancelled' where id=?", p.id)
  run('update revisions set version=version+1 where post=?', p.id)
  return { pool, refunded: b.amount }
}
// The asker can pause a winner chosen by votes by reporting it; an operator decides.
const contested = `exists(select 1 from reports rr join posts pp on pp.id=rr.post where rr.post=b.post
 and rr.event=b.winner and rr.reporter=pp.owner and rr.status='open')`
function decide(p, pool, now = Date.now()) {
  const b = one(
    `select * from pools b where id=? and post=? and state in ('open','notice')
 and not (chosen is 'votes' and ${contested})`,
    pool,
    p.id,
  )
  if (!b || p.hidden || paused(p.id)) return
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
  // Votes never pay out at once: they open the same review window as an acceptance.
  if (e) {
    run(
      "update pools set state='notice',winner=?,due=?,chosen='votes' where id=? and state='open'",
      e.id,
      now + r.notice,
      b.id,
    )
    if (!one("select 1 from pools where post=? and state='open'", p.id))
      run('delete from claims where post=?', p.id)
  }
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
    `select distinct post from pools b where not exists(select 1 from reports where post=b.post and status in ('credit_review','proposed')) and ((state='notice' and due<=? and not (chosen is 'votes' and ${contested})) or
 (state='open' and exists(select 1 from events e where e.pool=b.id and redacted=0 and (disputed is not null or created<=?)
 and (select sum(valid*direction) from votes where post=e.post and event=e.id)>=?))) limit 100`,
    now,
    now - r.timeout,
    r.threshold,
  )
  for (const row of rows) {
    try {
      atomic(() => advance(row.post))
    } catch (e) {
      console.warn('Settlement deferred', row.post, e.message)
    }
  }
  releaseHolds(now)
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
  entry(p.owner, 'post_penalty', p.id, p.id, {
    delta: -r.postPenalty,
    rep: -account(p.owner).reputation,
  })
  run("update posts set hidden=1,state='spam' where id=?", p.id)
  run('delete from claims where post=?', p.id)
}
function foldWork(p, e, malicious) {
  run('update events set redacted=1 where id=?', e.id)
  if (malicious)
    entry(e.user, 'work_penalty', e.id, p.id, {
      delta: -r.workPenalty,
      rep: -account(e.user).reputation,
      event: e.id,
    })
  run(
    "update pools set winner=null,due=null,chosen=null,state='open' where winner=? and state='notice'",
    e.id,
  )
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
export function vote(p, user, event, { direction, emoji }) {
  const legacy = emoji === undefined
  if (legacy) check(direction === 1 || direction === -1)
  else {
    check(direction === undefined, '请只提交表情')
    direction = directionFor(emoji)
    check(emoji === null || direction, '不支持的表情')
  }
  const e = event ? work(p.id, event) : null
  check((e?.user ?? p.owner) !== user, '不能给自己投票', 403)
  const previous = one('select emoji from votes where post=? and event=? and user=?', p.id, event, user)
  if (legacy) check(!previous, '已经投票', 409)
  check(p.state !== 'cancelled', '已取消', 409)
  // Parties with a direct stake or a recent settlement with the author only cast display votes.
  const target = e?.user ?? p.owner
  const valid = +(
    account(user).reviewer &&
    user !== p.owner &&
    !one("select 1 from events where post=? and user=? and kind='submit'", p.id, user) &&
    !one(
      'select 1 from pairs where a=? and b=? and at>?',
      Math.min(user, target),
      Math.max(user, target),
      Date.now() - r.cooldown,
    )
  )
  check(!e || !one("select 1 from pools where winner=? and state='settled'", event), '已结算', 409)

  if (!legacy && ((emoji !== null && previous?.emoji === emoji) || (!previous && emoji === null)))
    return { votes: votesFor(p.id, event, user) }
  if (emoji === null) run('delete from votes where post=? and event=? and user=?', p.id, event, user)
  else
    run(
      `insert into votes(post,event,user,direction,valid,created,emoji) values(?,?,?,?,?,?,?)
 on conflict(post,event,user) do update set direction=excluded.direction,valid=excluded.valid,created=excluded.created,emoji=excluded.emoji`,
      p.id,
      event,
      user,
      direction,
      valid,
      Date.now(),
      emoji ?? null,
    )
  run('insert into revisions values(?,1) on conflict(post) do update set version=version+1', p.id)
  const votes = votesFor(p.id, event, user)
  if (queueReview(p.id, event, votes.net)) return { votes, hidden: true, pending: true }
  if (e) decide(p, e.pool)
  return { votes }
}

export function joinedCompetition(post, user) {
  const changed = all(
    `update votes set valid=0 where post=? and user=? and valid=1 and
    (event=0 or exists(select 1 from events e join pools b on b.id=e.pool
    where e.id=votes.event and e.redacted=0 and b.state in ('open','notice')))
    returning event,direction`,
    post,
    user,
  )
  for (const { event, direction } of changed)
    if (direction === 1) queueReview(post, event, votesFor(post, event, user).net)
}

function queueReview(post, event, net) {
  if (
    net <= -r.threshold &&
    !one(
      "select 1 from reports where post=? and event=? and status in ('cleared','quality','credit_review','proposed')",
      post,
      event,
    )
  ) {
    run(
      "insert into reports(post,event,reason,created,status) values(?,?,'有效净踩达到阈值',?,'credit_review')",
      post,
      event,
      Date.now(),
    )
    if (event) run('update events set redacted=1 where id=?', event)
    else run('update posts set hidden=1 where id=?', post)
    return true
  }
  return false
}
// Operator-only. No penalty before an explicit decision and opportunity to appeal.
export function resolveCredit(report, action) {
  const { id, post, event, status, reviewed } = report
  const p = one('select * from posts where id=?', post)
  const now = Date.now()
  check(['credit_review', 'proposed'].includes(status), '已复核')
  if (action === 'propose') {
    check(status === 'credit_review', '已拟处罚')
    run("update reports set status='proposed',reviewed=? where id=?", now, id)
    return
  }
  const appeal = one("select * from appeals where report=? and status='open'", id)
  const malicious = action === 'penalize'
  check(
    action === 'clear' || action === 'quality' || malicious,
    '使用 clear、quality、propose 或 penalize',
  )
  if (malicious)
    check(
      status === 'proposed' && (appeal || now >= reviewed + r.appeal),
      '请先拟处罚并等待申诉或申诉期结束',
    )
  const result = malicious ? 'malicious' : action === 'clear' ? 'cleared' : 'quality'
  run('update reports set status=?,reviewed=? where id=?', result, now, id)
  if (appeal)
    run(
      'update appeals set status=?,reviewed=? where report=?',
      malicious ? 'upheld' : 'restored',
      now,
      id,
    )
  if (event) {
    const e = one(
      "select * from events where id=? and post=? and kind='submit' and redacted=1",
      event,
      post,
    )
    check(e)
    if (action === 'clear') run('update events set redacted=0 where id=?', event)
    else foldWork(p, e, malicious)
  } else if (malicious) spamPost(p)
  else run('update posts set hidden=0 where id=?', post)
  if (malicious) reward(post, event, -1)
  if (malicious || action === 'clear') {
    // Upvoting condemned content, or downvoting cleared content, was a wrong call.
    for (const { user } of all(
      'select user from votes where post=? and event=? and valid and direction=?',
      post,
      event,
      malicious ? 1 : -1,
    ))
      slash(user, id, post, event)
    if (malicious) {
      const culprit = event ? one('select user from events where id=?', event).user : p.owner
      condemn(culprit, id, post, event)
      voidHolds(culprit)
    }
  }
  advance(post)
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

// Operator-only. A banned account cannot sign in, its sessions and claims end,
// its votes on unsettled work stop counting, and payouts on hold are voided.
export function ban(user, on = true) {
  check(one('select 1 from users where id=?', user), 'User not found', 404)
  run('update users set banned=? where id=?', +on, user)
  if (!on) return { user, banned: false }
  run('delete from sessions where user=?', user)
  run('delete from claims where user=?', user)
  const votes = run(
    `update votes set valid=0 where user=? and valid=1 and (event=0 or exists(select 1 from events e
 join pools b on b.id=e.pool where e.id=votes.event and b.state in ('open','notice')))`,
    user,
  ).changes
  return { user, banned: true, votes, holds: voidHolds(user) }
}
// Operator-only. Return every open or pending bounty of a request to its owner,
// e.g. after a takedown of content that was not malicious.
export function refund(post) {
  const p = one('select * from posts where id=?', post)
  check(p, 'Post not found', 404)
  let refunded = 0
  for (const b of all("select * from pools where post=? and state in ('open','notice')", post)) {
    run("update pools set state='returned',closed=? where id=?", Date.now(), b.id)
    entry(p.owner, 'return', b.id, p.id, { held: -b.amount, delta: b.amount, pool: b.id })
    refunded += b.amount
  }
  run('delete from claims where post=?', post)
  if (refunded) run("update posts set state='cancelled' where id=?", post)
  return { post, refunded }
}
