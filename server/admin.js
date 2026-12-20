// Operator actions shared by the website's admin page and server/moderate.js.
// Every function expects to run inside atomic().
import { scryptSync, randomBytes } from 'node:crypto'
import { clearWorkParticipation, resolveCredit, seed, ban, refund, adjust } from './credits.js'
import { one, run, all, exec } from './store.js'
import { check, env } from './common.js'

exec(`create table if not exists admin_log(
 id integer primary key,admin integer,action text,target text,detail text,created integer);
create table if not exists user_reports(
 id integer primary key,user integer not null references users,reporter integer not null references users,
 reason text not null,created integer not null,status text not null default 'open',reviewed integer,reviewer integer);
create index if not exists open_user_reports on user_reports(status,user);`)

export const isAdmin = (user) =>
  !!user && !!one('select 1 from users where id=? and admin=1 and banned=0', user)

export function log(admin, action, target, detail = null) {
  run(
    'insert into admin_log(admin,action,target,detail,created) values(?,?,?,?,?)',
    admin || null,
    action,
    String(target),
    detail == null ? null : JSON.stringify(detail),
    Date.now(),
  )
}

// Same format and cost as web.js derive(), so the account signs in normally.
export function passwordHash(pass) {
  const salt = randomBytes(24).toString('hex')
  const key = scryptSync(pass, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 }).toString('hex')
  return salt + ':' + key
}

const adminName = /^[\p{L}\p{N}_-]{2,30}$/u

// Create an admin with a password, or promote an existing account by id.
// A founding admin is also seeded as a trusted member.
export function createAdmin(name, password, by = null) {
  check(adminName.test(name || ''), '用户名需 2-30 个字母、数字、_ 或 -')
  check(
    typeof password === 'string' && password.length >= 12 && password.length <= 128,
    '管理员密码至少 12 个字符',
  )
  check(
    !one('select 1 from users where name=?', name),
    '用户名已被使用，请改用 admin <用户ID> 提升现有账户',
    409,
  )
  const id = run(
    'insert into users(name,password,admin) values(?,?,1)',
    name,
    passwordHash(password),
  ).lastInsertRowid
  seed(id)
  log(by, 'admin-create', id, { name })
  return { id, name, admin: true }
}

export function setAdmin(user, on, by = null) {
  check(one('select 1 from users where id=?', user), '找不到这个用户', 404)
  if (!on) {
    check(user !== by, '不能撤销自己的管理员身份')
    check(
      one('select count(*) n from users where admin=1 and banned=0 and id!=?', user).n > 0,
      '至少保留一名管理员',
    )
  }
  run('update users set admin=? where id=?', +on, user)
  log(by, on ? 'admin' : 'unadmin', user)
  return { user, admin: on }
}

// ADMIN_NAME + ADMIN_PASSWORD on first start create the first admin. Afterwards
// the variables are ignored, so the password can be removed from the environment.
export function bootstrapAdmin() {
  const name = (env.ADMIN_NAME || '').trim(),
    password = env.ADMIN_PASSWORD || ''
  if (!name && !password) return null
  if (!name || !password) {
    console.warn('ADMIN_NAME 和 ADMIN_PASSWORD 需要同时设置，已跳过创建管理员')
    return null
  }
  if (one('select 1 from meta where key=?', 'bootstrap-admin:' + name.toLowerCase())) return null
  const existing = one('select id,admin from users where name=?', name)
  if (existing) {
    if (!existing.admin)
      console.warn(
        `用户名 ${name} 已被普通账户占用，没有自动提升。请用 node server/moderate.js admin <用户ID> 指定管理员。`,
      )
    return null
  }
  const made = createAdmin(name, password)
  console.log(`已创建管理员 ${name}（ID ${made.id}）`)
  return made
}

// Users: ban, unban, seed (founding trusted member), admin, unadmin.
export function userAction(user, action, by = null) {
  check(one('select 1 from users where id=?', user), '找不到这个用户', 404)
  if (action === 'admin' || action === 'unadmin') return setAdmin(user, action === 'admin', by)
  check(['ban', 'unban', 'seed'].includes(action), '未知操作')
  if (action === 'ban') {
    check(user !== by, '不能封禁自己')
    check(!one('select 1 from users where id=? and admin=1', user), '请先撤销对方的管理员身份')
  }
  const result = action === 'seed' ? seed(user) : ban(user, action === 'ban')
  log(by, action, user)
  return result
}

