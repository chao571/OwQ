// Local operator command. No public task payloads or arbitrary job creation.
import { one, run, all, atomic } from './store.js'
import { check } from './common.js'
import { queue } from './automation.js'
const [, , action = 'list', post, kind] = process.argv
if (action === 'list') {
  console.log(
    JSON.stringify({
      queue: all(
        'select kind,count(*) pending,min(due) due from work group by kind order by due limit 100',
      ),
      failed: all('select * from failed_work order by at desc limit 100'),
    }),
  )
} else {
  check(action === 'retry', 'Use list or retry POST KIND')
  atomic(() => {
    check(one('select 1 from failed_work where post=? and kind=?', post, kind), 'Failed task required')
    queue(Number(post), kind, 0)
  })
}
