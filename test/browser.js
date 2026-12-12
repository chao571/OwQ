import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { start } from './helpers.js'
const app = await start(4090, { DEMO: '1' })
let browser
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  const a = await browser.newPage(),
    b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  for (const p of [a, b]) {
    p.setDefaultTimeout(6000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('dialog', (d) => d.accept())
    await p.goto(app.url)
    await p.locator('article').first().waitFor()
  }
  const click = (p, s) => p.getByRole('button', { name: s, exact: true }).click()
  const fill = (p, name, v) => p.locator('dialog [name="' + name + '"]').fill(v)
  await click(a, '发布需求')
  await fill(a, 'title', '协作测试项目')
  await fill(a, 'body', '完整的测试描述')
  await a.locator('select[name=mode]').selectOption('escrow')
  await fill(a, 'price', '45')
  await fill(a, 'terms', '报告通过测试')
  await a.locator('dialog button[type=submit]').click()
  await click(a, '创建测试订单')
  await click(a, '模拟入金')
  await a.getByText(/模拟担保.*已托管/).waitFor()
  await b.goto(a.url())
  await click(b, '参与协作')
  await b.getByText('已参与', { exact: true }).waitFor()
  await click(b, '提交成果')
  await fill(b, 'body', '验证成功，附上报告')
  await b.locator('dialog summary').filter({ hasText: '附件' }).click()
  await b
    .locator('input[type=file]')
    .setInputFiles({ name: 'report.txt', mimeType: 'text/plain', buffer: Buffer.from('ok') })
  await click(b, '确认提交')
  await b.getByText('report.txt').waitFor()
  await a.reload()
  await click(a, '采纳成果')
  await click(a, '指定悬赏 $45')
  await a.getByText(/模拟担保.*已支付/).waitFor()
  await b.reload()
  await b.locator('.entry.accepted').waitFor()
  await click(b, '接着完善')
  await b.locator('dialog [name=stage]').selectOption('step')
  await fill(b, 'body', '新增可复用的测试用例')
  await click(b, '确认提交')
  await b.getByText('新增可复用的测试用例').waitFor()
  await a.reload()
  await click(a, '采纳成果')
  await a.waitForFunction(() => document.querySelectorAll('.entry.accepted').length === 2)
  assert.equal(await a.getByText(/指定悬赏/).count(), 0)
  await b.locator('.entry.accepted .person').first().click()
  await b.getByText('次采纳').waitFor()
  await click(b, '关闭')
  await click(b, '我的协作')
  await b.getByText('协作测试项目', { exact: true }).first().waitFor()
  await click(a, '关闭')
  await a.locator('dialog').waitFor({ state: 'detached' })
  await a.locator('.search input').fill('协作测试项目')
  await a.waitForFunction(() => document.querySelectorAll('article').length === 1)
  await a.locator('article .save').click()
  await a.locator('.save.active').waitFor()
  await click(a, '我的收藏')
  await a.getByRole('article').getByText('协作测试项目', { exact: true }).waitFor()
  for (const width of [320, 360, 390, 600, 768, 980, 1024, 1366]) {
    await b.setViewportSize({ width, height: 850 })
    for (let i = 0; i < 2; i++) {
      const gap = await b.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.ok(gap <= 1, 'overflow ' + gap + ' at ' + width)
      await b.locator('.tools button').first().click()
    }
  }
  await a.goto(app.url)
  await click(a, '成果展厅')
  await a.locator('dialog .piece').first().click()
  await a.waitForURL(/\/zh\/work\/\d+$/)
  await a.reload()
  await a.locator('dialog .entry').waitFor()
  await click(a, '关闭')
  await a.locator('footer a').first().click()
  await a.getByText('社区如何运作').waitFor()
  // Exercise the hosted preview in a cross-site frame without contacting an external site.
  const embedded = await start(4100, { DEMO: '1', CLOUD_PREVIEW: '1' })
  try {
    const page = await browser.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('https://chatgpt.com/**', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<iframe src="https://owq.test/" width="1100" height="800"></iframe>',
      }),
    )
    await page.route('https://owq.test/**', async (r) => {
      const req = r.request(),
        headers = await req.allHeaders()
      delete headers['accept-encoding']
      delete headers.host
      const res = await fetch(req.url().replace('https://owq.test', embedded.url), {
        method: req.method(),
        body: req.postData(),
        headers,
      })
      await r.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      })
    })
    await page.goto('https://chatgpt.com/test')
    const frame = page.frameLocator('iframe')
    await frame.locator('article').first().waitFor({ timeout: 6000 })
    assert.equal(await frame.locator('.avatarButton').count(), 1)
    await page.close()
  } finally {
    await embedded.stop()
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS · desktop + mobile, two sessions, posting → funding → collaboration → attachment → acceptance → receipt → search and saved, viewport sweep',
  )
} finally {
  await browser?.close()
  await app.stop()
}
