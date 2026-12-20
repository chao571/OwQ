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
  // Nothing is sent when content is published; a reader in a language queues that one language.
  await sleep(300)
  assert.throws(() => requests())
  const read = async (key, lang = 'zh') =>
    (await guest('translations?lang=' + lang + '&keys=' + key))[key]
  const ready = async (key, lang = 'zh') => {
    for (let i = 0; i < 100; i++) {
      const row = await read(key, lang)
      if (row?.translated != null) return row
      await sleep(30)
    }
    assert.fail('translation did not arrive for ' + key)
  }
  const query = { target_key: 'post:' + id, lang: 'zh' }
  assert.deepEqual(await read(query.target_key), { pending: true })
  const first = await ready(query.target_key)
  assert.equal(
    first.translated,
    '你好 **world** `Hello` https://example.org/Hello\n\n```js\n// Hello\n```\n- 你好',
  )
  assert.deepEqual(
    requests().map((x) => x.target),
    ['zh-CN'],
  )
  // Older clients read the same row and never start a request.
  assert.equal((await a('translate', query)).translated, first.translated)
  const log = readFileSync(join(app.env.DATA_DIR, 'deliveries'), 'utf8')
  assert.doesNotMatch(log, /example.org|\/\/ Hello/)
  // An English title read in English is already in English: no request.
  assert.equal((await read('title:' + id, 'en')).translated, 'Translate this')
  assert.equal(requests().length, 1)
  await a('posts/' + id + '/edit', { body: 'Hello updated' })
  assert.equal((await ready(query.target_key)).translated, '你好 updated')
  const work = await b('posts/' + id + '/submit', {
    links: [{ url: 'https://github.com/owq/test' }],
    body: 'Hello work',
  })
  assert.equal((await ready('work:' + work.id)).translated, '你好 work')
  await b('posts/' + id + '/comment', { body: 'Hello comment' })
  const comment = (await guest('posts/' + id)).events.find((e) => e.kind === 'comment')
  assert.equal((await ready('comment:' + comment.id)).translated, '你好 comment')
  await ready('title:' + id)
  const headers = { 'X-OwQ-Language': 'zh' }
  const detail = await guest('posts/' + id, undefined, 200, headers)
  for (const key of ['post:' + id, 'title:' + id, 'work:' + work.id, 'comment:' + comment.id])
    assert.deepEqual(detail.translations[key], await read(key))
  assert.equal((await guest('posts/' + id)).translations, undefined)
  await b('translate', { ...query, text: 'arbitrary' }, 400)
  await guest('translations?lang=invalid&keys=post:1', undefined, 400)
  // Each text went out once per language read: post twice (edited), work, comment, title.
  assert.equal(requests().length, 5)
  const mixed = '请补充说明：Abyss ～昏冥の刻～和Sky And Earth的共通点有哪些？'
  const reply = await b('posts/' + id + '/comment', { body: mixed })
  const key = 'comment:' + reply.id
  // A Chinese text read in Chinese is never sent.
  assert.equal((await read(key, 'zh')).translated, mixed)
  const row = await ready(key, 'en')
  assert.equal(row.translated, 'More details：Abyss ～昏冥の刻～和Sky And Earth的共通点有哪些？')
  assert.equal(requests().length, 6)
  assert.doesNotMatch(JSON.stringify(requests().slice(5)), /Abyss|昏冥|Sky And Earth/)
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
