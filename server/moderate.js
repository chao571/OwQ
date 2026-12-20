// Local privileged moderation, including a separate credit decision before any penalty.
// The same actions are on the website's admin page (/admin) for admin accounts.
import { one, all, run, atomic, migrate } from './store.js'
import {
  reviewReport,
  takedown,
  refundPost,
  dmAction,
  userAction,
  createAdmin,
  queues,
  log,
} from './admin.js'
const [, , command = 'list', id, user] = process.argv
const action = command === 'hide' ? 'redact' : command
const print = (v) => console.log(JSON.stringify(v))
migrate()
if (action === 'list') {
  const q = queues()
  print({
    pendingCredits: q.credit,
    dmReports: q.dm,
    credit: all('select * from credit_flags order by rowid desc limit 100'),
    reports: q.reports,
    appeals: q.appeals,
    signals: all('select * from flags order by rowid desc limit 100'),
    admins: all('select id,name from users where admin=1'),
  })
} else if (action === 'create-admin') {
  // node server/moderate.js create-admin NAME, password from ADMIN_PASSWORD or typed in.
  let password = process.env.ADMIN_PASSWORD
  if (!password) {
    const { createInterface } = await import('node:readline/promises')
    const rl = createInterface({ input: process.stdin, output: process.stderr })
    password = (await rl.question('管理员密码（至少 12 个字符）: ')).trim()
    rl.close()
  }
  atomic(() => print(createAdmin(id, password)))
} else if (action === 'dm-view') {
  console.table(
    all(
      'select m.id,m.sender,m.body,m.links from direct_messages m join dm_reports r on r.dm=m.id where r.id=?',
      +id,
    ),
  )
} else if (['dm-hide', 'dm-restore'].includes(action)) {
  atomic(() => print(dmAction(+id, action.slice(3))))
} else if (['seed', 'ban', 'unban', 'admin', 'unadmin'].includes(action)) {
  // seed makes a founding member trusted, the root of all later endorsements.
  atomic(() => print(userAction(+id, action)))
} else if (action === 'mfa-reset') {
  // Clears an admin's authenticator after a lost phone; they set it up again on /admin.
  atomic(() => {
    run('update users set totp=null,totp_on=0,totp_step=0 where id=? and admin=1', +id)
    run('update sessions set mfa=0 where user=?', +id)
    log(null, 'mfa-reset', +id)
    print({ user: +id, mfa: false })
  })
} else if (action === 'refund') {
  // Return a request's open bounties to its owner, e.g. after a takedown.
  atomic(() => print(refundPost(+id)))
} else if (action === 'takedown') {
  atomic(() => print(takedown(+id, +(user || 0))))
} else if (action === 'inspect') {
  const report = one('select * from reports where id=?', id)
  print({
    report,
    content: report?.event
      ? one('select * from events where id=?', report.event)
      : one('select * from posts where id=?', report?.post),
    appeal: one('select * from appeals where report=?', id),
    votes: all('select * from votes where post=? and event=?', report?.post, report?.event),
  })
} else {
  atomic(() => reviewReport(+id, action))
  console.log('Review recorded.')
}
