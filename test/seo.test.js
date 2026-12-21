import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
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
  assert.match(sitemap, /^<\?xml version="1.0" encoding="UTF-8"\?>/)
  const entries = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1])
  assert.equal(entries.length, 16)
  const locations = new Set()
  for (const entry of entries) {
    const loc = entry.match(/<loc>(.*?)<\/loc>/)[1]
    assert.ok(!locations.has(loc))
    locations.add(loc)
    const { r, html } = await page(loc.slice(origin.length))
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('x-robots-tag'), null)
    assert.ok(html.includes(`rel="canonical" href="${loc}"`))
    assert.equal(count(entry, '<xhtml:link '), 3)
    for (const lang of ['zh', 'en', 'x-default']) {
      const link = entry.match(new RegExp(`hreflang="${lang}" href="[^"]+"`))[0]
      assert.ok(html.includes(link))
    }
  }
  assert.ok(locations.has(origin + '/zh/post/' + id))
  const robots = await (await fetch(app.url + '/robots.txt')).text()
  assert.match(robots, /Disallow: \/hooks\//)
})

test('地图跟踪公开内容修改时间，排除私密、隐藏和已删除内容', async (t) => {
  const db = new DatabaseSync(app.env.DATA_DIR + '/owq.sqlite')
  t.after(() => db.close())
  db.function('fold', { deterministic: true }, (x) => String(x ?? '').toLowerCase())
  db.exec(`
    insert into users(id,name) values(101,'Author'),(102,'Hidden');
    insert into posts(id,owner,title,body,created,updated,private,hidden) values
      (101,101,'Public','Text',1000,2000,0,0),
      (102,102,'Private','Text',1000,2000,1,0),
      (103,102,'Hidden','Text',1000,2000,0,1);
    insert into events(id,post,user,kind,created,updated,redacted) values
      (101,101,101,'submit',3000,4000,0),
      (102,102,102,'submit',5000,6000,0),
      (103,103,102,'submit',5000,6000,0),
      (104,101,102,'submit',5000,6000,3);
  `)
  const map = async () => (await page('/sitemap.xml')).html
  const first = await map()
  assert.doesNotMatch(first, /\/(post|work|user)\/10[234]</)
  assert.match(first, /work\/101<\/loc>\s*<lastmod>1970-01-01T00:00:04.000Z/)
  assert.match(first, /post\/101<\/loc>\s*<lastmod>1970-01-01T00:00:04.000Z/)
  db.exec('update posts set updated=7000 where id=101')
  const next = await map()
  assert.equal(count(next, '<lastmod>1970-01-01T00:00:07.000Z</lastmod>'), 2)
  assert.equal((await page('/sitemap.xml?page=2')).r.status, 404)
})

test('大站地图按中英文对分页，入口只出现一次', async (t) => {
  const db = new DatabaseSync(app.env.DATA_DIR + '/owq.sqlite')
  t.after(() => db.close())
  db.function('fold', { deterministic: true }, (x) => String(x ?? '').toLowerCase())
  db.exec(`
    insert into users(id,name) values(201,'Pager');
    with recursive ids(i) as (values(1000) union all select i+1 from ids where i<6000)
    insert into posts(id,owner,title,body,created,private,hidden)
      select i,201,'Title','Body',1000,0,0 from ids;
  `)
  const index = await page('/sitemap.xml')
  assert.equal(count(index.html, '<sitemap>'), 2)
  const seen = new Set()
  for (const n of [1, 2]) {
    const path = '/sitemap.xml?page=' + n
    assert.ok(index.html.includes('<loc>' + origin + path + '</loc>'))
    const { html } = await page(path)
    assert.equal(html.includes('<loc>' + origin + '/</loc>'), n === 1)
    const urls = new Set([...html.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]))
    for (const url of urls) {
      assert.ok(!seen.has(url))
      seen.add(url)
      if (url.includes('/zh/')) assert.ok(urls.has(url.replace('/zh/', '/en/')))
    }
  }
  for (let i = 1000; i <= 6000; i++) assert.ok(seen.has(origin + '/zh/post/' + i))
})
