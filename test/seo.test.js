import test from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
const port = 4856
const app = await start(port)
test.after(() => app.stop())
const origin = 'http://localhost:' + port
const page = async (path) => {
  const r = await fetch(app.url + path)
  return { r, html: await r.text() }
}
const count = (html, text) => html.split(text).length - 1

test('首页和公开列表页可被收录，带完整的分享与结构化标签', async () => {
  const a = client(app)
  await a('auth/register', { name: 'Seo', password: 'test-password-only' })
  const { id } = await a('posts', {
    title: '帮我整理<数据>',
    body: '## 背景\n\n**需要** 把 [表格](https://example.org/x) 整理成 `CSV`。\n\n```js\nsecret()\n```',
    bounty: 10,
    tags: ['HTML'],
  })
  const home = await page('/')
  assert.equal(home.r.status, 200)
  assert.equal(home.r.headers.get('x-robots-tag'), null)
  assert.equal(count(home.html, '<meta name="description"'), 1)
  assert.equal(count(home.html, '<title>'), 1)
  assert.match(home.html, new RegExp(`<link rel="canonical" href="${origin}/">`))
  assert.match(home.html, new RegExp(`og:image" content="${origin}/og.png"`))
  assert.match(home.html, /"@type":"WebSite"/)
  assert.match(home.html, new RegExp(`href="/zh/post/${id}">帮我整理&#60;数据&#62;`))
  const about = await page('/about')
  assert.match(about.html, new RegExp(`<link rel="canonical" href="${origin}/help">`))
  for (const path of ['/explore', '/gallery', '/recent', '/help', '/transparency']) {
    const { r, html } = await page(path)
    assert.equal(r.status, 200, path)
    assert.equal(r.headers.get('x-robots-tag'), null, path)
    assert.match(html, /<meta name="description" content="[^"]{20,}">/, path)
  }
  for (const path of ['/mine', '/saved', '/account', '/messages', '/inbox', '/login'])
    assert.equal((await fetch(app.url + path)).headers.get('x-robots-tag'), 'noindex', path)
  const card = await fetch(app.url + '/og.png')
  assert.equal(card.headers.get('content-type'), 'image/png')
  const post = await page('/zh/post/' + id)
  assert.equal(count(post.html, '<meta name="description"'), 1)
  assert.match(post.html, /<meta name="description" content="背景 需要 把 表格 整理成 CSV。">/)
  const sitemap = await (await fetch(app.url + '/sitemap.xml')).text()
  assert.ok(sitemap.includes(`<loc>${origin}/explore</loc>`))
  assert.match(
    sitemap,
    new RegExp(`<loc>${origin}/zh/post/${id}</loc><lastmod>\\d{4}-\\d\\d-\\d\\d</lastmod>`),
  )
  const robots = await (await fetch(app.url + '/robots.txt')).text()
  assert.match(robots, /Disallow: \/hooks\//)
})
