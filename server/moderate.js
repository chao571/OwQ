// Local, privileged, human-only. Preserve the original for later review.
// Never change the reward recipient, order state, terms, membership or recognition.
import { one, run, all, atomic } from './store.js'
import { check } from './common.js'
const [, , action = 'list', id] = process.argv
if (action === 'list') {
  console.log(
    JSON.stringify({
      reports: all("select * from reports where status='open' order by id limit 100"),
      appeals: all("select * from appeals where status='open' order by id limit 100"),
      signals: all('select * from flags order by rowid desc limit 100'),
    }),
  )
} else
  atomic(() => {
    const report = one('select * from reports where id=?', id)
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
      check(saved && report.status === 'redact')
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
          'update posts set title=?,body=?,tags=?,link=?,repo=?,project=?,terms=?,hidden=0 where id=?',
          data.title,
          data.body,
          data.tags,
          data.link,
          data.repo,
          data.project,
          data.terms,
          p.id,
        )
      run('delete from meta where key=?', key)
      run(
        "update appeals set status='restored',reviewed=? where report=? and status='open'",
        Date.now(),
        report.id,
      )
    } else {
      check(report.status === 'open')
      if (action === 'redact') {
        check(!p.decision || p.state !== 'open', 'Wait for the pending decision')
        check(
          !p.price || p.accepted || p.state !== 'open',
          'Resolve the open bounty before redacting. Use dispute hold if necessary.',
        )
        const data = event
          ? one('select body,link,pr from events where post=? and id=?', p.id, event)
          : one('select title,body,tags,link,repo,project,terms from posts where id=?', p.id)
        check(data && !one('select 1 from meta where key=?', key))
        run('insert into meta values(?,?)', key, JSON.stringify(data))
        if (event)
          run("update events set body='[已隐藏 / Hidden]',link='',pr=null,redacted=1 where id=?", event)
        else
          run(
            "update posts set title='[已隐藏 / Hidden]',body='',tags='',link='',repo='',project=null,terms=null,hidden=1 where id=?",
            p.id,
          )
        run('delete from insights where post=?', p.id)
        run('delete from ai_cache where post=?', p.id)
        run('delete from work where post=?', p.id)
        if (!event) run("delete from insights where kind='related' and value=?", String(p.id))
      }
    }
    run('update reports set status=?,reviewed=? where id=?', action, Date.now(), report.id)
    console.log('Review recorded.')
  })
