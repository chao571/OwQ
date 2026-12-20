import test from 'node:test'
import assert from 'node:assert/strict'
import { Marked } from 'marked'
import { cjkEmphasis } from '../shared/cjk-strong.js'

const html = (s) => new Marked({ gfm: true, breaks: true }).use(cjkEmphasis).parseInline(s)
test('中文旁边的 ** 和 * 也能变成粗体和斜体', () => {
  assert.equal(
    html('的**浮空岛城堡（Sky Citadel）**建筑结构'),
    '的<strong>浮空岛城堡（Sky Citadel）</strong>建筑结构',
  )
  assert.equal(html('一个**重点**词'), '一个<strong>重点</strong>词')
  assert.equal(html('这是*斜体*字'), '这是<em>斜体</em>字')
  // Ordinary English emphasis and code are unchanged.
  assert.equal(html('a **b** c'), 'a <strong>b</strong> c')
  assert.equal(html('`**x**`'), '<code>**x**</code>')
  assert.equal(html('2 * 3 * 4'), '2 * 3 * 4')
})

test('中文括号旁的斜体和含行内代码的粗体', () => {
  assert.equal(html('这是*斜体（Sky）*字'), '这是<em>斜体（Sky）</em>字')
  assert.equal(html('的**带 `**` 的文字**'), '的<strong>带 <code>**</code> 的文字</strong>')
})
