import { one, all, run } from './store.js'
import { check } from './common.js'
const [action, id, user, ref] = process.argv.slice(2)
if (action === 'list') {
  console.table(all('select * from reports order by id desc limit 50'))
  console.table(all('select * from dm_reports order by id desc limit 50'))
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
} else if (['breach', 'clear-breach'].includes(action)) {
  const p = one("select * from posts where id=? and mode='escrow'", +id)
  check(
    p &&
      (p.owner === +user ||
        one("select 1 from events where post=? and kind='submit' and user=?", +id, +user)),
  )
  if (action === 'breach') {
    check(
      ['held', 'paid', 'refunded', 'funded'].includes(p.settlement) && /^[\w-]{3,80}$/.test(ref || ''),
      'Reviewed case reference required',
    )
    run('insert or replace into defaults_reviewed values(?,?,?)', p.id, +user, ref)
  } else run('delete from defaults_reviewed where post=? and user=?', p.id, +user)
} else if (['hide', 'restore'].includes(action) && Number.isSafeInteger(+id)) {
  const report = one('select * from reports where id=?', +id)
  if (!report) throw Error('Unknown report')
  const sql = report.event
    ? 'update events set redacted=? where id=? and redacted!=2'
    : 'update posts set hidden=? where id=? and hidden!=2'
  console.log(run(sql, +(action === 'hide'), report.event || report.post))
} else
  throw Error(
    'list | [dm-]hide REPORT_ID | [dm-]restore REPORT_ID | dm-view REPORT_ID | breach POST USER REFERENCE | clear-breach POST USER',
  )
