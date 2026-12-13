import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { ZodError } from 'zod'
export const env = process.env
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
export function database(name) {
  const dir = env.DATA_DIR || 'data'
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(dir + '/' + name + '.sqlite')
  db.exec(
    'pragma journal_mode=WAL;pragma synchronous=NORMAL;pragma foreign_keys=ON;pragma busy_timeout=5000;pragma temp_store=MEMORY;pragma cache_size=-16000',
  )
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
    exec: (sql) => db.exec(sql),
    one: (q, ...v) => statement(q).get(...v),
    all: (q, ...v) => statement(q).all(...v),
    run: (q, ...v) => statement(q).run(...v),
    close: () => {
      statements.clear()
      db.close()
    },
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
  console.error(req.method, req.route?.path, e.name, e.code || '')
  res.status(500).json({ error: 'Service error / 服务暂不可用' })
}

export const sandbox = env.PAY_MODE === 'sandbox'
export const payEnabled = sandbox || env.PAY_MODE === 'shkeeper-test'
check(!env.PAY_MODE || payEnabled, 'Only sandbox or shkeeper-test is allowed')
if (payEnabled) check(env.PAY_SECRET?.length >= 32, 'Set a random PAY_SECRET of at least 32 characters')
