import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { start } from './helpers.js'
const app = await start(4090, {
  PUBLIC_URL: 'http://127.0.0.1:4090',
  MOCK_CARDS: '1',
  GOOGLE_TRANSLATE_ENABLED: '1',
  GOOGLE_TRANSLATE_API_KEY: 'mock',
  GOOGLE_CLIENT_ID: 'mock',
  GOOGLE_CLIENT_SECRET: 'mock',
  LINUXDO_CLIENT_ID: 'mock',
  LINUXDO_CLIENT_SECRET: 'mock',
  GH_CLIENT: 'browser-test',
  GH_SECRET: 'simulated',
  DEMO: '1',
  WISH_MIN: '10',
  NOTICE_MS: 500,
})
let browser
try {
  // The ticker requires reputation as well as a qualifying reward.
  const db = new DatabaseSync(app.env.DATA_DIR + '/demo.sqlite')
  db.exec('update users set reputation=100 where id in (select owner from posts)')
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM ||
      (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : null) ||
      (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  const a = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 960 } }),
    b = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } })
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
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.goto(app.url)
    await p.locator('.landing-feed article').first().waitFor()
    await p.locator('.work-card').first().waitFor()
    await p.evaluate(() => document.fonts.ready)
    if (process.argv.includes('--evidence'))
      await p.screenshot({
        path: p === a ? 'test-results/home.png' : 'test-results/mobile.png',
        animations: 'disabled',
      })
    assert.ok((await p.locator('.landing-feed').innerText()).includes('信用分'))
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }

  const author = (await (await a.request.get(app.url + '/api/home')).json()).me.id
  db.prepare('update users set reputation=100 where id=?').run(author)
  db.close()
  await a.reload()
  const face = a.locator('.face-switch')
  await face.waitFor()
  const look = () => face.locator('svg').getAttribute('data-look')
  assert.equal(await face.locator(':scope > svg').count(), 1)
  assert.equal(await face.locator(':scope > span').count(), 0)
  const composerSurface = a.locator('.studio .composer')
  assert.equal(await composerSurface.locator('[data-goop=layer]').count(), 0)
  assert.match(await composerSurface.evaluate((el) => getComputedStyle(el).boxShadow), /inset/)
  assert.equal(await a.locator('.shelf-heading .cushion').count(), 2)
  const firstCard = a.locator('.request-card').first()
  await firstCard.locator('.react-add').click()
  await firstCard.locator('.reaction-picker:popover-open').waitFor()
  await a.keyboard.press('Escape')
  await firstCard.hover({ position: { x: 75, y: 5 } })
  assert.equal(await a.locator('[data-goop=card]').count(), 0)
  for (const selector of ['.mast nav button', '.composer .pencil']) {
    const control = a.locator(selector).first()
    await control.hover()
    assert.equal(await control.locator('[data-goop=layer]').count(), 0)
  }
  await a.getByRole('heading', { name: '许愿' }).waitFor()
  await a.getByRole('heading', { name: '最近', exact: true }).waitFor()
  await a.evaluate(() => scrollTo(0, 0))
  const initialLook = await look()
  const center = await face.boundingBox()
  await a.mouse.move(center.x + center.width / 2, center.y + center.height / 2)
  await a.mouse.down()
  await a.mouse.move(center.x + center.width + 44, center.y - 12, { steps: 6 })
  assert.equal(await face.getAttribute('data-pulling'), 'true')
  assert.match(await face.getAttribute('style'), /--pull/)
  await a.mouse.up()
  assert.equal(await face.getAttribute('data-pulling'), null)
  assert.equal(await look(), initialLook)
  assert.equal(await a.locator('.ai-fan').isVisible(), false)
  await face.click()
  assert.notEqual(await look(), initialLook)
  await a.locator('.ai-fan').waitFor()
  const centreIndex = () =>
    a
      .locator('.ai-fan-item')
      .evaluateAll((items) => items.findIndex((el) => el.hasAttribute('data-centre')))
  const startIndex = await centreIndex()
  const count = await a.locator('.ai-fan-item').count()
  await a.mouse.wheel(0, 480)
  await a.waitForFunction(
    (i) => document.querySelectorAll('.ai-fan-item')[i].hasAttribute('data-centre'),
    (startIndex + 1) % count,
  )
  await a.mouse.wheel(0, -120)
  await a.waitForFunction(
    (i) => document.querySelectorAll('.ai-fan-item')[i].hasAttribute('data-centre'),
    startIndex,
  )
  const afterTop = await look()
  await a.mouse.click(center.x + center.width / 2, center.y + center.height / 2)
  await a.locator('.ai-fan').waitFor({ state: 'hidden' })
  assert.notEqual(await look(), afterTop)
  await a.locator('.foot .motion').click()
  assert.equal(await face.evaluate((el) => getComputedStyle(el).animationName), 'none')
  assert.equal(await a.locator('.shell').getAttribute('data-motion'), 'paused')
  await a.locator('.foot .motion').click()
  assert.equal(await a.locator('.shell').getAttribute('data-motion'), 'play')
  await a.evaluate(() => scrollTo(0, 0))
  assert.equal(await a.locator('.home-link').count(), 0)
  await a.locator('.ai-launch').click()
  await a.locator('.ai-fan').waitFor()
  await a.keyboard.press('Escape')
  await a.locator('.ai-fan').waitFor({ state: 'hidden' })

  const strip = a.locator('.recent-viewport')
  const position = () => strip.evaluate((el) => el.scrollLeft)
  await a.waitForFunction(() => document.querySelector('.recent-viewport')?.scrollLeft > 4)
  assert.equal(await strip.locator('.recent-track').count(), 2)
  const queue = []
  for (let offset = 0; ; offset += 10) {
    const batch = await (await a.request.get(app.url + '/api/wishes?offset=' + offset)).json()
    queue.push(...batch.items)
    if (!batch.more) break
  }
  assert.ok(queue.length > 10)
  assert.ok(queue.every((wish, i) => !i || queue[i - 1].bounty >= wish.bounty))
  const tracks = await strip
    .locator('.recent-track')
    .evaluateAll((rows) => rows.map((row) => Array.from(row.children, (c) => c.getAttribute('href'))))
  assert.deepEqual(
    tracks[0],
    queue.map((wish) => '/post/' + wish.id),
  )
  assert.deepEqual(tracks[1], tracks[0])
  assert.equal(await strip.locator('[aria-hidden=true] a:not([tabindex="-1"])').count(), 0)
  await a.locator('.recent-controls button').click()
  const x = await position()
  await a.waitForTimeout(180)
  assert.equal(await position(), x)
  await strip.evaluate((el) => (el.scrollLeft = el.firstElementChild.offsetWidth - 2))
  await a.locator('.recent-controls button').click()
  await a.waitForFunction(() => document.querySelector('.recent-viewport')?.scrollLeft < 80)
  await strip.hover()
  assert.equal(await strip.getAttribute('data-playing'), 'false')

  const startX = await position()
  const bounds = await strip.boundingBox()
  const midX = bounds.x + bounds.width / 2,
    midY = bounds.y + bounds.height / 2
  await a.mouse.move(midX, midY)
  await a.mouse.down()
  await a.mouse.move(midX - 110, midY, { steps: 7 })
  assert.equal(await strip.getAttribute('data-dragging'), 'true')
  await a.mouse.up()
  assert.equal(a.url(), app.url + '/')
  assert.ok((await position()) > startX + 80)
  await a.mouse.move(2, 2)
  await strip.locator('a').first().focus()
  assert.equal(await strip.getAttribute('data-playing'), 'false')
  await b.goto(app.url + '/explore')
  await b.locator('.search input').focus()
  await b.locator('.search [data-goop-part=input]').waitFor({ state: 'attached' })
  await b.locator('.avatarButton').click()
  await b.locator('.menu.account a').first().hover()
  await b.locator('.menu.account a[data-highlighted]').waitFor()
  await b.locator('.avatarButton').click()
  const choices = b.locator('.tabs button')
  await b.locator('.tabs [data-goop=highlight]').waitFor({ state: 'attached' })
  const first = await choices.first().boundingBox(),
    last = await choices.last().boundingBox()
  await b.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
  await b.mouse.down()
  await b.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 8 })
  await b.locator('.tabs button[data-highlighted]').waitFor()
  assert.equal(await choices.first().getAttribute('aria-pressed'), 'true')
  await b.mouse.up()
  assert.equal(await choices.last().getAttribute('aria-pressed'), 'true')
  await choices.last().press('Home')
  assert.equal(await choices.first().getAttribute('aria-pressed'), 'true')
  // Exercise implicit touch capture on a child button, then transfer it to the tray.
  const touch = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  touch.setDefaultTimeout(5000)
  touch.on('pageerror', (e) => errors.push(e.message))
  await touch.goto(app.url + '/explore')
  const cdp = await touch.context().newCDPSession(touch)
  const tray = await touch.locator('.tabs').boundingBox()
  const slide = (type, x) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd' ? [] : [{ x: tray.x + tray.width * x, y: tray.y + tray.height / 2 }],
    })
  await slide('touchStart', 0.14)
  for (const x of [0.21, 0.35, 0.55, 0.75, 0.84]) await slide('touchMove', x)
  await slide('touchEnd')
  await touch.locator('.tabs button:last-of-type[aria-pressed=true]').waitFor()
  await touch.goto(app.url)
  const card = touch.locator('.request-card').first()
  await card.scrollIntoViewIfNeeded()
  assert.equal(
    await card.evaluate((el) => getComputedStyle(el).webkitTapHighlightColor),
    'rgba(0, 0, 0, 0)',
  )
  const rect = await card.boundingBox()
  const point = { x: rect.x + rect.width - 30, y: rect.y + rect.height / 2 }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await touch.waitForTimeout(700)
  assert.equal(await card.evaluate((el) => getComputedStyle(el, '::after').opacity), '1')
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await touch.waitForTimeout(300)
  assert.equal(new URL(touch.url()).pathname, '/')
  await touch.route(/\/api\/posts\/\d+$/, async (route) => {
    await new Promise((done) => setTimeout(done, 350))
    await route.continue()
  })
  await touch.evaluate(() => {
    window.detailLoading = false
    new MutationObserver(() => {
      if (document.querySelector('.sheet .status')) window.detailLoading = true
    }).observe(document.body, { childList: true, subtree: true })
  })
  await touch.touchscreen.tap(point.x, point.y)
  await touch.waitForTimeout(100)
  assert.equal(await card.isVisible(), true)
  await touch.waitForURL(/post\/\d+$/)
  await touch.locator('.brief').waitFor()
  assert.equal(await touch.evaluate(() => window.detailLoading), false)
  assert.equal(
    await touch.locator('.brief').evaluate((el) => el.offsetWidth),
    await touch.locator('.thread-responses').evaluate((el) => el.offsetWidth),
  )
  await touch.close()
  await b.emulateMedia({ reducedMotion: 'reduce' })
  await b.goto(app.url)
  await b.locator('.recent-track').first().waitFor()
  await b.locator('.recent-controls button').waitFor({ state: 'hidden' })
  assert.equal(await b.locator('.recent-track').count(), 1)
  assert.equal(await b.locator('.shell [data-goop]').count(), 0)
  await b.locator('.recent-controls a').click()
  await b.locator('.work-grid .update-card').first().waitFor()
  const scores = await b.locator('.work-grid .update-type').allTextContents()
  assert.ok(
    scores.length > 1 &&
      scores.every((x, i) => parseInt(x) > 0 && (!i || parseInt(scores[i - 1]) >= parseInt(x))),
  )
  await a.reload()
  await a.locator('.work-card').first().waitFor()
  await a.locator('.recent-controls button[aria-pressed="false"]').click()
  await a.locator('.recent-track a[href^="/post/"]').first().click()
  await a.locator('.credit-thread').waitFor()
  const listReads = []
  const trackList = (r) => {
    if (/^\/api\/(wishes|posts)$/.test(new URL(r.url()).pathname)) listReads.push(r.url())
  }
  a.on('request', trackList)
  await a.goBack()
  await a.locator('.recent-track a').first().waitFor()
  await a.waitForTimeout(200)
  a.off('request', trackList)
  assert.deepEqual(listReads, [])
  await a.goto(app.url + '/gallery')
  await a.locator('.work-card').first().waitFor()
  await a.goto(app.url)
  await b.goto(app.url)
  await b.setViewportSize({ width: 320, height: 720 })

  assert.equal(
    await b.locator('.face-switch').evaluate((el) => getComputedStyle(el).animationName),
    'none',
  )
  await b.locator('.composer textarea').click()
  await b.locator('[data-mode=compose]').waitFor()
  assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  assert.ok(
    await b.locator('.actions .send').evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
  )
  await b.goto(app.url + '/messages')
  await b.locator('.inbox-empty .primary').click()
  await b.waitForURL(/\/explore$/)
  await b.locator('.home-link').click()
  await b.waitForURL(app.url + '/')
  await b.setViewportSize({ width: 390, height: 844 })
  assert.equal(await b.locator('a[href*="?ai="]').count(), 0)
  const draft = a.locator('.composer textarea[name=body]')
  await draft.click()
  assert.equal(await a.locator('.home-link').count(), 0)
  await a.locator('.face-switch').waitFor()
  assert.equal(await a.locator('.composer [title="标签"]').count(), 0)
  await face.click()
  await a.locator('.ai-fan').waitFor()
  await a.keyboard.press('Escape')
  await a.locator('.ai-fan').waitFor({ state: 'hidden' })
  await a.locator('[data-mode=compose]').waitFor()
  await a.locator('.ComposerBody-header input').fill('验证信用分发布标题')
  await a.locator('.composer .rich-body').fill('验证信用分发布流程')
  await face.click()
  await a.locator('.ai-fan').waitFor()
  const beforeClose = await look()
  await a.keyboard.press('Escape')
  await a.locator('.ai-fan').waitFor({ state: 'hidden' })
  assert.equal(await look(), beforeClose)
  assert.equal((await a.locator('.composer .rich-body').innerText()).trim(), '验证信用分发布流程')
  await a.locator('.actions .bounty').click()
  const wheel = a.locator('.credit-wheel')
  await wheel.dispatchEvent('wheel', { deltaY: 100 })
  await a.locator('[name=bounty]').evaluate((el) => {
    if (el.value !== '11') throw Error('wheel increment')
  })
  await a.locator('[name=bounty]').press('ArrowDown')
  assert.equal(await a.locator('[name=bounty]').inputValue(), '10')
  await a.locator('.actions .bounty').click()
  const attachLink = async (text) => {
    const link = a.locator('.composer .rich-body')
    assert.equal(await a.locator('[title^="插入链接"],[title="粘贴链接"]').count(), 0)
    await link.evaluate((node, text) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', text)
      node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, text)
  }
  await attachLink('https://github.com/sti348/owq')
  await a.locator('.composer .rich-body').evaluate((node) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '素材包 链接：https://pan.baidu.com/s/owq 提取码：R4x9')
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await a.locator('.draft-resource').getByText('素材包').waitFor()
  await a.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await a.locator('.draft-resource .resource-code button').click()
  await a.locator('.draft-resource').getByText('已复制').waitFor()
  assert.equal(await a.locator('.attached-link').count(), 2)
  await a.locator('.composer input[type=file]').setInputFiles('test/fixtures/picture.jpg')
  await a.locator('.actions .send').click()
  await a.waitForURL(/post\/\d+$/)
  await a.locator('.credit-thread').waitFor()
  const url = a.url()
  const listed = async () => {
    const id = Number(url.split('/').pop())
    for (let offset = 0; offset < 100; offset += 10) {
      const data = await (await a.request.get(app.url + '/api/wishes?offset=' + offset)).json()
      if (data.items.some((x) => x.id === id)) return true
      if (!data.more) return false
    }
    throw Error('unexpected page count')
  }
  assert.equal(await listed(), true)
  await a.locator('.credit-thread').getByText('github.com/sti348/owq', { exact: true }).waitFor()
  assert.ok((await a.locator('.credit-thread').innerText()).includes('R4x9'))
  await b.goto(url)
  await b.locator('.credit-thread').waitFor()
  assert.equal(await b.locator('a[href^="codex:"]').count(), 0)

  const own = a.locator('.brief .reactions')
  // A slow detail refresh must not undo and replay the optimistic reaction.
  const detail = /\/api\/posts\/\d+$/
  await own.evaluate((el) => {
    window.originalFetch = window.fetch
    window.fetch = async (...args) => {
      if (/\/api\/posts\/\d+$/.test(args[0])) await new Promise((resolve) => setTimeout(resolve, 250))
      return window.originalFetch(...args)
    }
    window.reactionHistory = []
    window.reactionObserver = new MutationObserver(() => {
      const value = el.querySelector('.react-chip[aria-pressed=true]')?.textContent.trim() || ''
      if (value !== (window.reactionHistory.at(-1) ?? '')) window.reactionHistory.push(value)
    })
    window.reactionObserver.observe(el, { childList: true, subtree: true, attributes: true })
  })
  for (const emoji of ['❤️', '🔥']) {
    const refreshed = a.waitForResponse(detail)
    await own.locator('.react-add').click()
    const saved = a.waitForResponse((r) => r.url().endsWith('/vote'))
    await own.locator('.reaction-picker').getByRole('button', { name: emoji }).click()
    const response = await saved
    assert.equal(response.status(), 200)
    assert.equal((await response.json()).votes.net, 0)
    await refreshed
    await own.locator('.react-chip').filter({ hasText: emoji }).waitFor()
  }
  assert.deepEqual(
    await a.evaluate(() => {
      window.fetch = window.originalFetch
      window.reactionObserver.disconnect()
      return window.reactionHistory
    }),
    ['❤️ 1', '🔥 1'],
  )
  const removed = a.waitForResponse((r) => r.url().endsWith('/vote'))
  await own.locator('.react-chip').click()
  assert.equal((await removed).status(), 200)
  await b.reload()
  const reactions = b.locator('.brief .reactions')
  const openPicker = async () => {
    await reactions.locator('.react-add').click()
    await reactions.locator('.reaction-picker:popover-open').waitFor()
  }
  await openPicker()
  await b.keyboard.press('Escape')
  await reactions.locator('.reaction-picker').waitFor({ state: 'hidden' })
  await openPicker()

  const saved = b.waitForResponse((r) => r.url().endsWith('/vote') && r.request().method() === 'POST')
  await reactions.getByRole('button', { name: '🔥' }).click()
  await reactions.locator('.react-chip[aria-pressed=true]').filter({ hasText: '🔥' }).waitFor()
  assert.equal((await saved).status(), 200)
  await b.reload()
  await reactions.locator('.react-chip').filter({ hasText: '🔥' }).waitFor()
  // Hold the request to observe optimistic feedback, then simulate a network failure.
  const pendingVote = new Promise((resolve) => b.route('**/vote', resolve, { times: 1 }))
  await openPicker()
  await reactions.getByRole('button', { name: '💔' }).click()
  await reactions.locator('.react-chip[aria-pressed=true]').filter({ hasText: '💔' }).waitFor()
  await (await pendingVote).abort()
  await reactions.locator('.react-chip[aria-pressed=true]').filter({ hasText: '🔥' }).waitFor()
  await openPicker()
  await reactions.getByRole('button', { name: '💔' }).click()
  await reactions.locator('.react-chip').filter({ hasText: '💔' }).waitFor()
  assert.equal(await reactions.locator('.react-chip').count(), 1)
  assert.doesNotMatch(await reactions.innerText(), /有效|无效|Valid/)
  await reactions.locator('.react-chip').click()
  await reactions.locator('.react-chip').waitFor({ state: 'hidden' })
  assert.equal(await b.locator('.help-action small').count(), 0)
  await b.getByRole('button', { name: '我来帮忙' }).click()
  await b.getByRole('button', { name: '取消认领' }).waitFor()
  await a.getByText('1 人正在帮忙').waitFor()
  await b.getByRole('button', { name: '取消认领' }).click()
  await b.getByRole('button', { name: '我来帮忙' }).click()
  await b.locator('.claim-time').waitFor()
  await b.goto(url + '?submit=1')
  const combined = '网页提交验证\n\n## 做法与思路\n\n对照实验'
  const note = b.locator('#submit .rich-body')
  await note.click()
  await b.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await b.evaluate((text) => navigator.clipboard.writeText(text), combined)
  await note.press('Control+v')
  await b.locator('#submit .rich-body').getByText('做法与思路').waitFor({ state: 'attached' })
  await b.locator('#submit .expand-writer').click()
  await b.locator('#submit[data-expanded-writer] .expand-writer').click()
  assert.match(await note.innerText(), /对照实验/)
  await b.locator('.model-picker summary').click()
  for (const [family, model] of [
    ['Claude', 'Claude Sonnet 4.6'],
    ['Gemini', '仅标注系列'],
  ]) {
    await b.locator('.model-families').getByText(family, { exact: true }).click()
    await b.locator('.model-versions').getByText(model, { exact: true }).click()
  }
  await b.locator('#submit input[type=url]').fill('https://pan.baidu.com/s/a')
  await b.locator('#submit [placeholder="说明"]').fill('测试文件')
  await b.locator('#submit [placeholder^="提取码"]').fill('abc')
  assert.equal(await b.locator('.note-card .rich-body:visible').count(), 1)
  await b.locator('.switcher button').first().press('ArrowRight')
  assert.equal(await b.locator('.switcher button').last().getAttribute('aria-pressed'), 'true')
  await b.locator('#comment .rich-body').fill('请核对结果')
  assert.equal(await b.locator('.model-picker:visible').count(), 0)
  await b.locator('.switcher button').first().click()
  await note.getByText('对照实验').waitFor()
  assert.equal(await note.locator('h2').innerText(), '做法与思路')
  assert.equal(await b.locator('.model-families [data-selected=true]').count(), 2)
  assert.equal(await b.locator('.credit-thread article').count(), 0)
  await b.getByText('确认提交', { exact: true }).click()
  await b.locator('.credit-thread article').getByText('测试文件', { exact: false }).waitFor()
  await b.getByText(/做法与思路 · 对照实验/).waitFor()
  await b.locator('.work-feedback .model-tags a').getByText('Claude Sonnet 4.6').waitFor()
  const solution = b.locator('.solution-card').first()
  assert.equal(await solution.locator('.Post-header').getByText('复制链接').count(), 0)
  await solution.locator('.edit-action').click()
  await solution.locator('.edit-box .rich-body').fill('网页提交验证更新')
  await solution.locator('.edit-box .primary').click()
  await solution.getByText('已修改').waitFor()
  await solution.getByText('网页提交验证更新').waitFor()
  await b.locator('.switcher button').last().click()
  await b.locator('.thread-controls .primary').click()
  assert.equal((await b.locator('#comment .rich-body').innerText()).trim(), '请核对结果')
  await b.locator('#comment .primary').click()
  // Exercise tab switching and resume even when this work fills several screens.
  const beforeTabs = a.viewportSize()
  await a.setViewportSize({ ...beforeTabs, width: 960 })
  await a.locator('.switcher button').last().click()
  await a.getByText('请核对结果', { exact: true }).waitFor()
  const replies = a.locator('.reply-card')
  await replies.last().getByText('回复', { exact: true }).click()
  const reply = a.locator('#comment .rich-body')
  await reply.click()
  await a.locator('#comment .write-bottom').getByRole('button', { name: '提及用户' }).click()
  await a.locator('#comment .mention-options button').first().click()
  await a.keyboard.insertText('已经核对 ')
  await a.keyboard.press('Control+b')
  await a.keyboard.insertText('通过')
  await a.locator('#comment strong').waitFor()
  await a.locator('#comment .rich-body').press('Control+Enter')
  await replies.locator('.forum-quote').waitFor()
  await replies.locator('.mention').first().waitFor()
  assert.equal(await a.locator('.forum-tools input').count(), 0)
  await a.locator('.forum-toggle').click()
  await a.getByText('只看楼主').click()
  assert.equal(await replies.count(), 1)
  await a.getByText('清除筛选').click()
  await a.getByText('最早在前').click()
  assert.equal(await replies.first().locator('.forum-floor').innerText(), '#2')
  await a.locator('.forum-tools input[type=search]').fill('已经核对')
  assert.equal(await replies.count(), 1)
  await replies.locator('.forum-quote').click()
  await a.locator('.reply-card:focus').waitFor()
  assert.equal(await replies.count(), 2)
  await a.locator('[name=floor]').fill('2')
  await a.locator('.forum-tools').getByText('跳转').click()
  assert.equal(await a.locator('.reply-card:focus .forum-floor').innerText(), '#2')
  const id = (await replies.last().getAttribute('id')).slice(6)
  await b.goto(a.url().split('?')[0] + '?event=' + id)
  await b.locator('.reply-card:focus').waitFor()
  assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.argv.includes('--evidence'))
    await a.screenshot({ path: 'test-results/forum.png', animations: 'disabled' })
  await a.locator('.switcher button').first().click()
  await a.locator('.switcher button').last().click()
  await a.getByText(/继续阅读 #/).click()
  await a.locator('.reply-card:focus').waitFor()
  await a.locator('.switcher button').first().click()

  await a.setViewportSize(beforeTabs)
  await a.locator('.solution-card .react-add').click()
  assert.equal(await a.locator('.solution-card .reaction-picker button:enabled').count(), 8)
  assert.equal(await a.locator('.solution-card .reactions [title]').count(), 0)
  await a.locator('.solution-card .reaction-picker button').first().click()
  await a.locator('.solution-card .react-chip').waitFor()
  await a.locator('article .primary').first().click()
  await a.getByText('已采纳', { exact: true }).waitFor()
  assert.equal(await listed(), false)
  await a.getByText('在这份成果上开新一回合').click()
  await a.getByText('确认冻结', { exact: false }).click()
  await a.getByText('接力追加', { exact: false }).waitFor()
  assert.equal(await listed(), true)
  if (process.argv.includes('--evidence')) {
    await a.evaluate(() => window.scrollTo(0, 0))
    await a.screenshot({ path: 'test-results/relay.png', fullPage: true, animations: 'disabled' })
  }
  await b.goto(app.url + '/account')
  await b.getByText('账户设置', { exact: true }).first().waitFor()
  assert.equal(await b.getByText('生成 Token').count(), 0)
  await b.getByText('积分流水').click()
  await b.locator('details p').filter({ hasText: '被采纳' }).waitFor()
  if (process.argv.includes('--evidence')) {
    await b.evaluate(() => window.scrollTo(0, 0))
    await b.screenshot({ path: 'test-results/account.png', animations: 'disabled' })
  }
  for (const width of [390, 1280]) {
    const loginPage = await browser.newPage({
      locale: 'zh-CN',
      hasTouch: width === 390,
      viewport: { width, height: 844 },
    })
    loginPage.setDefaultTimeout(7500)
    await loginPage.addInitScript(() => {
      localStorage.noDemo = '1'
    })
    await loginPage.context().route('https://github.com/login/oauth/authorize**', async (route) => {
      const params = new URL(route.request().url()).searchParams
      assert.equal(params.get('client_id'), 'browser-test')
      assert.equal(params.get('redirect_uri'), app.url + '/api/github/callback')
      await route.fulfill({
        status: 302,
        headers: { location: params.get('redirect_uri') + '?code=ok&state=' + params.get('state') },
      })
    })
    await loginPage.route('https://avatars.githubusercontent.com/u/23', (route) =>
      route.fulfill({ path: 'test/fixtures/picture.jpg', contentType: 'image/jpeg' }),
    )
    await loginPage.goto(app.url + (width === 390 ? '/login' : '/'))
    await loginPage.locator('header.mast').waitFor()
    assert.equal(
      await loginPage
        .locator('header.mast')
        .getByText(/GitHub/)
        .count(),
      0,
    )
    assert.equal(await loginPage.locator('.foot a[href="mailto:owner@owq.ai"]').count(), 1)
    if (width === 390) {
      await loginPage.locator('dialog').getByRole('button', { name: '使用 GitHub 登录' }).waitFor()
      assert.equal(await loginPage.locator('dialog .oauth-option').count(), 3)
      assert.equal(await loginPage.locator('dialog input:focus').count(), 0)
      if (process.argv.includes('--evidence'))
        await loginPage.screenshot({ path: 'test-results/github-login.png', animations: 'disabled' })
      await loginPage.locator('dialog').getByRole('button', { name: '使用 GitHub 登录' }).click()
      await loginPage.waitForURL(app.url + '/')
    } else {
      await loginPage.locator('header.mast').getByRole('button', { name: '登录', exact: true }).click()
      await loginPage.locator('dialog').getByRole('button', { name: '使用 GitHub 登录' }).click()
      await loginPage.locator('.avatarButton').first().waitFor()
    }
    await loginPage.waitForFunction(
      async () => (await (await fetch('/api/home')).json()).me?.login === 'octo',
    )
    if (width === 390) {
      const input = loginPage.locator('dialog .username-form input')
      await input.waitFor()
      assert.equal(await input.inputValue(), 'octo')
      await input.fill('octo-test')
      await loginPage.locator('dialog .username-form button').click()
    }
    await loginPage.waitForFunction(
      async () => (await (await fetch('/api/home')).json()).me?.name === 'octo-test',
    )
    await loginPage.locator('dialog .username-form').waitFor({ state: 'hidden' })
    const avatar = loginPage.locator('.avatarButton img.avatar').first()
    await avatar.waitFor()
    await avatar.evaluate((img) => img.decode())
    assert.equal(await avatar.getAttribute('src'), 'https://avatars.githubusercontent.com/u/23')
    await avatar.evaluate((img) => img.dispatchEvent(new Event('error')))
    await loginPage.locator('.avatarButton .letter').first().waitFor()
    await loginPage.close()
  }
  const guest = await browser.newPage({ locale: 'zh-CN' })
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
  await guest.locator('#submit .rich-body').fill('独立接力方案')
  await guest.locator('#submit input[type=url]').fill('https://github.com/octo/test')
  await guest.locator('#submit .primary').click()
  await guest.context().route('https://github.com/login/oauth/authorize**', async (route) => {
    const params = new URL(route.request().url()).searchParams
    await route.fulfill({
      status: 302,
      headers: { location: params.get('redirect_uri') + '?code=ok&state=' + params.get('state') },
    })
  })
  await guest.locator('dialog .oauth-option').first().waitFor()
  assert.equal(await guest.locator('dialog input').count(), 0)
  await guest.locator('dialog').getByRole('button', { name: '使用 GitHub 登录' }).click()
  await guest.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal((await guest.locator('#submit .rich-body').innerText()).trim(), '独立接力方案')
  await guest.locator('#submit .primary').click()
  await a.getByText('独立接力方案', { exact: true }).waitFor()
  await a.locator('article .primary').last().click()
  await guest.getByText('已采纳', { exact: true }).nth(1).waitFor()
  await guest.goto(app.url + '/account')
  await guest.getByText('积分流水').click()
  await guest.locator('details p').filter({ hasText: '被采纳' }).waitFor()
  const post = async (title) => {
    const r = await b.request.post(app.url + '/api/posts', {
      headers: { 'X-OWQ': '1', 'Idempotency-Key': randomUUID() },
      data: { title, body: '请补充说明', bounty: 10 },
    })
    assert.equal(r.status(), 200)
    return (await r.json()).id
  }
  const refundable = await post('取消未认领任务')
  await b.goto(app.url + '/post/' + refundable)
  await b.getByText('取消并退款', { exact: true }).click()
  await b.getByText('确认', { exact: true }).click()
  await b.getByText('已取消', { exact: true }).waitFor()
  await guest.goto(app.url + '/account')
  await guest.locator('.oauth-options').waitFor()
  assert.equal(await guest.locator('.oauth-option').count(), 3)
  assert.equal(await guest.locator('html').getAttribute('data-theme'), 'light')
  await guest.locator('.mast .theme-btn').click()
  const detailUrl = app.url + '/api/posts/' + refundable
  let detailReads = 0
  guest.on('request', (r) => {
    if (r.url() === detailUrl) detailReads++
  })
  const connected = guest.waitForResponse(detailUrl + '/stream')
  await guest.goto(app.url + '/post/' + refundable)
  await connected
  await guest.waitForTimeout(300)
  assert.equal(detailReads, 1, 'ready should not reload an unchanged thread')
  await guest.locator('.brief').waitFor()
  assert.equal(await guest.locator('html').getAttribute('data-theme'), 'dark')
  await guest.locator('.foot .language-picker select').selectOption('en')
  await guest.locator('.brief').getByText('More details').waitFor()
  await guest.locator('.brief .translate-action').click()
  await guest.locator('.brief').getByText('请补充说明').waitFor()
  assert.deepEqual(errors, [])
  console.log('桌面和移动端验证通过')
} finally {
  await browser?.close()
  await app.stop()
}
