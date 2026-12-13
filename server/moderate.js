import { one, all, run } from './store.js'
const [action, id] = process.argv.slice(2)
if (action === 'list') console.table(all('select * from reports order by id desc limit 50'))
else if (['hide', 'restore'].includes(action) && Number.isSafeInteger(+id)) {
  const report = one('select * from reports where id=?', +id)
  if (!report) throw Error('Unknown report')
  const sql = report.event
    ? 'update events set redacted=? where id=? and redacted!=2'
    : 'update posts set hidden=? where id=? and hidden!=2'
  console.log(run(sql, +(action === 'hide'), report.event || report.post))
} else throw Error('list | hide REPORT_ID | restore REPORT_ID')
