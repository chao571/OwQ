import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fragments } from '../shared/translation.js'
test('空行占位符不参与翻译', () => {
  const body = 'Hello world\n\n&nbsp;\n\n&nbsp;\n\nHello&nbsp;world'
  const parts = fragments(body)
  assert.equal(parts.slots.length, 2)
  assert.doesNotMatch(parts.plain, /nbsp/)
  assert.equal(parts.restore(parts.slots), body)
})
test('专名、缩写和独立英文标签保留原文', () => {
  const source = '使用 ChatGPT 和 Claude 生成 API，交给 NovelAI 和 Seedance。'
  const parts = fragments(source)
  assert.doesNotMatch(parts.plain, /ChatGPT|Claude|API|NovelAI|Seedance/)
  assert.equal(parts.restore(parts.slots), source)
  assert.deepEqual(fragments('Mercury\nNew York\nmy_tool').slots, [])
})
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
  const { id } = await a('posts', { title: 'Translate this', body, bounty: 10 })
  const guest = client(app)
  const requests = () =>
    readFileSync(join(app.env.DATA_DIR, 'deliveries'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
  const waitFor = async (count) => {
    for (let i = 0; i < 100; i++) {
      try {
        if (requests().length >= count) return
      } catch {}
      await sleep(30)
    }
    assert.fail('publication did not populate translations')
  }
  await waitFor(14)
  assert.deepEqual(
    new Set(requests().map((x) => x.target)),
    new Set(['zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'en']),
  )
  const query = { target_key: 'post:' + id, lang: 'zh' }
  const [first, second] = await Promise.all([a('translate', query), b('translate', query)])
  assert.deepEqual(first, second)
  assert.equal(
    first.translated,
    '你好 **world** `Hello` https://example.org/Hello\n\n```js\n// Hello\n```\n- 你好',
  )
  await a('translate', query)
  const log = readFileSync(join(app.env.DATA_DIR, 'deliveries'), 'utf8')
  assert.equal(requests().length, 14)
  assert.doesNotMatch(log, /example.org|\/\/ Hello/)
  const read = async (key) => (await guest('translations?lang=zh&keys=' + key))[key]
  assert.equal((await read(query.target_key)).translated, first.translated)
  assert.equal((await read('title:' + id)).translated, 'Translate this')
  assert.equal(requests().length, 14)
  await a('posts/' + id + '/edit', { body: 'Hello updated' })
  await waitFor(21)
  assert.equal((await read(query.target_key)).translated, '你好 updated')
  const work = await b('posts/' + id + '/submit', {
    links: [{ url: 'https://github.com/owq/test' }],
    body: 'Hello work',
  })
  await waitFor(28)
  assert.equal((await read('work:' + work.id)).translated, '你好 work')
  await b('posts/' + id + '/comment', { body: 'Hello comment' })
  await waitFor(35)
  const comment = (await guest('posts/' + id)).events.find((e) => e.kind === 'comment')
  assert.equal((await read('comment:' + comment.id)).translated, '你好 comment')
  const headers = { 'X-OwQ-Language': 'zh' }
  const detail = await guest('posts/' + id, undefined, 200, headers)
  for (const key of ['post:' + id, 'title:' + id, 'work:' + work.id, 'comment:' + comment.id])
    assert.deepEqual(detail.translations[key], await read(key))
  assert.equal((await guest('posts/' + id)).translations, undefined)
  await b('translate', { ...query, text: 'arbitrary' }, 400)
  await guest('translations?lang=invalid&keys=post:1', undefined, 400)
  assert.equal(requests().length, 35)
  const mixed = '请补充说明：Abyss ～昏冥の刻～和Sky And Earth的共通点有哪些？'
  const reply = await b('posts/' + id + '/comment', { body: mixed })
  await waitFor(42)
  const key = 'comment:' + reply.id
  const row = (await guest('translations?lang=en&keys=' + key))[key]
  assert.equal(row.translated, 'More details：Abyss ～昏冥の刻～和Sky And Earth的共通点有哪些？')
  assert.doesNotMatch(JSON.stringify(requests().slice(35)), /Abyss|昏冥|Sky And Earth/)
})
test('中文正文保护完整英文、日文作品名及其间隔', () => {
  const source =
    '​举几个Abyss ～昏冥の刻～和Sky And Earth的共通点：​1同一人物在不同时期通常话会改变给予了我极大的兴趣'
  const f = fragments(source)
  assert.equal(f.chinese, true)
  assert.deepEqual([...f.names], ['Abyss ～昏冥の刻～', 'Sky And Earth'])
  assert.doesNotMatch(f.slots.join(''), /Abyss|昏冥|の刻|Sky|Earth/)
  assert.equal(f.restore(f.slots), source)
  assert.equal(
    f.restore(['Compare [[OWQ0]] and [[OWQ1]].']),
    'Compare Abyss ～昏冥の刻～ and Sky And Earth.',
  )
  const lines = fragments(
    '我喜欢君の名は，想和大家讨论这部作品。\n**sky and earth**\nこんにちは\n`sample`',
  )
  assert.equal(
    lines.restore(['I like [[OWQ0]].']),
    'I like 君の名は.\n**sky and earth**\nこんにちは\n`sample`',
  )
  assert.equal(fragments('これは日本語のテストです。').chinese, false)
  assert.equal(fragments('Please translate this English sentence.').chinese, false)
})
