import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { start, client } from './helpers.js'

const admin = { ADMIN_NAME: 'root', ADMIN_PASSWORD: 'admin-password-123' }
test('每天备份一次数据库，只留 30 天', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'owq-backup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const bucket = join(dir, 'bucket')
  let app = await start(4741, { ...admin, DATA_DIR: dir })
  await client(app)('auth/register', { name: 'Alice', password: 'test-password-only' })
  await app.stop()
  const old = join(bucket, 'backup', 'daily', '2020-01-01')
  mkdirSync(old, { recursive: true })
  writeFileSync(join(old, 'database.json'), '{}')
  mkdirSync(join(bucket, 'backup', '2026-12-20-prereset'), { recursive: true })
  writeFileSync(join(bucket, 'backup', '2026-12-20-prereset', 'database.json'), '{}')

  app = await start(4742, { ...admin, DATA_DIR: dir, OWQ_BACKUP_FOLDER: bucket })
  await app.stop()
  const today = new Date().toISOString().slice(0, 10)
  const file = join(bucket, 'backup', 'daily', today, 'database.json')
  const dump = JSON.parse(readFileSync(file, 'utf8'))
  assert.ok(dump.tables.users.some((u) => u.name === 'Alice'))
  assert.ok(dump.schema.length > 0)
  assert.equal(existsSync(join(old, 'database.json')), false)
  // Other backups are left alone.
  assert.ok(existsSync(join(bucket, 'backup', '2026-12-20-prereset', 'database.json')))
  // Same day again: no second copy.
  const first = statSync(file).mtimeMs
  app = await start(4743, { ...admin, DATA_DIR: dir, OWQ_BACKUP_FOLDER: bucket })
  await app.stop()
  assert.equal(statSync(file).mtimeMs, first)
})
