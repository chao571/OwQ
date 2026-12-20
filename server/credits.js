import { directionFor, canReact } from './reactions.js'
import { one, all, run, atomic, activity, voteCounts, votesFor } from './store.js'
import { check } from './common.js'
import { rules as r } from './rules.js'
import { alertParticipants, personal } from './updates.js'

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
export const HIGH = r.reputation * 10
export function account(user) {
  const a = one('select balance,frozen,reputation from users where id=?', user)
  const { pending } = one(
    "select coalesce(sum(amount),0) pending from holds where user=? and state='pending'",
    user,
  )
  return {
    ...a,
    reputation: Math.floor(a.reputation / 10),
    pending,
    reviewer: a.reputation >= HIGH,
  }
}
const high = (user) => (one('select reputation from users where id=?', user)?.reputation ?? 0) >= HIGH
// A notice in the asker's or helper's inbox for things nobody else posts about.
const notify = (user, post, event, kind, detail = null) =>
  run(
    'insert into notices(user,post,event,kind,created,detail) values(?,?,?,?,?,?)',
    user,
    post,
    event || null,
    kind,
    Date.now(),
    detail == null ? null : String(detail),
  )
// Reputation never drops below zero.
function repChange(user, rep) {
  const now = one('select reputation from users where id=?', user)?.reputation ?? 0
  return Math.max(rep, -now)
}
export const demoReward = r.demoReward
// An open demo pays every author once, whatever happens to the result.
export function awardDemo(user, post, event) {
  if (one("select 1 from journal where user=? and reason='demo' and ref=?", user, 'demo-' + post))
    return 0
  // Only a result with a link or a picture earns it.
  const links = JSON.parse(one('select links from events where id=?', event)?.links || '[]')
  if (!links.length && !one('select 1 from files where event=?', event)) return 0
  entry(user, 'demo', 'demo-' + post, post, { event, delta: r.demoReward })
  return r.demoReward
}
export function work(post, id) {
  const e = one("select * from events where post=? and id=? and kind='submit' and redacted=0", post, id)
  check(e, '成果不存在或已折叠', 404)
  return e
}
// A request runs in rounds. Only its asker adds a bounty, and a new round opens only when
// no round is open. A later round builds on one of the results.
export function freeze(p, amount, parent = null) {
  check(Number.isSafeInteger(amount) && amount >= r.minimum && amount <= 1000000, '悬赏分数无效')
  check(account(p.owner).balance >= amount, '信用分不足', 409)
  check(
    !one("select 1 from pools where post=? and state in ('open','notice')", p.id),
    '这一回合还没结束，采纳或到期后才能开新回合',
    409,
  )
  if (parent) work(p.id, parent)
  const now = Date.now()
  const pool = run(
    'insert into pools(post,parent,amount,created,due) values(?,?,?,?,?)',
    p.id,
    parent,
    amount,
    now,
    now + r.round,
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
  check(!p.example, '示例求助仅供浏览', 403)
  check(p.owner !== user, '不能提交自己的求助', 403)
  if (parent) check(work(p.id, parent).user !== user, '请选择他人的成果')
  const pool = one("select * from pools where post=? and state='open' order by id desc limit 1", p.id)
  check(pool, '没有开放的悬赏', 409)
  return pool.id
}
// An admin adds or removes credits by hand. The reason is kept in the admin log.
export function adjust(user, delta) {
  const a = one('select balance from users where id=?', user)
  check(a, 'User not found', 404)
  check(Number.isInteger(delta) && delta !== 0 && Math.abs(delta) <= 1000000, '请输入非零整数')
  check(a.balance + delta >= 0, '可用信用分不足以扣除 / Not enough credits to deduct')
  entry(user, 'admin', 'adjust-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), null, {
    delta,
  })
  return account(user)
}
export function seed(user) {
  const a = one('select reputation from users where id=?', user)
  check(a, 'User not found', 404)
  if (a.reputation < HIGH) entry(user, 'seed', Date.now(), null, { rep: HIGH - a.reputation })
  return account(user)
}
export function notifyHelpers(post, kind, actor = 0) {
  for (const { user } of all(
    'select distinct user from helping where post=? and expires>? and user<>?',
    post,
    Date.now(),
    actor,
  )) {
    notify(user, post, null, kind)
    setImmediate(() => personal(user, 'notice'))
  }
}
function refresh(post) {
  if (!one("select 1 from pools where post=? and state in ('open','notice')", post)) {
    notifyHelpers(post, 'closed')
    run(
      "update agent_leases set state='released',ended=?,reason='closed' where post=? and state='active'",
      Date.now(),
      post,
    )
    run("update posts set state='done' where id=?", post)
    run('delete from claims where post=?', post)
  }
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
function settle(p, b, e, now, helpful = []) {
  check(
    run(
      "update pools set state='settled',winner=?,closed=?,fee=0,share=0 where id=? and state in ('open','notice')",
      e.id,
      now,
      b.id,
    ).changes,
    '已结算',
    409,
  )
  const ids = { pool: b.id, event: e.id }
  entry(p.owner, 'release', b.id, p.id, { ...ids, held: -b.amount })
  // One asker accepting the same person adds reputation only the first time.
  const again = one(
    "select 1 from journal j join posts q on q.id=j.post where j.user=? and j.reason='earned' and j.rep>0 and q.owner=?",
    e.user,
    p.owner,
  )
  entry(e.user, 'earned', b.id, p.id, { ...ids, delta: b.amount, rep: again ? 0 : r.accepted })
  awardHelpful(p, b, e, helpful)
  run('insert into accepted_copy(event,body,links,at) values(?,?,?,?)', e.id, e.body, e.links, now)
  run('insert into recognition(event,at) values(?,?)', e.id, now)
  if (!b.parent) run('update posts set accepted=? where id=?', e.id, p.id)
  refresh(p.id)
  const id = activity(p.id, p.owner, 'accept', String(e.id))
  alertParticipants(p, id, 'accept', p.owner, e.user)
}
// Extra points for other results the asker found helpful, paid by the site: once per author,
// never the adopted author or the asker, and in all no more than the round's bounty.
function awardHelpful(p, b, winner, helpful, strict = false) {
  // winner is the adopted result's event row.
  const extra = Math.min(r.helpfulMax, Math.round((b.amount * r.helpfulPercent) / 100))
  const paid = all(
    "select e.user,j.delta from journal j join events e on e.id=j.event where j.reason='helpful' and j.pool=?",
    b.id,
  )
  const rewarded = new Set([winner.user, ...paid.map((x) => x.user)])
  let budget = b.amount - paid.reduce((n, x) => n + x.delta, 0)
  for (const id of new Set(helpful)) {
    if (id === winner.id || !extra) continue
    const h = one(
      "select * from events where id=? and post=? and pool=? and kind='submit' and redacted=0",
      id,
      p.id,
      b.id,
    )
    check(h && h.user !== p.owner, '只能勾选这一回合里别人的成果', 409)
    if (rewarded.has(h.user)) {
      check(!strict, '同一位作者每回合只能拿一次', 409)
      continue
    }
    check(budget >= extra, '额外奖励总额不能超过本轮悬赏', 409)
    budget -= extra
    rewarded.add(h.user)
    entry(h.user, 'helpful', b.id + '-' + h.id, p.id, { pool: b.id, event: h.id, delta: extra })
    notify(h.user, p.id, h.id, 'helpful', extra)
  }
}
// After adopting, the asker can still mark other results of that round as helpful until its deadline.
export function markHelpful(p, id) {
  const e = work(p.id, id)
  const b = one('select * from pools where id=?', e.pool)
  check(
    b?.state === 'settled' && b.winner && (!b.due || Date.now() < b.due),
    '这一回合已不能再勾选',
    409,
  )
  check(id !== b.winner, '这份成果已经被采纳', 409)
  awardHelpful(p, b, one('select id,user from events where id=?', b.winner), [id], true)
  refresh(p.id)
  return { ok: true }
}
// Each eligible author receives one share. Independent high-reputation votes count.
function expire(p, b, now) {
  // One share per author, represented by the first eligible entry.
  const eligible = all(
    `select e.id,e.user from events e where e.pool=? and e.kind='submit' and e.redacted=0 and not exists
 (select 1 from votes v where v.post=e.post and v.event=e.id and v.direction=-1 and v.valid and v.user<>? and not exists
  (select 1 from events participant where participant.pool=e.pool and participant.user=v.user and participant.kind='submit')) order by e.created,e.id`,
    b.id,
    p.owner,
  )
  const authors = new Set()
  const works = eligible.filter((w) => {
    if (authors.has(w.user)) return false
    authors.add(w.user)
    return true
  })
  check(
    run(
      "update pools set state=?,closed=? where id=? and state='open'",
      works.length ? 'settled' : 'returned',
      now,
      b.id,
    ).changes,
    '已结算',
    409,
  )
  if (!works.length) {
    entry(p.owner, 'return', b.id, p.id, { held: -b.amount, delta: b.amount, pool: b.id })
    notify(p.owner, p.id, null, 'returned', b.amount)
  } else {
    notify(p.owner, p.id, null, 'expired', works.length)
    entry(p.owner, 'release', b.id, p.id, { pool: b.id, held: -b.amount })
    const each = Math.floor(b.amount / works.length)
    let rest = b.amount - each * works.length
    for (const w of works) {
      const amount = each + (rest-- > 0 ? 1 : 0)
      if (amount) {
        entry(w.user, 'split', b.id + '-' + w.id, p.id, { pool: b.id, event: w.id, delta: amount })
        notify(w.user, p.id, w.id, 'split', amount)
      }
    }
  }
  refresh(p.id)
  activity(p.id, p.owner, 'expire', String(b.id))
}
export function paused(post) {
  return !!one("select 1 from reports where post=? and status in ('credit_review','proposed')", post)
}
// A round can be cancelled only before anyone submits to it.
export function cancelBlocked(post, pool) {
  return (
    paused(post) ||
    !!one("select 1 from reports where post=? and status='open' and event=0", post) ||
    !!one("select 1 from events where pool=? and kind='submit' and redacted=0", pool)
  )
}
export function cancel(p, pool) {
  const b = one("select * from pools where id=? and post=? and state='open'", pool, p.id)
  const now = Date.now()
  check(b && !cancelBlocked(p.id, pool), '已有成果或待处理举报，无法取消', 409)
  run("update pools set state='returned',closed=? where id=?", now, pool)
  entry(p.owner, 'cancel', pool, p.id, { delta: b.amount, held: -b.amount, pool })
  refresh(p.id)
  if (!b.parent) run("update posts set state='cancelled' where id=?", p.id)
  run('update revisions set version=version+1 where post=?', p.id)
  return { pool, refunded: b.amount }
}
// Rounds from before Dec 2026 may still sit in a review window; they settle when it ends.
function decide(p, pool, now = Date.now()) {
  const b = one("select * from pools where id=? and post=? and state in ('open','notice')", pool, p.id)
  if (!b || p.hidden || paused(p.id) || !b.due || b.due > now) return
  if (b.state === 'notice') settle(p, b, work(p.id, b.winner), now)
  else expire(p, b, now)
}
// The deadline is enforced even between timer ticks and after a restart.
export function advance(post) {
  const p = one('select * from posts where id=? and hidden=0', post)
  if (p)
    for (const b of all("select id from pools where post=? and state in ('open','notice')", post))
      decide(p, b.id)
}
// A dispute the asker raised and no admin handled in time counts as no problem, so the round settles.
function lapseDisputes(now) {
  for (const x of all(
    `select x.id,x.post,x.event,p.owner,e.user from reports x join posts p on p.id=x.post join events e on e.id=x.event
 where x.status='credit_review' and x.event>0 and x.reporter=p.owner and x.created<=? limit 100`,
    now - r.disputeWait,
  ))
    try {
      atomic(() => {
        if (
          !run(
            "update reports set status='cleared',reviewed=? where id=? and status='credit_review'",
            now,
            x.id,
          ).changes
        )
          return
        run('update revisions set version=version+1 where post=?', x.post)
        for (const user of [x.user, x.owner]) {
          notify(user, x.post, x.event, 'reviewed')
          setImmediate(() => personal(user, 'notice'))
        }
        advance(x.post)
      })
    } catch (e) {
      console.warn('Dispute lapse deferred', x.id, e.message)
    }
}
export function sweep() {
  const now = Date.now()
  lapseDisputes(now)
  const rows = all(
    `select distinct post from pools b where state in ('open','notice') and due<=? and not exists(select 1 from posts p where p.id=b.post and p.example=1) and not exists
 (select 1 from reports where post=b.post and status in ('credit_review','proposed')) limit 100`,
    now,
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
export function dispute(p, id, reason) {
  const e = work(p.id, id)
  check(
    !paused(p.id) && one("select 1 from pools where id=? and state='open'", e.pool),
    '当前无法发起争议',
    409,
  )
  check(
    !one(
      "select 1 from reports where post=? and event=? and (reporter=? or status in ('cleared','quality'))",
      p.id,
      id,
      p.owner,
    ),
    '已提交或已复核',
    409,
  )
  run(
    "insert into reports(post,event,reporter,reason,created,status) values(?,?,?,?,?,'credit_review')",
    p.id,
    id,
    p.owner,
    reason,
    Date.now(),
  )
  run('update revisions set version=version+1 where post=?', p.id)
  notify(e.user, p.id, id, 'reviewing')
  setImmediate(() => personal(e.user, 'notice'))
  return { ok: true }
}
export function review(p, id, accept, helpful = []) {
  const e = work(p.id, id)
  const b = one('select * from pools where id=?', e.pool)
  check(b?.state === 'open', '这一回合已结束', 409)
  if (accept) {
    check(!paused(p.id), '人工复核中', 409)
    settle(p, b, e, Date.now(), helpful)
    return { ok: true }
  }
  run('update events set disputed=? where id=?', e.disputed ? null : Date.now(), id)
  notify(e.user, p.id, id, e.disputed ? 'reconsider' : 'declined')
  setImmediate(() => personal(e.user, 'notice'))
  return { ok: true }
}
function spamPost(p) {
  for (const b of all("select * from pools where post=? and state in ('open','notice')", p.id)) {
    run("update pools set state='burned',closed=? where id=?", Date.now(), b.id)
    entry(p.owner, 'burn', b.id, p.id, { held: -b.amount, pool: b.id })
  }
  entry(p.owner, 'post_penalty', p.id, p.id, {
    delta: -r.postPenalty,
    rep: repChange(p.owner, -r.repPenalty),
  })
  run("update posts set hidden=1,state='spam' where id=?", p.id)
  run('delete from claims where post=?', p.id)
}
function foldWork(p, e, malicious) {
  run('update events set redacted=1 where id=?', e.id)
  if (malicious)
    entry(e.user, 'work_penalty', e.id, p.id, {
      delta: -r.workPenalty,
      rep: repChange(e.user, -r.repPenalty),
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
  const author = e?.user ?? p.owner
  const self = author === user
  check(!self || !legacy, '不能给自己投票', 403)
  const previous = one('select * from votes where post=? and event=? and user=?', p.id, event, user)
  if (emoji !== null) {
    const counts = voteCounts(p.id, event)
    const prior = previous && (previous.emoji ?? (previous.direction === 1 ? '👍' : '👎'))
    check(
      canReact(counts, prior, legacy ? (direction === 1 ? '👍' : '👎') : emoji),
      '最多三种表情，赞同和不赞同各最多两种',
      409,
    )
  }
  if (legacy) check(!previous, '已经投票', 409)
  check(p.state !== 'cancelled', '已取消', 409)
  const highVoter = high(user)
  // Only a high-reputation member's downvote counts. Likes from anyone count, for reputation.
  const independent =
    !e ||
    (user !== p.owner &&
      !one("select 1 from events where pool=? and user=? and kind='submit'", e.pool, user))
  const valid = +(!self && (direction === 1 || (highVoter && independent)))
  check(
    direction !== -1 || !e || !one("select 1 from pools where winner=? and state='settled'", event),
    '已采纳的成果不能再踩',
    409,
  )

  if (!legacy && ((emoji !== null && previous?.emoji === emoji) || (!previous && emoji === null)))
    return { votes: votesFor(p.id, event, user) }
  // A like gives the author +1 reputation from a high-reputation member, +0.2 from anyone else.
  let rep = emoji !== null && direction === 1 && !self ? (highVoter ? r.likeHigh : r.likeLow) : 0
  // An ordinary member's likes add at most one like's worth to the same person per day.
  if (rep && !highVoter) {
    const given = one(
      `select coalesce(sum(v.rep),0) n from votes v join posts q on q.id=v.post
 left join events w on w.id=v.event and v.event>0
 where v.user=? and v.created>? and coalesce(w.user,q.owner)=? and not (v.post=? and v.event=?)`,
      user,
      Date.now() - 86400000,
      author,
      p.id,
      event,
    ).n
    rep = Math.max(0, Math.min(rep, r.likeLow - given))
  }
  const change = rep - (previous?.rep ?? 0)
  if (emoji === null) run('delete from votes where post=? and event=? and user=?', p.id, event, user)
  else
    run(
      `insert into votes(post,event,user,direction,valid,created,emoji,rep) values(?,?,?,?,?,?,?,?)
 on conflict(post,event,user) do update set direction=excluded.direction,valid=excluded.valid,created=excluded.created,emoji=excluded.emoji,rep=excluded.rep`,
      p.id,
      event,
      user,
      direction,
      valid,
      Date.now(),
      emoji ?? null,
      rep,
    )
  recordLikeChange(p.id, event, user, author, change)
  run('insert into revisions values(?,1) on conflict(post) do update set version=version+1', p.id)
  const votes = votesFor(p.id, event, user)
  if (self) return { votes }
  const hidden = queueReview(p.id, event)
  return hidden ? { votes, hidden: true, pending: true } : { votes }
}

function recordLikeChange(post, event, user, author, change) {
  if (change)
    entry(
      author,
      'like',
      [post, event, user, Date.now(), Math.random().toString(36).slice(2, 6)].join('-'),
      post,
      {
        event: event || null,
        rep: repChange(author, change),
      },
    )
}

// Called inside the deletion transaction. Do not trigger a fresh moderation review.
export function clearWorkParticipation(post, user) {
  const reaction = one('select rep from votes where post=? and event=0 and user=?', post, user)
  if (reaction) {
    run('delete from votes where post=? and event=0 and user=?', post, user)
    if (reaction.rep) {
      const { owner } = one('select owner from posts where id=?', post)
      recordLikeChange(post, 0, user, owner, -reaction.rep)
    }
  }
  run('delete from claims where post=? and user=?', post, user)
  run(
    "update agent_leases set state='released',ended=?,reason='work deleted' where post=? and user=? and state='active'",
    Date.now(),
    post,
    user,
  )
}

// Keep reactions visible, but recuse contributors even when they voted before submitting.
export function joinedCompetition(post, user, pool) {
  run(
    'update votes set valid=0 where post=? and user=? and direction=-1 and valid=1 and event in(select id from events where pool=?)',
    post,
    user,
    pool,
  )
}

// Two counting downvotes on content nobody else liked hide it until an admin decides.
// Liked and downvoted content stays up as a dispute for the admin.
function queueReview(post, event) {
  const author = event
    ? one('select user from events where id=?', event)?.user
    : one('select owner from posts where id=?', post)?.owner
  const { down, up } = one(
    `select count(*) filter (where direction=-1 and valid) down,
 count(*) filter (where direction=1 and user<>?) up from votes where post=? and event=?`,
    author,
    post,
    event,
  )
  if (
    down < r.threshold ||
    one(
      "select 1 from reports where post=? and event=? and status in ('cleared','quality','credit_review','proposed')",
      post,
      event,
    )
  )
    return false
  run(
    "insert into reports(post,event,reason,created,status) values(?,?,?,?,'credit_review')",
    post,
    event,
    up ? '有赞也有高声誉踩，请判断 / Liked and downvoted' : '两位高声誉成员踩 / Two downvotes',
    Date.now(),
  )
  if (up) return false
  if (event) run('update events set redacted=1 where id=?', event)
  else run('update posts set hidden=1 where id=?', post)
  notify(author, post, event, 'hidden')
  return true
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
  const result = malicious ? 'malicious' : action === 'clear' ? 'cleared' : 'quality'
  run('update reports set status=?,reviewed=? where id=?', result, now, id)
  if (appeal)
    run(
      'update appeals set status=?,reviewed=? where report=?',
      malicious ? 'upheld' : 'restored',
      now,
      id,
    )
  if (action === 'clear') {
    run('update votes set valid=0 where post=? and event=? and direction=-1', post, event)
    run('update revisions set version=version+1 where post=?', post)
  }
  if (event) {
    const e = one("select * from events where id=? and post=? and kind='submit'", event, post)
    check(e)
    for (const user of [e.user, p.owner]) {
      notify(user, post, event, 'reviewed')
      setImmediate(() => personal(user, 'notice'))
    }
    if (action === 'clear') run('update events set redacted=0 where id=?', event)
    else foldWork(p, e, malicious)
  } else if (malicious) spamPost(p)
  else run('update posts set hidden=0 where id=?', post)
  if (malicious) voidHolds(event ? one('select user from events where id=?', event).user : p.owner)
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

// Remove reactions, including self-reactions and votes already excluded from scoring.
// Reverse only the reputation actually awarded, never a settled bounty.
export function removeBannedReactions(user) {
  const rows = all(
    `select v.post,v.event,v.rep,case when v.event=0 then p.owner else e.user end author
     from votes v join posts p on p.id=v.post
     left join events e on e.id=v.event and e.post=v.post where v.user=?`,
    user,
  )
  if (!rows.length) return 0
  for (const { post, event, rep, author } of rows) {
    if (rep && author) recordLikeChange(post, event, user, author, -rep)
  }
  run(
    `insert into revisions(post,version) select distinct post,1 from votes where user=?
     on conflict(post) do update set version=version+1`,
    user,
  )
  return run('delete from votes where user=?', user).changes
}

export function ban(user, on = true) {
  check(one('select 1 from users where id=?', user), 'User not found', 404)
  run('update users set banned=? where id=?', +on, user)
  if (!on) return { user, banned: false }
  run('delete from sessions where user=?', user)
  run('delete from claims where user=?', user)
  const votes = removeBannedReactions(user)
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
