import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
test('卡片按平台分流，安全还原短链，固定公网地址，七天缓存', async (t) => {
  const app = await start(4831, { MOCK_CARDS: '1', GITHUB_TOKEN: 'fake' })
  t.after(app.stop)
  const c = client(app)
  const card = (url, status) => c('unfurl?url=' + encodeURIComponent(url), undefined, status)
  const log = () =>
    readFileSync(join(app.env.DATA_DIR, 'deliveries'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
  for (const host of ['github.com', 'gitee.com']) {
    for (const [tail, kind] of [
      ['', 'repo'],
      ['/issues/7', 'issue'],
      ['/pull/8', 'pr'],
    ]) {
      const x = await card('https://' + host + '/owq/test' + tail)
      assert.equal(x.kind, kind)
      assert.equal(x.meta.stars, 5)
    }
  }
  assert.equal((await card('https://github.com/private/demo/issues/7')).meta.stars, undefined)
  const count = log().length
  for (const host of [
    'pan.baidu.com',
    'pan.quark.cn',
    'aliyundrive.com',
    'alipan.com',
    '123pan.com',
    'www.123865.com',
    'abc.lanzoux.com',
  ])
    assert.equal((await card('https://' + host + '/s/abc')).kind, 'drive')
  assert.equal((await card('https://x.com/user/status/12345')).meta.id, '12345')
  assert.equal(count, log().length)
  assert.equal((await card('https://b23.tv/v')).title, '影片')
  const yt = await card('https://youtu.be/abcdefghijk?si=x')
  assert.equal(yt.kind, 'video')
  assert.equal(yt.title, '油管视频')
  assert.equal(yt.meta.yt, 'abcdefghijk')
  assert.equal(yt.meta.author, '频道')
  assert.equal((await card('https://www.youtube.com/watch?v=abcdefghijk')).meta.yt, 'abcdefghijk')
  for (const [host, name] of [
    ['youtu.be', 'YouTube'],
    ['www.figma.com', 'Figma'],
  ])
    assert.equal((await card('https://' + host + '/id')).provider, name)
  const url = 'https://xhslink.com/a'
  const item = await card(url)
  assert.equal(item.url, 'https://example.org/page')
  assert.equal(item.image, 'https://example.org/cover.jpg')
  assert.equal(item.title, '示例')
  assert.equal(item.desc, '介绍')
  assert.equal(item.icon, 'https://example.org/favicon.png')
  const hits = log().length
  await card(url)
  assert.equal(log().length, hits)
  const db = new DatabaseSync(join(app.env.DATA_DIR, 'owq.sqlite'))
  db.prepare('update link_cards set updated=? where url=?').run(Date.now() - 8 * 86400000, url)
  db.close()
  await card(url)
  assert.equal(log().length, hits + 3)
  assert.equal((await card('https://t.cn/drive')).kind, 'drive')
  for (const v of [
    'http://site.org',
    'https://127.1',
    'https://[::1]',
    'https://169.254.169.254',
    'https://user@site.org',
    'https://blocked.example.org',
    'https://mixed.example.org',
    'https://t.cn/loop',
    'https://t.cn/local',
    'https://t.cn/plain',
    'https://t.cn/bad',
  ])
    await card(v, 400)
  await card('https://example.org/huge', 413)
  assert.equal((await card('https://t.cn/three')).title, '示例')
  const slow = 'https://example.org/slow'
  assert.ok((await card(slow)).meta.unavailable)
  const before = log().length
  await card(slow)
  assert.equal(log().length, before)
  const cache = new DatabaseSync(join(app.env.DATA_DIR, 'owq.sqlite'))
  cache.prepare('update link_cards set updated=? where url=?').run(Date.now() - 31 * 60000, slow)
  cache.close()
  await card(slow)
  assert.ok(log().length > before)
  for (const row of log()) {
    assert.equal(row.address, '93.184.216.34')
    assert.equal(row.token, row.card.startsWith('https://api.github.com/'))
  }
})
import { driveShare } from '../shared/share.js'
test('仅提取独立分享，保留整段文章和多链接', () => {
  const url = 'https://pan.baidu.com/s/demo'
  assert.equal(driveShare('原稿 链接：' + url + ' 提取码：a23b').access_code, 'a23b')
  for (const s of [
    '正文 ' + url,
    url + ' ' + url,
    '# 标题\n' + url,
    '内容'.repeat(140) + url + ' 提取码：1234',
  ])
    assert.equal(driveShare(s), null)
})
