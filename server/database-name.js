import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { env, check } from './common.js'

export function databaseName() {
  const demo = env.DEMO === '1'
  const names = demo ? ['demo', 'community-demo'] : ['owq', 'community']
  const selected = !demo && env.OWQ_DATABASE
  check(!selected || names.includes(selected), 'OWQ_DATABASE must be owq or community')
  const candidates = names.flatMap((name) => {
    const file = (env.DATA_DIR || 'data') + '/' + name + '.sqlite'
    if (!existsSync(file)) return []
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      const version = db.prepare('pragma user_version').get().user_version
      const hasUsers = db
        .prepare("select 1 from sqlite_master where type='table' and name='users'")
        .get()
      const populated = !!(hasUsers && db.prepare('select 1 from users limit 1').get())
      return [{ name, version, populated }]
    } finally {
      db.close()
    }
  })
  const populated = candidates.filter((c) => c.populated)
  const target = selected
    ? candidates.find((c) => c.name === selected)
    : populated.length > 1
      ? populated.find((c) => c.name === 'community' && c.version === 3)
      : populated[0] || candidates.at(-1)
  check(
    target || !candidates.length,
    'Ambiguous database. Back up both files and select OWQ_DATABASE=owq or community.',
  )
  check(
    target?.version !== 2 || target.name !== 'community',
    'Interrupted community import. Restore a completed backup before startup.',
  )
  return target?.name || selected || names[0]
}
