import { chromium } from 'playwright'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { start } from './helpers.js'
import sharp from 'sharp'
const app = await start(4090, { DEMO: '1' })
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const errors = []
async function page(width) {
  const p = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  p.on('dialog', (d) => {
    errors.push(d.message())
    d.dismiss()
  })
  p.setDefaultTimeout(10000)
  return p
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
async function ready(p) {
  await p.locator('main[aria-busy=false]').waitFor()
  await p.evaluate(() => document.fonts.ready)
  assert.equal(await p.locator('dialog').count(), 0)
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    p.url() + ' overflow',
  )
}
async function register(p, name) {
  const form = p.locator('.login')
  await click(form, '没有账户？注册')
  await form.locator('[name=name]').fill(name)
  await form.locator('[name=password]').fill('testpass')
  await click(form, '注册')
  await form.waitFor({ state: 'detached' })
}
async function confirmInline(p, name) {
  await click(p, name)
  await click(p, '确认 · ' + name)
}
try {
  const a = await page(1440),
    b = await page(390)
  for (const p of [a, b]) {
    await p.goto(app.url)
    await p.locator('.card').first().waitFor()
    await ready(p)
    await click(p, '精选成果')
    await p.locator('.grid article').first().waitFor()
    await ready(p)
    await click(p, '正在求助')
  }
  const face = a.locator('.hero-face')
  // A dark backdrop exposes any transparent holes in the white discs.
  const { data, info } = await sharp(
    await face.screenshot({ animations: 'disabled', style: '.face-switch { background: black }' }),
  )
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const lightAt = (x, y) =>
    data[Math.floor((y * info.height) / 72) * info.width + Math.floor((x * info.width) / 168)]
  for (const x of [29, 139]) {
    assert.ok(lightAt(x, 30) > 245, 'white eye centre')
    assert.ok(lightAt(x, 50) - lightAt(x, 10) > 45, 'light catches the lower bevel')
    const contrast = lightAt(x + 10, 40) - lightAt(x - 10, 20)
    assert.ok(contrast > 35 && contrast < 80, 'soft inner shadow without a dark eye socket')
  }
  for (const id of ['curious', 'smile', 'wink', 'frame']) {
    await a.locator('.face-switch').click()
    await a.locator('[data-look="' + id + '"]').waitFor()
  }
  await click(a, '修复一张老照片')
  const body = a.locator('.composer textarea')
  assert.match(await body.inputValue(), /照片/)
  const markdown =
    '## 海报\n\n**作品** [bad](javascript:alert(1))\n\n<img src=x onerror="window.bad=true">\n\n```js\nconst answer = 42\n```'
  await body.fill(markdown)
  await a.locator('.composer button[title="标题与标签"]').click()
  await a.getByPlaceholder('自定标题').fill('山景计划')
  await a.getByPlaceholder('标签，用逗号分隔').fill('海报, 山')
  await click(a, '添加悬赏')
  await a.locator('.composer select').selectOption('CNY')
  await a.getByPlaceholder('预算').fill('99')
  await a.getByPlaceholder('一句话验收说明').fill('一张横图')
  await click(a, '公开')
  await a.locator('[data-expression=private]').waitFor()
  await a.reload()
  await a.locator('[data-expression=private]').waitFor()
  assert.equal(await body.inputValue(), markdown)
  await click(a, '私有')
  const file = { name: 'original.jpg', mimeType: 'image/jpeg', buffer: readFileSync('server/lake.jpg') }
  await a.locator('input[type=file]').setInputFiles(file)
  await click(a, '发布需求')
  await register(a, 'Author')
  await a.waitForURL(/\/post\/\d+$/)
  const url = a.url()
  await a.locator('.notice').waitFor()
  await a.getByText('山景计划', { exact: true }).waitFor()
  await a.getByText('¥99').waitFor()
  await a.locator('.markdown strong').waitFor()
  await a.locator('pre code').waitFor()
  assert.equal(await a.locator('.markdown img,.markdown a[href^=javascript]').count(), 0)
  assert.ok(!(await a.evaluate(() => window.bad)))
  assert.equal(await a.evaluate(() => localStorage.getItem('owq:request:guest')), null)
  await a.locator('.picture img').click()
  await a.locator('.lightbox').waitFor()
  await a.keyboard.press('Escape')
  await ready(a)
  await click(a, '编辑 / 补充说明')
  await a.locator('[name=title]').fill('新的山景计划')
  await click(a, '保存')
  await a.getByText('新的山景计划', { exact: true }).waitFor()
  await b.goto(url)
  await click(b, '登录')
  await register(b, 'Maker')
  await b.goto(app.url + '/settings')
  await b.locator('input[type=url]').first().fill('https://ko-fi.com/owq')
  await b.locator('textarea').nth(1).fill('only-author')
  await click(b, '保存设置')
  await b.getByText('已保存').waitFor()
  await b.goto(url)
  const comment = b.locator('#work + section textarea').first()
  await comment.fill('讨论草稿')
  await click(b, '提交成果')
  await b.locator('#work textarea').first().fill('成果草稿')
  await b.reload()
  await click(b, '继续草稿')
  assert.equal(await comment.inputValue(), '讨论草稿')
  assert.equal(await b.locator('#work textarea').first().inputValue(), '成果草稿')
  const html = {
    name: 'test.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<body><button onclick="this.textContent=42">Play</button><script>try{parent.document.body.id="unsafe"}catch{document.body.dataset.isolated="yes"}</script>',
    ),
  }
  await b.locator('#work input[type=file]').setInputFiles([file, html])
  await click(b, '确认提交')
  await b.locator('.entry.work').waitFor()
  await ready(b)
  await click(b, '对比原图')
  await click(b, '查看成果')
  await click(b, '运行沙盒预览')
  const frame = b.frameLocator('iframe')
  await frame.locator('body[data-isolated=yes]').waitFor()
  assert.equal(await b.locator('iframe').getAttribute('sandbox'), 'allow-scripts')
  await frame.locator('button').click()
  await frame.getByText('42').waitFor()
  assert.notEqual(await b.locator('body').getAttribute('id'), 'unsafe')
  await click(b, '发送')
  await b.locator('.comment').waitFor()
  await click(b, '接着完善')
  await b.locator('#work textarea').first().fill('衍生方案')
  await click(b, '确认提交')
  await b.locator('.work').nth(1).waitFor()
  await b
    .locator('.work')
    .nth(1)
    .getByText(/基于成果/)
    .waitFor()
  await a.reload()
  const entry = a.locator('.work').first()
  await confirmInline(entry, '采纳成果')
  await entry.getByText(/only-author/).waitFor()
  await ready(a)
  await confirmInline(entry, '已致谢 / 已支付')
  await entry.getByText(/待确认/).waitFor()
  await b.reload()
  await confirmInline(b.locator('.work').first(), '已收到')
  await b.getByText(/站外自主结算.*已收到/).waitFor()
  await b.locator('.work').first().locator('a[href^="/work/"]').first().click()
  await b.waitForURL(/\/work\/\d+/)
  await b.locator('.work').waitFor()
  await ready(b)
  await b.locator('.work .person').first().click()
  await b.waitForURL(/\/user\/\d+/)
  await b.getByText(/站外双方已确认/).waitFor()
  await ready(b)
  for (const p of [a, b]) {
    for (const path of [
      '/explore',
      '/mine',
      '/saved',
      '/settings',
      '/about',
      '/notifications',
      '/zh/post/1',
      '/en/work/3',
      '/zh/user/1',
    ]) {
      await p.goto(app.url + path)
      await p.locator('main h1').first().waitFor()
      await ready(p)
      if (path === '/en/work/3') {
        await click(p, 'Run sandbox preview')
        const clock = p.frameLocator('iframe')
        await clock.getByText('Start').click()
        await clock.getByText('Pause').waitFor()
        await ready(p)
      }
    }
  }
  const post = async (path, data = {}) => {
    const r = await a.request.post(app.url + '/api/' + path, { headers: { 'X-OWQ': '1' }, data })
    assert.equal(r.status(), 200)
    return r.json()
  }
  const privatePost = await post('posts', {
    title: '仅限受邀伙伴',
    body: '从邀请链接进入',
    private: true,
  })
  const invite = await post('posts/' + privatePost.id + '/invite-link')
  const guest = await page(390)
  await guest.goto(app.url + invite.path)
  await click(guest, '登录并加入')
  await register(guest, 'Visitor')
  await guest.waitForURL(app.url + '/post/' + privatePost.id)
  await guest.getByText('仅限受邀伙伴', { exact: true }).waitFor()
  await ready(guest)
  await post('posts/' + privatePost.id + '/invite-link')
  assert.equal(
    (
      await b.request.post(app.url + '/api' + invite.path, { headers: { 'X-OWQ': '1' }, data: {} })
    ).status(),
    404,
  )
  assert.equal((await b.request.get(app.url + '/api/posts/' + privatePost.id)).status(), 404)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · anonymous draft → publish, media sandbox, comparison, remix, acknowledgements, bilingual pages at 1440 and 390',
  )
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
  await app.stop()
}
