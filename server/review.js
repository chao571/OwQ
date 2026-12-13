import { signalLedger } from './pay-notify.js'
// Local operator tool only. No API or payment dispatch. Requires access to the payments volume.
import { database, check, env } from './common.js'
import { z } from 'zod'
const id = z.string().uuid().parse(process.argv[2])
const reference = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{3,80}$/)
  .parse(process.argv[3])
const { one, run, atomic } = database('ledger-' + env.PAY_MODE)
atomic(() => {
  const latest = one('select * from entries where id=? order by seq desc limit 1', id)
  check(
    latest?.state === 'held' && latest.ref === 'dispute',
    'Only a funded dispute without subsequent payments can be reopened.',
  )
  check(
    run("update orders set state='funded' where id=? and state='held' and decision is null", id).changes,
    'Cannot reopen',
  )
  run(
    "insert into entries(id,state,at,ref) values(?,'funded',?,?)",
    id,
    Date.now(),
    'resolved-' + reference,
  )
})
console.log('Dispute reviewed. Settlement is available again. No transfer made.')
await signalLedger(id)
