// Local privileged moderation, including a separate credit decision before any penalty.
import { resolveCredit, seed, ban, refund } from './credits.js'
import { one, run, all, atomic } from './store.js'
import { check } from './common.js'
const [, , command = 'list', id, user, ref] = process.argv
const action = command === 'hide' ? 'redact' : command
if (action === 'list') {
  console.log(
    JSON.stringify({
      pendingCredits: all(
        "select * from reports where status in ('credit_review','proposed') order by id limit 100",
      ),
      dmReports: all('select * from dm_reports order by id desc limit 100'),
      credit: all('select * from credit_flags order by rowid desc limit 100'),
      reports: all("select * from reports where status='open' order by id limit 100"),
      appeals: all("select * from appeals where status='open' order by id limit 100"),
      signals: all('select * from flags order by rowid desc limit 100'),
    }),
  )
} else if (action === 'dm-view') {
  console.table(
    all(
      'select m.id,m.sender,m.body,m.links from direct_messages m join dm_reports r on r.dm=m.id where r.id=?',
      +id,
    ),
  )
} else if (['dm-hide', 'dm-restore'].includes(action)) {
  console.log(
    run(
      'update direct_messages set hidden=? where id=(select dm from dm_reports where id=?)',
      +(action === 'dm-hide'),
      +id,
    ),
  )
} else if (action === 'seed') {
  // Make a founding member trusted, the root of all later endorsements.
  atomic(() => console.log(JSON.stringify(seed(+id))))
} else if (action === 'ban' || action === 'unban') {
  atomic(() => console.log(JSON.stringify(ban(+id, action === 'ban'))))
} else if (action === 'refund') {
  // Return a request's open bounties to its owner, e.g. after a takedown.
  atomic(() => console.log(JSON.stringify(refund(+id))))
} else if (action === 'takedown') {
  // Hide a post (takedown POST) or one contribution (takedown POST EVENT) at once,
  // even with a bounty attached. The bounty stays frozen; see refund.
  atomic(() => {
    const post = +id,
      event = +(user || 0)
    check(one('select 1 from posts where id=?', post), 'Post not found', 404)
    check(
      !event ||
        one("select 1 from events where id=? and post=? and kind in ('submit','comment')", event, post),
      'Event not found',
      404,
    )
    const report = run(
      "insert into reports(post,event,reason,created,status) values(?,?,'运营下架 / Operator takedown',?,'open')",
      post,
      event,
      Date.now(),
    ).lastInsertRowid
    hide(one('select * from posts where id=?', post), event)
    run("update reports set status='redact',reviewed=? where id=?", Date.now(), report)
    console.log(JSON.stringify({ report }))
  })
} else
  atomic(() => {
    const report = one('select * from reports where id=?', id)
    if (['credit_review', 'proposed'].includes(report?.status)) {
      if (action === 'inspect') {
        console.log(
          JSON.stringify({
            report,
            content: report.event
              ? one('select * from events where id=?', report.event)
              : one('select * from posts where id=?', report.post),
            appeal: one('select * from appeals where report=?', id),
            votes: all('select * from votes where post=? and event=?', report.post, report.event),
          }),
        )
        return
      }
      return resolveCredit(report, action)
    }
    if (action === 'uphold') {
      check(
        report?.status === 'redact' &&
          run(
            "update appeals set status='upheld',reviewed=? where report=? and status='open'",
            Date.now(),
            id,
          ).changes,
        'Open appeal required',
      )
      return
    }
    check(
      report && ['dismiss', 'redact', 'restore'].includes(action),
      'Use dismiss, redact or restore with a report id',
    )
    const p = one('select * from posts where id=?', report.post)
    const event = report.event
    const key = 'moderated-' + p.id + '-' + event
    if (action === 'restore') {
      const saved = one('select value from meta where key=?', key)
      check(report.status === 'redact')
      if (!saved) {
        // Earlier community moderation kept the original in place.
        check(one("select 1 from sqlite_master where name='invites'"))
        check(
          run(
            event
              ? 'update events set redacted=0 where id=? and redacted=1'
              : 'update posts set hidden=0 where id=? and hidden=1',
            event || p.id,
          ).changes,
        )
        run("update reports set status='restore',reviewed=? where id=?", Date.now(), report.id)
        run(
          "update appeals set status='restored',reviewed=? where report=? and status='open'",
          Date.now(),
          report.id,
        )
        return
      }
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
      )
      if (action === 'redact') hide(p, event)
    }
    run('update reports set status=?,reviewed=? where id=?', action, Date.now(), report.id)
    console.log('Review recorded.')
  })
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
