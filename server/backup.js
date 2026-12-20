// A copy of the whole database, kept in the image bucket. dailyBackup writes one a day under
// backup/daily/<date>/database.json, reads it back to check every table, and keeps 30 days.
import { all, one, run } from './store.js'
import { check, env } from './common.js'
import { platform, hourly } from './platform.js'
import { folderBucket } from './demos.js'

const KEEP_DAYS = 30
const blob = (v) =>
  v instanceof ArrayBuffer
    ? Buffer.from(v)
    : ArrayBuffer.isView(v)
      ? Buffer.from(v.buffer, v.byteOffset, v.byteLength)
      : null
export function dumpDatabase() {
  const tables = all(
    "select name from sqlite_master where type='table' and name not like 'sqlite_%' and name not like '_cf_%' and name not like 'docs_%' and name<>'docs'",
  )
  const dump = {
    schema: all('select type,name,sql from sqlite_master where sql is not null'),
    tables: {},
  }
  const counts = {}
  for (const t of tables) {
    dump.tables[t.name] = all(`select * from "${t.name}"`).map((row) => {
      const out = {}
      for (const [k, v] of Object.entries(row)) {
        const bytes = blob(v)
        out[k] = bytes ? { base64: bytes.toString('base64') } : v
      }
      return out
    })
    counts[t.name] = dump.tables[t.name].length
  }
  return { text: JSON.stringify(dump), counts }
}
// Writes the copy and reads it back; throws if any table came back short.
export async function writeBackup(bucket, key) {
  const { text, counts } = dumpDatabase()
  await bucket.put(key, text, { httpMetadata: { contentType: 'application/json' } })
  const back = JSON.parse(await (await bucket.get(key)).text())
  for (const [name, n] of Object.entries(counts))
    check(back.tables[name]?.length === n, 'Backup check failed for ' + name)
  return { bytes: text.length, counts }
}
const backupBucket = async () =>
  platform?.bucket || (env.OWQ_BACKUP_FOLDER ? await folderBucket(env.OWQ_BACKUP_FOLDER) : null)
export async function dailyBackup(now = Date.now()) {
  const bucket = await backupBucket()
  if (!bucket) return null
  const day = new Date(now).toISOString().slice(0, 10)
  if (one("select 1 from meta where key='backup-day' and value=?", day)) return null
  const result = await writeBackup(bucket, 'backup/daily/' + day + '/database.json')
  run("insert or replace into meta(key,value) values('backup-day',?)", day)
  // Remove copies older than the kept window.
  const oldest = new Date(now - KEEP_DAYS * 86400000).toISOString().slice(0, 10)
  let cursor
  do {
    const page = await bucket.list({ prefix: 'backup/daily/', cursor })
    for (const o of page.objects) {
      const date = o.key.split('/')[2]
      if (date && date < oldest) await bucket.delete(o.key)
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return { day, ...result }
}
// Runs with the hourly maintenance. A folder bucket (tests, self-hosting) also backs up at start.
export async function startBackups() {
  hourly(() => dailyBackup())
  if (!platform && env.OWQ_BACKUP_FOLDER) await dailyBackup()
}
