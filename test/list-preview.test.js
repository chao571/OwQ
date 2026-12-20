import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listPreview } from '../src/list-preview.js'

test('request list cards show plain text and keep linked sites apart', () => {
  const body = [
    '标题 需要帮忙',
    '',
    '## 背景',
    '看这个 [仓库](https://github.com/a/b) 和 https://www.bilibili.com/video/BV1xx411c7mD 。',
    '',
    '![截图](attachment:pic.jpg)',
    '![远程](https://example.com/x.png)',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '- [ ] **加粗** 任务 `code` my_var_name',
    '```js',
    'secret()',
    '```',
  ].join('\n')
  const { text, links } = listPreview(body, '标题')
  assert.equal(text, '需要帮忙 背景 看这个 仓库 和 bilibili.com 。 a b 1 2 加粗 任务 code my_var_name')
  assert.deepEqual(
    links.map((u) => u.hostname),
    ['github.com', 'www.bilibili.com'],
  )
  assert.equal(listPreview('只有标题', '只有标题').text, '')
})
