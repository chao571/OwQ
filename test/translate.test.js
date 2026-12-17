import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fragments } from '../shared/translation.js'
test('翻译保护 Markdown，缓存隔离内容与权限', async (t) => {
  const body = 'Hello **world** `Hello` https://example.org/Hello\n\n```js\n// Hello\n```\n- Hello'
  const inline = fragments('Hello ``a ` b``!')
  assert.equal(inline.plain, 'Hello !')
  const pieces = fragments(body)
  assert.equal(pieces.restore(pieces.slots), body)
  assert.throws(() => pieces.restore(['oops']))
  const app = await start(4833, { GOOGLE_TRANSLATE_ENABLED: '1', GOOGLE_TRANSLATE_API_KEY: 'mock' })
  t.after(app.stop)
  const a = client(app),
    b = client(app)
  for (const [i, c] of [a, b].entries())
    await c('auth/register', { name: 'translator' + i, password: 'password123' })
  const { id } = await a('posts', { title: 'Translate', body, bounty: 10 })
  const query = { target_key: 'post:' + id, lang: 'zh' }
  const [first, second] = await Promise.all([a('translate', query), b('translate', query)])
  assert.deepEqual(first, second)
  assert.equal(
    first.translated,
    '你好 **world** `Hello` https://example.org/Hello\n\n```js\n// Hello\n```\n- 你好',
  )
  await a('translate', query)
  const log = readFileSync(join(app.env.DATA_DIR, 'deliveries'), 'utf8')
  assert.equal(log.trim().split('\n').length, 1)
  assert.doesNotMatch(log, /example.org|\/\/ Hello/)
  const work = await b('posts/' + id + '/submit', { body: 'Hello work' })
  assert.equal(
    (await a('translate', { ...query, target_key: 'work:' + work.id })).translated,
    '你好 work',
  )
  const hidden = await a('posts', { title: 'private', body, bounty: 10, private: true })
  await b('translate', { ...query, target_key: 'post:' + hidden.id }, 404)
  await b('translate', { ...query, text: 'arbitrary' }, 400)
  const db = new DatabaseSync(join(app.env.DATA_DIR, 'owq.sqlite'))
  db.function('fold', (s) => s.toLowerCase())
  db.prepare("update posts set body='Hello updated' where id=?").run(id)
  db.close()
  assert.equal((await a('translate', query)).translated, '你好 updated')
})

test('翻译请求使用所选界面语言并拒绝未知语言', async (t) => {
  const app = await start(4836, { GOOGLE_TRANSLATE_ENABLED: '1', GOOGLE_TRANSLATE_API_KEY: 'mock' })
  t.after(app.stop)
  const a = client(app)
  await a('auth/register', { name: 'languages', password: 'password123' })
  const { id } = await a('posts', { title: 'Languages', body: 'Hello world', bounty: 10 })
  const query = { target_key: 'post:' + id }
  for (const lang of ['zh-TW', 'ja', 'ko', 'es', 'fr', 'en']) {
    await a('translate', { ...query, lang })
    const requests = readFileSync(join(app.env.DATA_DIR, 'deliveries'), 'utf8').trim().split('\n')
    assert.equal(JSON.parse(requests.at(-1)).target, lang)
  }
  await a('translate', { ...query, lang: 'invalid' }, 400)
})
