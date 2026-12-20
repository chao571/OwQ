import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { ZodError } from 'zod'
export const env = process.env
export const externalOnly = env.NODE_ENV === 'production' || env.EXTERNAL_LOGIN_ONLY === '1'
export const token = () => randomBytes(24).toString('hex')
export const hash = (v) => createHash('sha256').update(v).digest('hex')
export const equal = (a, b) =>
  timingSafeEqual(Buffer.from(hash(String(a))), Buffer.from(hash(String(b))))
export function check(condition, message = 'Invalid input', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { codeHTTP: status })
}
export const normalized = (s) =>
  (s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b\u2060\ufeff]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
// Durable Object SQLite: no custom functions, no BEGIN, ArrayBuffer blobs, binds only on the
// last statement. The adapter keeps the same one/all/run/exec/atomic interface as node:sqlite.
function durable(first) {
  // Read the storage each time: a new Durable Object instance can reuse this loaded module.
  const current = () => globalThis.__owqPlatform?.storage || first
  // A write may change a home response (including via SQL triggers). A
  // rollback can cause a harmless extra refresh. Never persist this hint.
  function invalidateHome() {
    if (globalThis.__owqPlatform) globalThis.__owqPlatform.homeEpoch = null
  }
  const sql = { exec: (...a) => current().sql.exec(...a) }
  const text = (q) => q.replace(/\bfold\(/g, 'lower(')
  const bind = (v) =>
    v === true
      ? 1
      : v === false
        ? 0
        : v instanceof Uint8Array
          ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)
          : v
  const row = (r) => {
    for (const k in r) if (r[k] instanceof ArrayBuffer) r[k] = Buffer.from(r[k])
    return r
  }
  const rows = (q, v) =>
    sql
      .exec(text(q), ...v.map(bind))
      .toArray()
      .map(row)
  return {
    close() {},
    exec(q) {
      if (/^\s*pragma\s+(journal_mode|busy_timeout|wal_checkpoint|user_version)/i.test(q)) return
      invalidateHome()
      sql.exec(text(q))
    },
    one: (q, ...v) => rows(q, v)[0],
    all: (q, ...v) => rows(q, v),
    run(q, ...v) {
      const c = sql.exec(text(q), ...v.map(bind))
      c.toArray()
      const r = sql.exec('select changes() changes,last_insert_rowid() id').one()
      if (r.changes) invalidateHome()
      return { changes: r.changes, lastInsertRowid: r.id }
    },
    atomic: (fn) => current().transactionSync(fn),
  }
}
export function database(name) {
  const storage = globalThis.__owqPlatform?.storage || globalThis.__owqDurableStorage
  if (storage) return durable(storage)
  const dir = env.DATA_DIR || 'data'
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(dir + '/' + name + '.sqlite')
  db.exec('pragma journal_mode=WAL;pragma foreign_keys=ON;pragma busy_timeout=5000')
  db.function('fold', { deterministic: true }, normalized)
  // Only SQL text is cached. Every execution binds its own values.
  const statements = new Map()
  function statement(q) {
    if (!statements.has(q)) {
      if (statements.size >= 160) statements.delete(statements.keys().next().value)
      statements.set(q, db.prepare(q))
    }
    return statements.get(q)
  }
  return {
    close: () => db.close(),
    exec: (sql) => db.exec(sql),
    one: (q, ...v) => statement(q).get(...v),
    all: (q, ...v) => statement(q).all(...v),
    run: (q, ...v) => statement(q).run(...v),
    atomic(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const res = fn()
        db.exec('COMMIT')
        return res
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
}
export function errors(e, req, res, next) {
  if (e instanceof ZodError)
    return res.status(400).json({ error: 'Check the form fields / 请检查填写的内容' })
  if (e.codeHTTP) return res.status(e.codeHTTP).json({ error: e.message })
  if (e.status === 415) return res.status(415).json({ error: 'Unsupported encoding' })
  if (e.status === 413) return res.status(413).json({ error: 'File too large / 文件过大' })
  if (e.status === 400 || e instanceof SyntaxError)
    return res.status(400).json({ error: 'Invalid request' })
  console.error(req.method, req.path, e.name, e.code || '')
  res.status(500).json({ error: 'Service error / 服务暂不可用' })
}
