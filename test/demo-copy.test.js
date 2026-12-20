import test from 'node:test'
import assert from 'node:assert/strict'
import { languages } from '../shared/locales.js'
import { demoCopy, list } from '../shared/demo-copy.js'

const media = (body) => body.split('\n').filter((line) => /^(https:|!\[)/.test(line))
test('All built-in demos have localized copy with their original media', () => {
  for (const item of list) {
    for (const lang of Object.keys(languages)) {
      const title = demoCopy('title', item.title, lang)
      const body = demoCopy('body', item.body, lang)
      assert.ok(title && body)
      assert.deepEqual(media(body), media(item.body))
      if (lang === 'zh') {
        assert.equal(title, item.title)
        assert.equal(body, item.body)
      } else {
        assert.notEqual(title, item.title)
        assert.notEqual(body, item.body)
      }
    }
  }
  assert.equal(demoCopy('body', 'Edited demo', 'en'), null)
})
