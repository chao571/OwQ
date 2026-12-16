import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { start } from './helpers.js'
const app = await start(4090, { DEMO: '1', NOTICE_MS: 500 })
let browser
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM ||
      (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : null) ||
      (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  const a = await browser.newPage({ viewport: { width: 1440, height: 960 } }),
    b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  for (const p of [a, b]) {
    p.setDefaultTimeout(7500)
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
    })
    await p.goto(app.url)
    await p.locator('.landing-feed article').first().waitFor()
    assert.ok((await p.locator('.landing-feed').innerText()).includes('信用分'))
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await b.locator('.landing-feed article a[href*="?ai=1"]').first().click()
  await b.getByText('复制网页版 AI 提示词').waitFor()
  if (process.argv.includes('--evidence')) {
    await b.locator('#connect-ai').scrollIntoViewIfNeeded()
    await b.screenshot({ path: 'UDF/connect.png', animations: 'disabled' })
  }
  await b.goto(app.url)
  const draft = a.locator('.composer textarea[name=body]')
  await draft.click()
  await draft.fill('验证信用分发布流程')
  await a.locator('.actions .bounty').click()
  await a.locator('[name=bounty]').fill('10')
  await a.locator('button[title="仓库与链接"]').click()
  await a.getByText('添加外部文件链接', { exact: false }).click()
  await a.getByPlaceholder('https://…').fill('https://github.com/sti348/owq')
  await a.getByPlaceholder('资料说明').fill('仓库示例')
  await a.locator('.composer input[type=file]').setInputFiles('public/faces/1.jpg')
  await a.locator('.actions .send').click()
  await a.waitForURL(/post\/\d+$/)
  await a.locator('.credit-thread').waitFor()
  const url = a.url()
  assert.ok((await a.locator('.credit-thread').innerText()).includes('仓库示例'))
  await b.goto(url + '?ai=1')
  await b.getByText('复制网页版 AI 提示词').waitFor()
  await b.getByText('软认领', { exact: true }).click()
  await b.getByText('释放认领', { exact: false }).waitFor()
  const data = {
    body: '接入验证',
    method: '对照实验',
    links: [{ url: 'https://pan.baidu.com/s/a', note: '测试文件', access_code: 'abc' }],
  }
  await b.goto(url + '?submit=1#draft=' + encodeURIComponent(JSON.stringify(data)))
  await b.locator('#submit').waitFor()
  assert.equal(await b.locator('#submit textarea[name=body]').inputValue(), data.body)
  assert.equal(await b.locator('#submit textarea[name=method]').inputValue(), data.method)
  assert.equal(await b.locator('.credit-thread article').count(), 0)
  await b.getByText('确认提交', { exact: true }).click()
  await b.getByText('测试文件', { exact: false }).waitFor()
  await b.locator('#comment textarea').fill('请核对结果')
  await b.locator('#comment .primary').click()
  await a.getByText('请核对结果', { exact: true }).waitFor()
  await a.locator('article .primary').first().click()
  await a.getByText('已采纳', { exact: true }).waitFor()
  await a.getByText('接着完善（追加信用分）').click()
  await a.getByText('确认冻结', { exact: false }).click()
  await a.getByText('接力追加', { exact: false }).waitFor()
  if (process.argv.includes('--evidence')) {
    await a.evaluate(() => window.scrollTo(0, 0))
    await a.screenshot({ path: 'UDF/relay.png', fullPage: true, animations: 'disabled' })
  }
  await b.goto(app.url + '/account')
  await b.getByText('生成 Token', { exact: true }).click()
  await b.getByText('复制密钥').waitFor()
  await b.getByText('撤销', { exact: true }).click()
  await b.getByText('复制密钥').waitFor({ state: 'hidden' })
  await b.getByText('信用分流水').click()
  await b.getByText('帮助结算', { exact: false }).waitFor()
  if (process.argv.includes('--evidence')) {
    await b.evaluate(() => window.scrollTo(0, 0))
    await b.screenshot({ path: 'UDF/account.png', animations: 'disabled' })
  }
  const guest = await browser.newPage()
  guest.setDefaultTimeout(7500)
  guest.on('pageerror', (e) => errors.push(e.message))
  await guest.addInitScript(() => {
    localStorage.noDemo = '1'
  })
  await guest.goto(url + '?submit=1')
  await guest
    .getByRole('button', { name: /接着完善 #/ })
    .first()
    .click()
  await guest.locator('#submit textarea[name=body]').fill('独立接力方案')
  await guest.locator('#submit .primary').click()
  await guest.getByText('没有账户？注册').click()
  await guest.locator('dialog input[name=name]').fill('NewHelper')
  await guest.locator('dialog input[name=password]').fill('local-test-pass')
  await guest.locator('dialog .primary').click()
  await guest.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal(await guest.locator('#submit textarea[name=body]').inputValue(), '独立接力方案')
  await guest.locator('#submit .primary').click()
  await a.getByText('独立接力方案', { exact: true }).waitFor()
  await a.locator('article .primary').last().click()
  await guest.getByText('已采纳', { exact: true }).nth(1).waitFor()
  await guest.goto(app.url + '/account')
  await guest.getByText('信用分流水').click()
  await guest.getByText('帮助结算', { exact: false }).waitFor()
  assert.deepEqual(errors, [])
  console.log('桌面和移动端验证通过')
} finally {
  await browser?.close()
  await app.stop()
}
