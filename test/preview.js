import { chromium } from 'playwright'
import { start } from './helpers.js'
import assert from 'node:assert/strict'

const app = await start(4848, { MOCK_CARDS: '1', DEMO: '1' })
let browser
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM ||
      (process.platform === 'win32'
        ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
        : undefined),
  })
  const p = await browser.newPage({ locale: 'fr-CA', viewport: { width: 1340, height: 1000 } })
  const errors = [],
    requests = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e)
  })
  p.setDefaultTimeout(15000)
  p.on('request', (r) => {
    if (r.url().includes('/unfurl?') || r.url().startsWith('https:')) requests.push(r.url())
  })
  await p.route(/^https:/, (r) => r.abort())
  await p.goto(app.url)
  const picker = p.locator('.language-picker select')
  const checkLang = (lang) => p.waitForFunction((lang) => document.documentElement.lang === lang, lang)
  await checkLang('fr')
  await picker.selectOption('es')
  await checkLang('es')
  await picker.selectOption('ja')
  await p.reload()
  await checkLang('ja')
  const switchLanguage = async (v) =>
    p.evaluate((v) => {
      Object.defineProperty(navigator, 'languages', { configurable: true, value: [v] })
      window.dispatchEvent(new Event('languagechange'))
    }, v)
  await switchLanguage('zh-HK')
  await checkLang('ja')
  await picker.selectOption('auto')
  await checkLang('zh-TW')
  await switchLanguage('zh-CN')
  await checkLang('zh-CN')
  await p.locator('.composer .pencil').click()
  const field = p.locator('.composer .rich-body')
  const style = p.locator('.block-style select')
  await field.click()
  await style.selectOption('1')
  await field.locator('h1').waitFor({ state: 'attached' })
  await p.keyboard.insertText('章节标题')
  await field.press('Enter')
  await p.keyboard.insertText('编辑正文')
  assert.equal(await field.locator('h1').innerText(), '章节标题')
  await field.press('Control+a')
  await p.keyboard.press('Backspace')
  await style.selectOption('0')
  await field.fill('测试链接')
  await field.press('Control+a')
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await p.evaluate(() => navigator.clipboard.writeText('https://example.org'))
  await field.press('Control+v')
  await field.locator('a').waitFor()
  await field.press('Control+z')
  assert.equal(await field.locator('a').count(), 0)
  await field.press('Control+Shift+z')
  await field.locator('a').waitFor()
  await p.locator('.composer button.end[aria-pressed=false]').click()
  await field.fill('https://github.com/hidden/sample')
  await p.locator('.draft-links .address-card').waitFor()
  await p.waitForTimeout(1250)
  assert.ok(!requests.some((url) => url.includes('hidden')))
  assert.equal(await p.locator('.editor-preview,.preview-head').count(), 0)
  await field.press('End')
  await field.press('Enter')
  await p.keyboard.insertText('第二段')
  await field.press('Home')
  await p.locator('.write-bottom input').setInputFiles('test/fixtures/picture.jpg')
  await field.locator('img[src]').evaluate((img) => img.decode())
  await p.waitForFunction(() =>
    Object.values(localStorage).some((v) => v.includes('attachment:1.jpg') && !v.includes('blob:')),
  )
  await p.setViewportSize({ width: 360, height: 800 })
  assert.ok(await field.evaluate((el) => el.getBoundingClientRect().right <= innerWidth))
  assert.equal(await field.locator('img[src]').count(), 1)
  await p.reload()
  await p.locator('.composer .pencil').click()
  await field.getByText('第二段').waitFor()
  await p.locator('.write-bottom input').setInputFiles('test/fixtures/picture.jpg')
  await field.locator('img[src]').evaluate((img) => img.decode())
  assert.equal(await field.locator('img[data-attachment]').count(), 1)
  await p.setViewportSize({ width: 320, height: 700 })
  assert.ok(await field.evaluate((el) => el.getBoundingClientRect().right <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('单栏编辑、图片插入、语言切换及移动端验证通过')
} finally {
  await browser?.close()
  await app.stop()
}
