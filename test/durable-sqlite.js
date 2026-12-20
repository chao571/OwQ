// Test-only stand-in for Durable Object SQL storage, so the suite can run against the adapter in
// server/common.js. It copies the platform's limits: no custom functions, no BEGIN, no
// `pragma user_version`, ArrayBuffer blobs and binds on single statements only.
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync } from 'node:fs'
const dir = process.env.DATA_DIR || 'data'
mkdirSync(dir, { recursive: true })
// Load the legacy migration fixture instead of silently creating an empty store.
const legacy = !existsSync(dir + '/owq.sqlite') && existsSync(dir + '/community.sqlite')
const db = new DatabaseSync(dir + (legacy ? '/community.sqlite' : '/owq.sqlite'))
db.exec('pragma journal_mode=WAL;pragma foreign_keys=ON;pragma busy_timeout=5000')
const toArrayBuffer = (v) =>
  v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v
function exec(q, ...binds) {
  if (/^\s*(begin|commit|rollback|savepoint)\b/i.test(q)) throw Error('use transactionSync')
  if (/pragma\s+user_version/i.test(q)) throw Error('SQLITE_AUTH')
  for (const v of binds)
    if (typeof v === 'boolean' || (v && typeof v === 'object' && !(v instanceof ArrayBuffer)))
      throw Error('unsupported bind ' + typeof v)
  const values = binds.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v))
  let rows = []
  if (!binds.length && !db.prepare(q).columns().length) db.exec(q)
  else {
    if (binds.length && /;\s*\S/.test(q.replace(/'[^']*'/g, '')) && !/\bbegin\b/i.test(q))
      throw Error('binds on a multi-statement query')
    rows = db.prepare(q).all(...values)
  }
  rows = rows.map((r) => {
    for (const k in r) r[k] = toArrayBuffer(r[k])
    return r
  })
  return { toArray: () => rows, one: () => rows[0] }
}
let depth = 0
function transactionSync(fn) {
  if (depth) return fn()
  db.exec('BEGIN IMMEDIATE')
  depth++
  try {
    const res = fn()
    db.exec('COMMIT')
    return res
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  } finally {
    depth--
  }
}
globalThis.__owqDurableStorage = { sql: { exec }, transactionSync }