// Hide a post (takedown POST) or one contribution (takedown POST EVENT) at once,
// even with a bounty attached. The bounty stays frozen; see refund.
export function takedown(post, event = 0, by = null) {
  check(one('select 1 from posts where id=?', post), '找不到这个帖子', 404)
  check(
    !event ||
      one("select 1 from events where id=? and post=? and kind in ('submit','comment')", event, post),
    '找不到这条成果或讨论',
    404,
  )
  check(
    !one(
      event
        ? 'select 1 from events where id=? and redacted!=0'
        : 'select 1 from posts where id=? and hidden!=0',
      event || post,
    ),
    '已经隐藏',
    409,
  )
  const report = run(
    "insert into reports(post,event,reason,created,status) values(?,?,'运营下架 / Operator takedown',?,'open')",
    post,
    event,
    Date.now(),
  ).lastInsertRowid
  hide(one('select * from posts where id=?', post), event)
  run("update reports set status='redact',reviewed=? where id=?", Date.now(), report)
  log(by, 'takedown', post + (event ? '/' + event : ''))
  return { report }
}

export function refundPost(post, by = null) {
  const result = refund(post)
  log(by, 'refund', post, result)
  return result
}

export function dmAction(report, action, by = null) {
  check(['hide', 'restore'].includes(action), '只能隐藏或恢复')
  check(one('select 1 from dm_reports where id=?', report), '找不到这条举报', 404)
  run(
    'update direct_messages set hidden=? where id=(select dm from dm_reports where id=?)',
    +(action === 'hide'),
    report,
  )
  log(by, 'dm-' + action, report)
  return { report, hidden: action === 'hide' }
}

export const contentAuthor = (r) =>
  r.event
    ? one('select user from events where id=? and post=?', r.event, r.post)?.user
    : one('select owner from posts where id=?', r.post)?.owner

// Reports: credit reviews (clear, quality, propose, penalize), open reports
// (dismiss, redact), hidden content (restore, uphold an appeal).
export function reviewReport(id, action, by = null) {
  const report = one('select * from reports where id=?', id)
  check(report, '找不到这条举报', 404)
  if (by) check(contentAuthor(report) !== by, '不能处理自己的内容', 403)
  if (['credit_review', 'proposed'].includes(report.status)) {
    if (by && report.event)
      check(
        !one(
          `select 1 from posts p join events e on p.id=e.post where e.id=? and
      (p.owner=? or exists(select 1 from events where pool=e.pool and user=? and kind='submit'))`,
          report.event,
          by,
          by,
        ),
        '请由未参与本轮的管理员复核',
        403,
      )
    resolveCredit(report, action)
    log(by, action, 'report ' + id)
    return { report: id, action }
  }
  if (action === 'uphold') {
    check(
      report.status === 'redact' &&
        run(
          "update appeals set status='upheld',reviewed=? where report=? and status='open'",
          Date.now(),
          id,
        ).changes,
      'Open appeal required',
    )
    log(by, action, 'report ' + id)
    return { report: id, action }
  }
  check(
    ['dismiss', 'redact', 'restore'].includes(action),
    'Use dismiss, redact or restore with a report id',
  )
  const p = one('select * from posts where id=?', report.post)
  const event = report.event
  const key = 'moderated-' + p.id + '-' + event
  if (action === 'restore') {
    check(report.status === 'redact', '只有已隐藏的内容可以恢复')
    const saved = one('select value from meta where key=?', key)
    if (!saved) {
      // Earlier community moderation kept the original in place.
      check(
        run(
          event
            ? 'update events set redacted=0 where id=? and redacted=1'
            : 'update posts set hidden=0 where id=? and hidden=1',
          event || p.id,
        ).changes,
        'Nothing to restore',
      )
    } else {
      const data = JSON.parse(saved.value)
      if (event)
        run(
          'update events set body=?,link=?,pr=?,redacted=0 where id=?',
          data.body,
          data.link,
          data.pr,
          event,
        )
      else
        run(
          'update posts set title=?,body=?,tags=?,link=?,repo=?,project=?,hidden=0 where id=?',
          data.title,
          data.body,
          data.tags,
          data.link,
          data.repo,
          data.project,
          p.id,
        )
      run('delete from meta where key=?', key)
    }
    run(
      "update appeals set status='restored',reviewed=? where report=? and status='open'",
      Date.now(),
      report.id,
    )
  } else {
    check(
      report.status === 'open' &&
        !p.hidden &&
        (!event || one('select 1 from events where id=? and redacted=0', event)),
      'Already reviewed',
    )
    if (action === 'redact') hide(p, event)
  }
  run('update reports set status=?,reviewed=? where id=?', action, Date.now(), report.id)
  log(by, action, 'report ' + id)
  return { report: id, action }
}

