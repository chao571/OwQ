// Run after npm run build with npm run test:layout. Only local demo responses are changed.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { start } from './helpers.js'

const app = await start(4091, { DEMO: '1', PUBLIC_URL: 'http://127.0.0.1:4091' })
let browser
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  const desktop = { width: 1440, height: 900 }
  const page = await browser.newPage({ viewport: desktop, locale: 'zh-CN', reducedMotion: 'reduce' })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const thread = page.locator('.request-layout')
  const tabs = thread.locator('.switcher button')
  const panel = thread.locator('.discussion-panel')
  const prose = '步骤、预期行为和复现结果。\n\n'
  let scenario = 'normal'
  let initialPost
  await page.route('**/api/translations?*', async (route) => {
    if (!initialPost || scenario !== 'normal') return route.continue()
    await new Promise((resolve) => setTimeout(resolve, 80))
    await route.fulfill({
      json: { ['post:' + initialPost.id]: { source: initialPost.body, translated: '首帧译文' } },
    })
  })
  await page.route(/\/api\/posts\/\d+$/, async (route) => {
    const response = await route.fetch()
    const post = await response.json()
    initialPost = post
    if (scenario === 'normal' && route.request().headers()['x-owq-language'])
      post.translations = { ['post:' + post.id]: { source: post.body, translated: '首帧译文' } }
    const work = post.events.find((e) => e.kind === 'submit')
    const reply = post.events.find((e) => e.kind === 'comment')
    if (scenario === 'empty') {
      post.events = []
      post.body = '第一行内容。\n\n第二行内容。'
    }
    if (scenario === 'long') {
      post.owner = { ...post.owner, id: 99999 }
      post.bounty = 10
      post.events = []
      post.body = '第一行\n\n' + '&nbsp;\n\n'.repeat(48) + '最后一行\n\n`&nbsp;`'
    }
    if (scenario === 'legacy') {
      post.body = '短求助'
      reply.body = '![图片](attachment:legacy.png)'
      reply.files = [{ id: 992, name: 'legacy.png', width: null, height: null, preview: 1 }]
      post.events = [reply]
    }
    if (scenario === 'delayed') {
      post.body = '短求助'
      reply.body = '![图片](attachment:sample.jpg)'
      reply.files = [{ id: 991, name: 'sample.jpg', width: 900, height: 900, preview: 1 }]
      post.events = [reply]
    }
    if (scenario === 'photo') {
      post.body = '短求助'
      post.events = [reply]
    }
    if (scenario === 'works') {
      post.events = post.events.filter((e) => e.kind !== 'comment')
      for (let i = 0; i < 6; i++) post.events.push({ ...work, id: 900 + i, body: prose.repeat(9) })
    }
    if (scenario === 'replies') {
      post.body = prose.repeat(15)
      for (let i = 0; i < 16; i++) post.events.push({ ...reply, id: 1000 + i, body: prose.repeat(3) })
    }
    if (scenario === 'wide') {
      post.body =
        'https://example.com/' +
        'a'.repeat(300) +
        '\n\n| Key | Value |\n| --- | --- |\n| A | ' +
        'B'.repeat(240) +
        ' |\n\n```\n' +
        'x'.repeat(400) +
        '\n```'
      post.title = 'LongTitle'.repeat(12)
    }
    await route.fulfill({ response, json: post })
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, options) {
      if (this.matches('.brief[data-arriving]'))
        window.expansion = {
          ...frames[0],
          translated: this.textContent.includes('首帧译文'),
          zIndex: getComputedStyle(this).zIndex,
          shadowCount: document.querySelectorAll('[data-card-shadow]').length,
          bridge: !!document.querySelector('[data-card-bridge][inert]'),
        }
      return animate.call(this, frames, options)
    }
  })
  // Keep both card footers in the fixture even when every seeded task is open.
  await page.route('**/api/posts?**', async (route) => {
    const response = await route.fetch()
    const list = await response.json()
    const other = list.items.find((post) => post.id !== 1)
    if (other) other.restricted = true
    await route.fulfill({ response, json: list })
  })
  await page.goto(app.url)
  // The first seeded thread has both submissions and replies. Feed order is activity-based.
  const card = page.locator('.request-card:has(a[href="/post/1"])').first()
  for (const size of [{ width: 390, height: 844 }, desktop]) {
    await page.setViewportSize(size)
    for (const action of [card.locator('.ai-ask'), page.locator('.request-card .work-count').first()]) {
      await action.waitFor()
      assert.ok(
        await action.evaluate(
          (el) =>
            Math.abs(el.getBoundingClientRect().right - el.parentElement.getBoundingClientRect().right) <
            1,
        ),
      )
    }
  }
  await card.evaluate((el) => el.classList.add('tone-3'))
  await card.click()
  await thread.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const frame = await page.evaluate(() => window.expansion)
  assert.match(frame.transform, /translate.*scale/)
  assert.equal(frame.zIndex, '5')
  assert.ok(frame.translated)
  assert.equal(frame.bridge, false)
  assert.equal(frame.shadowCount, 0)
  assert.notEqual(frame.boxShadow, 'none')
  await page
    .locator('[data-card-bridge], [data-card-shadow], [data-arriving]')
    .first()
    .waitFor({ state: 'detached' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const background = () => thread.locator('.brief').evaluate((el) => getComputedStyle(el).background)
  const openedBackground = await background()
  const url = page.url()
  const touch = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  })
  touch.setDefaultTimeout(6000)
  await touch.goto(url)
  assert.ok(await touch.evaluate(() => matchMedia('(pointer: coarse)').matches))
  for (const [selector, allowed] of [
    ['.brief > h2', true],
    ['.brief .Post-body .markdown p', true],
    ['.brief .Post-header button', false],
  ]) {
    const target = touch.locator(selector).first()
    await target.waitFor()
    assert.equal(await target.evaluate((el) =>
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    ), allowed, selector)
  }
  await touch.close()
  await page.goto(url)
  await thread.waitFor()
  assert.notEqual(openedBackground, await background())
  async function open(name) {
    scenario = name
    await page.goto(url)
    await thread.waitFor()
  }
  await tabs.last().click()
  await thread.locator('.reply-card').first().waitFor()
  assert.deepEqual(await tabs.allTextContents(), ['成果', '讨论'])
  await tabs.first().click()
  // A late media load changes the natural height without changing the post data.
  await thread
    .locator('.brief .Post-body')
    .first()
    .evaluate(async (body) => {
      const img = new Image()
      img.id = 'delayed-media'
      img.src =
        'data:image/svg+xml,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="660"/>')
      body.append(img)
      await img.decode()
    })
  await page.locator('[data-discussion-side="right"]').waitFor()
  const [left, right, discussion] = await thread
    .locator(':scope > :is(.brief,.thread-responses)')
    .evaluateAll((cards) => cards.map((el) => el.getBoundingClientRect().toJSON()))
  assert.equal(discussion.left, right.left)
  assert.ok(Math.abs(left.bottom - discussion.bottom) < 1)
  await page.locator('#delayed-media').evaluate((el) => el.remove())
  await tabs.first().waitFor()

  await open('empty')
  await tabs.last().click()
  await thread.locator('.response-empty').waitFor()
  const edges = await thread
    .locator(':scope > :is(.brief,.thread-responses)')
    .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().bottom))
  assert.equal(edges.length, 2)
  assert.ok(Math.abs(edges[0] - edges[1]) < 1)
  await open('long')
  await page.locator('[data-follow-stack]').waitFor()
  assert.equal(await thread.locator('.brief code').innerText(), '&nbsp;')
  assert.equal(await thread.locator('.brief p').filter({ hasText: '&nbsp;' }).count(), 1)
  assert.ok((await thread.locator('.brief .markdown p').count()) >= 50)
  await page.evaluate(() => scrollTo(0, 650))
  const worksBox = await thread
    .locator(':scope > .thread-responses:not(.discussion-panel)')
    .boundingBox()
  const discussionBox = await panel.boundingBox()
  assert.ok(Math.abs(worksBox.y - 20) < 1, JSON.stringify(worksBox))
  assert.ok(
    Math.abs(discussionBox.y + discussionBox.height - desktop.height + 20) < 1,
    JSON.stringify(discussionBox),
  )
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  const bottoms = await thread
    .locator(':scope > :is(.brief,.discussion-panel)')
    .evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect().bottom))
  assert.ok(Math.abs(bottoms[0] - bottoms[1]) < 1, JSON.stringify(bottoms))
  const area = page.locator('.writing-area')
  for (const button of [
    panel.locator('.primary').first(),
    thread.locator('.works-panel .thread-controls .primary'),
  ]) {
    await button.click()
    await area.scrollIntoViewIfNeeded()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const [left, right, form] = await Promise.all(
      [thread.locator(':scope > .brief'), panel, area].map((el) => el.boundingBox()),
    )
    assert.ok(
      Math.abs(left.y + left.height - right.y - right.height) < 1,
      JSON.stringify({ left, right, form }),
    )
    assert.ok(right.y + right.height <= form.y)
    await area.locator('.writing-heading button').click()
  }
  await open('works')
  await page.locator('[data-discussion-side="left"] .discussion-panel').waitFor()
  assert.ok((await panel.boundingBox()).height < desktop.height)
  await page.evaluate(() => scrollTo(0, 1300))
  await page.waitForFunction(
    () =>
      Math.abs(
        document.querySelector('.discussion-panel').getBoundingClientRect().bottom - innerHeight + 20,
      ) < 1,
  )
  const replyButton = panel.locator('.primary')
  await replyButton.click()
  const editor = page.locator('#comment .rich-body[role=textbox]')
  await editor.fill('尚未发出的回复')
  await page.locator('#comment .rich-body').getByText('尚未发出的回复').first().waitFor()
  await page.locator('#comment .expand-writer').click()
  assert.equal((await page.locator('[data-expanded-writer]').boundingBox()).width, desktop.width)
  await page.keyboard.press('Escape')
  await page.locator('[data-expanded-writer]').waitFor({ state: 'detached' })
  await page.locator('.writing-heading button').click()
  await page.waitForFunction(() => document.activeElement.matches('.discussion-panel .primary'))
  await replyButton.click()
  assert.equal((await editor.innerText()).trim(), '尚未发出的回复')
  const gate = Promise.withResolvers()
  await page.route('**/api/preview/991', async (r) => {
    await gate.promise
    await r.fulfill({ path: 'test/fixtures/picture.jpg' })
  })
  await open('delayed')
  await tabs.last().click()
  const picture = thread.locator('.inline-image')
  await picture.waitFor()
  await page.locator('[data-discussion-side="works-left"]').waitFor()
  const reserved = await picture.boundingBox()
  assert.ok(reserved.height > 300)
  gate.resolve()
  await picture.evaluate((img) => img.decode())
  assert.deepEqual(await picture.boundingBox(), reserved)
  await page.route('**/api/preview/992', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="376" height="127"/>',
    }),
  )
  await open('legacy')
  await tabs.last().click()
  await picture.evaluate((img) => img.decode())
  const small = await picture.boundingBox()
  assert.equal(small.width, 376)
  assert.equal(small.height, 127)
  await open('photo')
  await tabs.last().click()
  const replyCard = thread.locator('.reply-card').first()
  await replyCard.evaluate(async (el) => {
    const image = new Image()
    image.id = 'discussion-image'
    image.src =
      'data:image/svg+xml,' +
      encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="680"/>')
    el.append(image)
    await image.decode()
  })
  const below = page.locator('[data-discussion-side="works-left"] > .works-panel')
  await below.waitFor()
  const briefBox = await thread.locator('.brief').boundingBox()
  const workBox = await below.boundingBox()
  const repliesBox = await panel.boundingBox()
  assert.equal(workBox.x, briefBox.x)
  assert.ok(workBox.y > briefBox.y + briefBox.height)
  assert.ok(repliesBox.x > workBox.x + workBox.width)
  assert.equal(repliesBox.y, briefBox.y)
  await below.locator('.response-empty').waitFor()
  await page.locator('#discussion-image').evaluate((el) => el.remove())
  await tabs.last().waitFor()
  assert.equal(await tabs.last().getAttribute('aria-pressed'), 'true')
  await open('replies')
  await below.waitFor()
  const height = (await below.boundingBox()).height
  assert.ok(height >= desktop.height - 41, 'short works panel should fill viewport: ' + height)
  await panel.locator('.forum-toggle').click()
  const search = panel.locator('input[type=search]')
  await search.fill('no-matching-comment')
  assert.ok(await search.evaluate((el) => el === document.activeElement))
  await search.blur()
  await page.locator('[data-discussion-side="right"]').waitFor()
  await page.goto(url + '?discussion')
  await below.waitFor()
  await page.evaluate(() => scrollTo(0, 1400))
  await page.waitForFunction(
    () => Math.abs(document.querySelector('#thread-tabs').getBoundingClientRect().top) < 1,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await tabs.last().waitFor()
  assert.equal(await tabs.last().getAttribute('aria-pressed'), 'true')
  await tabs.first().click()
  await thread.locator('.works-panel').waitFor()
  await page.setViewportSize(desktop)
  await open('wide')
  for (const width of [1440, 1000, 999, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    if (width < 1000) await tabs.first().waitFor()
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'overflow at ' + width,
    )
  }
  assert.deepEqual(errors, [])
  console.log('Thread layout checks passed')
} finally {
  await browser?.close()
  await app.stop()
}
