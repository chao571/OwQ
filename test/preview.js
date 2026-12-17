import { chromium } from 'playwright'
import { start } from './helpers.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
  p.setDefaultTimeout(5500)
  let failed = true
  p.on('request', (r) => {
    if (r.url().includes('/unfurl?') || r.url().startsWith('https:')) requests.push(r.url())
  })
  await p.route(/^https:/, (r) => {
    const url = r.request().url()
    if (url.includes('react-tweet.vercel.app')) {
      if (failed) {
        failed = false
        return r.fulfill({ status: 503, body: '{}' })
      }
      const text = '小实验：如何让网页动效更自然？'
      return r.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: {
          data: {
            id_str: '123456',
            created_at: '2026-01-09T10:20:00Z',
            text,
            display_text_range: [0, text.length],
            favorite_count: 13,
            conversation_count: 3,
            user: {
              screen_name: 'demo',
              name: '设计示例',
              profile_image_url_https: 'https://example.org/avatar.jpg',
            },
          },
        },
      })
    }
    if (url.includes('player.bilibili'))
      return r.fulfill({ body: '<p>Player</p>', contentType: 'text/html' })
    return r.fulfill({ body: readFileSync('server/lake.jpg'), contentType: 'image/jpeg' })
  })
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
  await p.locator('.composer textarea').first().click()
  const field = p.locator('.composer .vditor-sv')
  await p.locator('.ComposerBody-header input').fill('网页动效的设计参考')
  await p.locator('.actions button[aria-pressed]').filter({ hasText: '公开' }).click()
  await field.fill('https://github.com/hidden/sample')
  await p.locator('.preview-article .resource-card').waitFor()
  await p.waitForTimeout(800)
  assert.ok(!requests.some((url) => url.includes('hidden')))
  await field.press('Control+a')
  await field.evaluate((node, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    node.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, 'https://x.com/demo/status/123456\nhttps://github.com/owq/test\n[https://www.bilibili.com/](https://www.bilibili.com/video/BV1P5UFzCEwc/?trackid=demo)')
  await p.waitForTimeout(500)
  await p.locator('.actions button[aria-pressed]').filter({ hasText: '私有' }).click()
  const preview = p.locator('.editor-preview')
  await preview.locator('.owq-tweet .resource-error button').click()

  await preview.getByText('小实验：如何让网页动效更自然？').waitFor()
  await preview.getByText('示例仓库说明').waitFor()
  await preview.locator('.media-cover').waitFor()
  assert.match(await preview.innerText(), /TypeScript/)
  assert.match(await preview.innerText(), /2:25/)
  assert.equal(await preview.getByText('https://www.bilibili.com/').count(), 0)
  await preview.locator('[aria-expanded=false]').click()
  await preview.locator('iframe').waitFor()
  await preview.locator('[aria-expanded=true]').click()
  await p.locator('.preview-zoom').click()
  await p.locator('.reading-preview .repo-stats').waitFor()
  await p.locator('.reading-preview .react-tweet-theme').waitFor()
  if (process.argv.includes('--evidence')) await p.screenshot({ path: 'UDF/preview-large.png' })
  await p.keyboard.press('Escape')
  await preview.locator('.react-tweet-theme').waitFor()
  await preview.evaluate((el) => (el.scrollTop = 0))
  await p.waitForTimeout(500)
  if (process.argv.includes('--evidence')) await p.screenshot({ path: 'UDF/preview-editor.png' })
  await switchLanguage('ko-KR')
  await checkLang('ko')
  await field.waitFor()
  assert.match(await field.innerText(), /github.com/)
  await p.setViewportSize({ width: 360, height: 820 })
  await p.locator('.preview-head button:not(.preview-zoom)').click()
  await preview.locator('.repo-stats').waitFor()
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.argv.includes('--evidence')) await p.screenshot({ path: 'UDF/preview-mobile.png' })
  assert.deepEqual(errors, [])
  console.log('语言切换、隐私、推文重试、仓库、视频及移动预览通过')
} finally {
  await browser?.close()
  await app.stop()
}