// A hidden post pauses its bounties. A hidden contribution loses a pending
// acceptance, and its bounty reopens for other work.
function hide(p, event) {
  const key = 'moderated-' + p.id + '-' + event
  const data = event
    ? one('select body,link,pr from events where post=? and id=?', p.id, event)
    : one('select title,body,tags,link,repo,project from posts where id=?', p.id)
  check(data && !one('select 1 from meta where key=?', key))
  run('insert into meta values(?,?)', key, JSON.stringify(data))
  if (event)
    run("update events set body='[已隐藏 / Hidden]',link='',pr=null,redacted=1 where id=?", event)
  else
    run(
      "update posts set title='[已隐藏 / Hidden]',body='',tags='',link='',repo='',project=null,hidden=1 where id=?",
      p.id,
    )
  run('delete from insights where post=?', p.id)
  run('delete from work where post=?', p.id)
  if (!event) run("delete from insights where kind='related' and value=?", String(p.id))
  if (event)
    run(
      "update pools set winner=null,due=null,chosen=null,state='open' where winner=? and state='notice'",
      event,
    )
}

export const queues = () => ({
  credit: all(
    `select r.id,r.post,r.event,r.status,r.reason,r.created,r.reviewed,a.reason appeal,a.status appealStatus
 from reports r left join appeals a on a.report=r.id where r.status in ('credit_review','proposed') order by r.id limit 100`,
  ),
  reports: all(
    "select id,post,event,reporter,reason,created from reports where status='open' order by id limit 100",
  ),
  appeals: all(
    `select a.id,a.report,a.reason,a.created,r.post,r.event from appeals a join reports r on r.id=a.report
 where a.status='open' and r.status='redact' order by a.id limit 100`,
  ),
  dm: all(
    `select r.id,r.reason,r.created,m.sender,m.body,m.hidden from dm_reports r join direct_messages m on m.id=r.dm
 order by r.id desc limit 50`,
  ),
})

// Brings back hidden content as it was. Deleted content cannot come back.
export function restoreContent(post, event = 0, by = null) {
  const p = one('select * from posts where id=?', post)
  check(p, '找不到这个帖子', 404)
  const key = 'moderated-' + post + '-' + event
  const saved = one('select value from meta where key=?', key)
  const hidden = event
    ? one('select redacted from events where id=? and post=?', event, post)?.redacted
    : p.hidden
  check(hidden === 1, hidden >= 2 ? '已删除的内容不能恢复' : '这条内容没有被隐藏', 409)
  if (saved) {
    const data = JSON.parse(saved.value)
    if (event)
      run(
        'update events set body=?,link=?,pr=?,redacted=0 where id=?',
        data.body,
        data.link,
        data.pr,
        event,
      )
    else
      run(
        'update posts set title=?,body=?,tags=?,link=?,repo=?,project=?,hidden=0 where id=?',
        data.title,
        data.body,
        data.tags,
        data.link,
        data.repo,
        data.project,
        post,
      )
    run('delete from meta where key=?', key)
  } else
    run(
      event ? 'update events set redacted=0 where id=?' : 'update posts set hidden=0 where id=?',
      event || post,
    )
  run(
    "update reports set status='restore',reviewed=? where post=? and event=? and status='redact'",
    Date.now(),
    post,
    event,
  )
  log(by, 'restore', post + (event ? '/' + event : ''))
  return { post, event, restored: true }
}

