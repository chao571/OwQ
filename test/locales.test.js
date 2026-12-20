import { test } from 'node:test'
import assert from 'node:assert/strict'
import { languages, systemLanguage } from '../shared/locales.js'
import messages from '../src/messages.json' with { type: 'json' }
import guides from '../src/guide.json' with { type: 'json' }
test('按浏览器优先级、文字和地区选择语言', () => {
  for (const [input, result] of [
    ['zh-Hant', 'zh-TW'],
    ['zh-Hans-HK', 'zh'],
    ['zh_MO', 'zh-TW'],
    ['zh-SG', 'zh'],
    ['en-GB', 'en'],
    ['ko-KR', 'ko'],
    ['ja-JP', 'ja'],
    ['es-MX', 'es'],
    ['fr-CA', 'fr'],
  ]) {
    assert.equal(systemLanguage({ languages: ['bad.tag', 'de', input, 'en'] }), result)
  }
  assert.equal(systemLanguage({ language: 'zh-HK' }), 'zh-TW')
  assert.equal(systemLanguage({ languages: ['de'] }), 'en')
})
test('翻译词条与指南参数完整', () => {
  for (const lang of Object.keys(languages)) {
    if (lang !== 'en' && lang !== 'zh')
      for (const [key, row] of Object.entries(messages)) assert.ok(row[lang], key + ' ' + lang)
    const vars = (s) => s.match(/\{\w+\}/g)?.sort()
    const lines = (g) => [g.title, g.lead, ...g.steps, ...g.sections.flatMap(([h, p]) => [h, ...p])]
    const guide = guides[languages[lang].tag]
    assert.deepEqual(lines(guide).map(vars), lines(guides.en).map(vars))
  }
})
