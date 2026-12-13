// Explicit, offline SQLite snapshot. Keep every ledger reference and the source intact.
import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, linkSync, unlinkSync } from 'node:fs'
import { env, check, token } from './common.js'
const dir = env.DATA_DIR || 'data',
  source = dir + '/owq.sqlite',
  destination = dir + '/community.sqlite'
check(
  env.DEMO !== '1' && existsSync(source) && !existsSync(destination),
  'Expected owq.sqlite and no community.sqlite. Stop the site first.',
)
const tmp = destination + '.' + token()
const db = new DatabaseSync(source, { readOnly: true })
try {
  await backup(db, tmp)
  const target = new DatabaseSync(tmp)
  try {
    check(
      target.prepare("select 1 from sqlite_master where type='table' and name='users'").get() &&
        target.prepare('pragma quick_check').get().quick_check === 'ok' &&
        !target.prepare('pragma foreign_key_check').get(),
      'Invalid source database',
    )
    target.exec('pragma user_version=3; pragma wal_checkpoint(truncate)')
  } finally {
    target.close()
  }
  linkSync(tmp, destination)
  console.log('Snapshot ready. Start the site with OWQ_DATABASE=community.')
} finally {
  db.close()
  if (existsSync(tmp)) unlinkSync(tmp)
}