// Deletes a post (and returns its open bounties to the owner) or one reply. The text is wiped
// and cannot be restored; the credit records stay as they were.
export function deleteContent(post, event = 0, by = null, omit = false) {
  const p = one('select * from posts where id=?', post)
  check(p, '找不到这个帖子', 404)
  if (event) {
    const e = one(
      "select user,kind,redacted from events where id=? and post=? and kind in ('submit','comment')",
      event,
      post,
    )
    check(e, '找不到这条成果或讨论', 404)
    check(e.redacted < 2, '已经删除', 409)
    check(!omit || e.kind === 'submit', '仅成果可隐藏删除提示')
    if (e.kind === 'submit') clearWorkParticipation(post, e.user)
    // 2 keeps the deletion notice, 3 omits the entire work from public detail.
    if (!e.redacted) hide(p, event)
    run(
      "update events set body='[已删除 / Deleted]',link='',pr=null,links='[]',redacted=? where id=?",
      omit ? 3 : 2,
      event,
    )
  } else {
    check(p.hidden !== 2, '已经删除', 409)
    const refunded = refund(post).refunded
    if (!p.hidden) hide(p, 0)
    run(
      "update posts set title='[已删除 / Deleted]',body='',tags='',link='',links='[]',repo='',project=null,hidden=2 where id=?",
      post,
    )
    run("update reports set status='redact',reviewed=? where post=? and status='open'", Date.now(), post)
    log(by, 'delete', post, { refunded })
    run('delete from meta where key=?', 'moderated-' + post + '-0')
    return { post, deleted: true, refunded }
  }
  run('delete from meta where key=?', 'moderated-' + post + '-' + event)
  run(
    "update reports set status='redact',reviewed=? where post=? and event=? and status='open'",
    Date.now(),
    post,
    event,
  )
  log(by, 'delete', post + '/' + event, { omit })
  return { post, event, deleted: true }
}

export function adjustCredits(user, delta, reason, by = null) {
  check(typeof reason === 'string' && reason.trim().length >= 2, '请写明原因')
  const result = adjust(user, delta)
  log(by, 'credits', user, { delta, reason: reason.trim() })
  return result
}

// Signs the account out everywhere.
export function signOut(user, by = null) {
  check(one('select 1 from users where id=?', user), '找不到这个用户', 404)
  const n = run('delete from sessions where user=?', user).changes
  log(by, 'signout', user, { sessions: n })
  return { user, sessions: n }
}

// The person picks a new name the next time they open the site.
export function requireRename(user, by = null) {
  check(one('select 1 from users where id=?', user), '找不到这个用户', 404)
  check(user !== by, '改自己的名字请到账户设置')
  run('update users set needs_name=1 where id=?', user)
  log(by, 'rename-required', user)
  return { user, needsName: true }
}

export function reportUser(user, reporter, reason) {
  check(one('select 1 from users where id=?', user), '找不到这个用户', 404)
  check(user !== reporter, '不能举报自己')
  check(
    !one("select 1 from user_reports where user=? and reporter=? and status='open'", user, reporter),
    '你已经举报过，管理员处理后可再次举报',
    409,
  )
  return {
    id: run(
      'insert into user_reports(user,reporter,reason,created) values(?,?,?,?)',
      user,
      reporter,
      reason,
      Date.now(),
    ).lastInsertRowid,
  }
}

// Dismiss a report about a person, or ban them (which closes every open report about them).
export function reviewUserReport(id, action, by = null) {
  const r = one('select * from user_reports where id=?', id)
  check(r, '找不到这条举报', 404)
  check(r.status === 'open', '已经处理过', 409)
  check(['dismiss', 'ban'].includes(action), '未知操作')
  if (by) check(r.user !== by, '不能处理关于自己的举报', 403)
  if (action === 'ban') {
    if (!one('select banned from users where id=?', r.user).banned) userAction(r.user, 'ban', by)
    run(
      "update user_reports set status='ban',reviewed=?,reviewer=? where user=? and status='open'",
      Date.now(),
      by,
      r.user,
    )
  } else
    run("update user_reports set status='dismiss',reviewed=?,reviewer=? where id=?", Date.now(), by, id)
  log(by, 'user-report-' + action, 'user ' + r.user, { report: id })
  return { report: id, action }
}
