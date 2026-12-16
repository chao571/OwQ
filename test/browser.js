import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { start } from './helpers.js'
const app = await start(4090, { PUBLIC_URL: 'http://127.0.0.1:4090', DEMO: '1', NOTICE_MS: 500 })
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
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.goto(app.url)
    await p.locator('.landing-feed article').first().waitFor()
    await p.locator('.work-card').first().waitFor()
    await p.evaluate(() => document.fonts.ready)
    if (process.argv.includes('--evidence'))
      await p.screenshot({ path: p === a ? 'UDF/home.png' : 'UDF/mobile.png', animations: 'disabled' })
    assert.ok((await p.locator('.landing-feed').innerText()).includes('信用分'))
    assert.match(await p.locator('.request-card .reward b').first().innerText(), /^\d+$/)
    const inputBox = await p.locator('.composer textarea').boundingBox()
    const writeButton = await p.locator('.pencil').boundingBox()
    assert.ok(inputBox.x + inputBox.width <= writeButton.x)
    assert.equal(await p.locator('.sweet-edge[aria-hidden="true"]').count(), 2)
    await p.locator('.request-meta .person').first().waitFor()
    await p.locator('.request-facts a[href^="/explore?tag="]').first().waitFor()
    const labels = p.locator('.recent-track').first().locator('.flavour')
    const patterns = await labels.evaluateAll((all) =>
      all.map((el) => {
        const row = el.closest('.frame-top').getBoundingClientRect()
        const text = el.previousElementSibling.getBoundingClientRect()
        const sugar = el.getBoundingClientRect()
        if (
          el.getAttribute('aria-hidden') !== 'true' ||
          sugar.width <= 0 ||
          sugar.top < row.top ||
          sugar.bottom > row.bottom ||
          sugar.right > row.right ||
          (sugar.left < text.right && sugar.right > text.left) ||
          sugar.width > row.width / 3
        )
          return null
        return el.querySelector('.cut > g')?.innerHTML
      }),
    )
    assert.ok(patterns.every(Boolean))
    assert.equal(new Set(patterns).size, 4)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }

  const appearance = a.getByRole('combobox', { name: '外观' })
  const theme = (value) => a.locator('html[data-theme="' + value + '"]').waitFor()
  assert.equal(await appearance.inputValue(), 'system')
  await a.emulateMedia({ colorScheme: 'dark' })
  await theme('dark')
  await appearance.selectOption('light')
  await theme('light')
  await appearance.selectOption('dark')
  await a.emulateMedia({ colorScheme: 'light' })
  await a.reload()
  await theme('dark')
  assert.equal(await appearance.inputValue(), 'dark')
  await a.locator('.request-card').first().waitFor()
  assert.ok(
    await a.evaluate(() =>
      [...document.querySelectorAll('.sweet-edge .cut,.flavour .cut')].every((part) => {
        const art = part.getBoundingClientRect(),
          box = part.closest('svg').getBoundingClientRect()
        return (
          art.width > 0 &&
          art.left >= box.left &&
          art.top >= box.top &&
          art.right <= box.right &&
          art.bottom <= box.bottom
        )
      }),
    ),
  )
  assert.equal(
    await a
      .locator('.reward b')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundImage),
    'none',
  )
  if (process.argv.includes('--evidence'))
    await a.screenshot({ path: 'UDF/home-dark.png', animations: 'disabled' })
  assert.ok(
    await a
      .locator('.flavour')
      .evaluateAll((items) =>
        items.every(
          (el) =>
            el.getBoundingClientRect().right <= el.previousElementSibling.getBoundingClientRect().left,
        ),
      ),
  )
  await appearance.selectOption('system')
  await theme('light')
  await a.evaluate(() => scrollTo(0, 0))
  const face = a.locator('.face-switch')
  const look = () => face.locator('svg').getAttribute('data-look')
  assert.equal(await face.locator(':scope > svg').count(), 1)
  assert.equal(await face.locator(':scope > span').count(), 0)
  // Only the icon and the button shadow respond. Neither the card nor the hit box moves.
  const firstCard = a.locator('.request-card').first()
  const react = firstCard.locator('.react-add')
  await firstCard.scrollIntoViewIfNeeded()
  const steady = () =>
    firstCard.evaluate((card) =>
      [
        card,
        card.querySelector('h3'),
        card.querySelector('.react-add'),
        document.querySelector('.composer'),
      ].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x + scrollX, y + scrollY, width, height]
      }),
    )
  const start = await steady()
  await react.hover()
  await a.mouse.down()
  await a.waitForFunction(() => {
    const icon = document.querySelector('.request-card .react-add svg')
    return new DOMMatrixReadOnly(getComputedStyle(icon).transform).d < 0.9
  })
  assert.deepEqual(await steady(), start)
  await a.mouse.up()
  await firstCard.locator('.reaction-picker:popover-open').waitFor()
  assert.deepEqual(await steady(), start)
  await a.keyboard.press('Escape')
  await a.evaluate(() => scrollTo(0, 0))
  await face.hover()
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
  await face.click()
  assert.notEqual(await look(), initialLook)
  await a.locator('.foot .motion').click()
  assert.equal(await face.evaluate((el) => getComputedStyle(el).animationName), 'none')
  assert.equal(
    await react.locator('svg').evaluate((el) => getComputedStyle(el).transitionDuration),
    '0s',
  )
  await a.locator('.foot .motion').click()
  assert.notEqual(
    await react.locator('svg').evaluate((el) => getComputedStyle(el).transitionDuration),
    '0s',
  )
  await a.evaluate(() => scrollTo(0, 0))
  const strip = a.locator('.recent-viewport')
  const position = () => strip.evaluate((el) => el.scrollLeft)
  await a.waitForFunction(() => document.querySelector('.recent-viewport')?.scrollLeft > 4)
  assert.equal(await strip.locator('.recent-track').count(), 2)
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
  const search = b.locator('.search')
  const initialSearch = await search.boundingBox()
  await search.locator('input').focus()
  assert.deepEqual(await search.boundingBox(), initialSearch)
  assert.notEqual(await search.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  await b.locator('.avatarButton').click()
  await b.locator('.menu.account a').first().hover()
  assert.ok(
    await b
      .locator('.menu.account a')
      .first()
      .evaluate((el) => el.matches(':hover')),
  )
  await b.locator('.avatarButton').click()
  const choices = b.locator('.tabs button')
  const thumb = () =>
    b
      .locator('.tabs')
      .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el, '::before').transform).e)
  assert.equal(await thumb(), 0)
  const first = await choices.first().boundingBox(),
    last = await choices.last().boundingBox()
  await b.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
  await b.mouse.down()
  await b.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 8 })
  await b.locator('.tabs button[data-highlighted]').waitFor()
  assert.ok(Math.abs((await thumb()) - (last.x - first.x)) < 1)
  assert.deepEqual(await choices.last().boundingBox(), last)
  assert.equal(await choices.first().getAttribute('aria-pressed'), 'true')
  await b.mouse.up()
  assert.equal(await choices.last().getAttribute('aria-pressed'), 'true')
  await choices.last().press('Home')
  assert.equal(await choices.first().getAttribute('aria-pressed'), 'true')
  // Exercise implicit touch capture on a child button, then transfer it to the tray.
  const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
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
  await touch.close()
  await b.goto(app.url)
  // Change the system setting during an active scroll, after Chrome has painted the rail.
  await b.mouse.move(2, 2)
  await b.waitForFunction(() => document.querySelector('.recent-viewport')?.scrollLeft > 4)
  await b.emulateMedia({ reducedMotion: 'reduce' })
  await b.waitForFunction(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  await b.locator('.recent-controls button').waitFor({ state: 'hidden' })
  assert.equal(await b.locator('.recent-track').count(), 1)
  assert.equal(
    await b.locator('.pencil svg').evaluate((el) => getComputedStyle(el).transitionDuration),
    '0s',
  )
  await b.locator('.recent-controls a').click()
  await b.locator('.work-grid .update-card').first().waitFor()
  await a.locator('.recent-track a[href^="/work/"]').first().click()
  await a.locator('.solution-card').waitFor()
  assert.equal(await a.locator('.solution-card').count(), 1)
  await a.locator('.gallery-link').click()
  await a.waitForURL(app.url + '/gallery')
  await a.locator('.work-card').first().waitFor()
  await a.locator('.nav-balance').click()
  await a.locator('.ledger .balances').waitFor()
  await a.locator('.home-link').click()
  const topic = a.locator('.request-facts a').first()
  const targetTag = await topic.getAttribute('href')
  await topic.click()
  await a.waitForURL(app.url + targetTag)
  await a.locator('main.directory > button.tag').waitFor()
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
  await b.locator('.landing-feed article a[href*="?ai=1"]').first().click()
  await b.getByText('复制通用接入指令').waitFor()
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
  const brief = await a.locator('.credit-thread .brief').boundingBox()
  const activity = await a.locator('.thread-activity').boundingBox()
  assert.ok(brief.x + brief.width <= activity.x)
  const url = a.url()
  assert.ok((await a.locator('.credit-thread').innerText()).includes('仓库示例'))
  await b.goto(url + '?ai=1')
  await b.getByText('复制通用接入指令').waitFor()
  const briefMobile = await b.locator('.credit-thread .brief').boundingBox()
  const activityMobile = await b.locator('.thread-activity').boundingBox()
  assert.ok(briefMobile.y + briefMobile.height <= activityMobile.y)
  const launch = new URL(await b.locator('#connect-ai a').getAttribute('href'))
  assert.equal(launch.protocol, 'codex:')
  assert.equal(launch.host, 'new')
  assert.ok(launch.searchParams.get('prompt').includes(app.url + '/agent.md'))
  assert.ok(launch.searchParams.get('prompt').includes('#' + url.split('/').pop()))
  assert.equal(await b.locator('#connect-ai a, #connect-ai button').count(), 2)
  assert.equal(
    await b
      .locator('#connect-ai')
      .getByText(/Token|HTTP/)
      .count(),
    0,
  )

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
  assert.doesNotMatch(await b.locator('main').innerText(), /认领|需求详情|0 人在帮忙/)
  assert.equal(await b.locator('.brief h1').count(), 1)
  assert.equal(await b.locator('.brief h1').innerText(), '验证信用分发布流程')
  const data = {
    body: '接入验证',
    method: '对照实验',
    links: [{ url: 'https://pan.baidu.com/s/a', note: '测试文件', access_code: 'abc' }],
  }
  await b.goto(url + '?submit=1#draft=' + encodeURIComponent(JSON.stringify(data)))
  await b.locator('#submit').waitFor()
  const combined = data.body + '\n\n## 做法与思路\n' + data.method
  const note = b.locator('#submit textarea')
  assert.equal(await note.inputValue(), combined)
  assert.equal(await b.locator('.note-card textarea:visible').count(), 1)
  await b.locator('.switcher button').first().press('ArrowRight')
  assert.equal(await b.locator('.switcher button').last().getAttribute('aria-pressed'), 'true')
  await b.locator('#comment textarea').fill('请核对结果')
  await b.locator('.switcher button').first().click()
  assert.equal(await note.inputValue(), combined)
  assert.equal(await b.locator('.credit-thread article').count(), 0)
  await b.getByText('确认提交', { exact: true }).click()
  await b.getByText('测试文件', { exact: false }).waitFor()
  await b.getByText(/做法与思路 · 对照实验/).waitFor()

  await note.evaluate((el) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData(
      'text/plain',
      JSON.stringify({ body: '粘贴成果', method: '方法', links: [{ url: 'https://example.org/' }] }),
    )
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  })
  assert.equal(await note.inputValue(), '粘贴成果\n\n## 做法与思路\n方法')
  assert.equal(await b.locator('#submit input[type=url]').inputValue(), 'https://example.org/')
  await b.locator('.switcher button').last().click()
  assert.equal(await b.locator('#comment textarea').inputValue(), '请核对结果')
  await b.locator('#comment .primary').click()
  await a.locator('.switcher button').last().click()
  await a.getByText('请核对结果', { exact: true }).waitFor()
  await a.locator('.switcher button').first().click()

  await a.locator('.solution-card .react-add').click()
  await a.locator('.solution-card .reaction-picker button').first().click()
  await a.locator('.solution-card .react-chip').waitFor()
  await a.locator('article .primary').first().click()
  await a.getByText('已采纳', { exact: true }).waitFor()
  await a.getByText('追加奖励请人完善').click()
  await a.getByText('确认追加', { exact: false }).click()
  await a.getByText(/追加奖励 10 信用分/).waitFor()
  if (process.argv.includes('--evidence')) {
    await a.evaluate(() => window.scrollTo(0, 0))
    await a.screenshot({ path: 'UDF/relay.png', fullPage: true, animations: 'disabled' })
  }
  await b.goto(app.url + '/account')
  await b.getByText('高级选项', { exact: false }).click()
  await b.getByText('生成 Token', { exact: true }).click()
  await b.getByText('复制密钥').waitFor()
  await b.getByText('撤销', { exact: true }).click()
  await b.getByText('复制密钥').waitFor({ state: 'hidden' })
  await b.getByText('高级选项', { exact: false }).click()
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
  await guest.getByRole('button', { name: '接着完善', exact: true }).first().click()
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
  // Only our local HTTP helper and Chromium participate. No external AI client is launched.
  const script = join(app.env.DATA_DIR, 'agent.mjs')
  writeFileSync(script, await (await fetch(app.url + '/agent.mjs')).text())
  const env = {
    ...app.env,
    USERPROFILE: app.env.DATA_DIR,
    HOME: app.env.DATA_DIR,
    SystemRoot: process.env.SystemRoot,
    // Preserve the module search path inherited by real terminal agents.
    PSModulePath: process.env.PSModulePath,
  }
  const helper = (path, arg, input) => {
    const result = execFileSync(process.execPath, [script, path, ...(arg ? [arg] : [])], {
      env,
      cwd: app.env.DATA_DIR,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 25000,
      input: input && JSON.stringify(input),
    })
    assert.ok(!result.includes('owq_'))
    return JSON.parse(result)
  }
  const post = async (title) => {
    const r = await b.request.post(app.url + '/api/posts', {
      headers: { 'X-OWQ': '1', 'Idempotency-Key': randomUUID() },
      data: { title, body: '请补充说明', bounty: 10 },
    })
    assert.equal(r.status(), 200)
    return (await r.json()).id
  }
  const id = await post('浏览器配对与草稿验收')
  const task = app.url + '/post/' + id
  const pair = helper('pair', 'LocalTest')
  const approve = await browser.newPage()
  approve.setDefaultTimeout(10000)
  await approve.addInitScript(() => {
    localStorage.noDemo = '1'
  })
  approve.on('pageerror', (e) => errors.push(e.message))
  await approve.goto(pair.url)
  await approve.locator('dialog input[name=name]').fill('NewHelper')
  await approve.locator('dialog input[name=password]').fill('local-test-pass')
  await approve.locator('dialog .primary').click()
  await approve.getByText(pair.code, { exact: false }).waitFor()
  await approve.getByText('允许配对', { exact: true }).click()
  await approve.getByText('高级选项', { exact: false }).waitFor()
  assert.equal(helper('poll').connected, true)
  assert.equal(helper('pair').connected, true)
  const item = helper('tasks?id=' + id).items[0]
  assert.equal(item.bounty, 10)
  const path = 'posts/' + id
  helper(path + '/claim', randomUUID())
  assert.ok(helper(path).claims.mine)
  await approve.goto(task)
  await approve.getByText('1 人在帮忙').waitFor()
  await approve.getByRole('button', { name: '结束参与' }).click()
  await approve.getByText('1 人在帮忙').waitFor({ state: 'hidden' })
  assert.ok(!helper(path).claims.mine)
  helper(path + '/claim', randomUUID())
  helper(path + '/comment', randomUUID(), { body: '请确认需求' })
  const pending = helper(path + '/draft', randomUUID(), {
    body: '浏览器确认的原始成果',
    method: '核对两端数据',
  })
  await approve.goto(pending.confirm)
  await approve.getByText('浏览器确认的原始成果').waitFor()
  assert.equal(helper(path).works, 0)
  if (process.argv.includes('--evidence'))
    await approve.screenshot({ path: 'UDF/draft.png', animations: 'disabled' })
  await approve.getByText('确认公开提交', { exact: true }).click()
  await approve.waitForURL(task + '?event=*')
  await b.goto(task)
  await b.getByText('浏览器确认的原始成果', { exact: true }).waitFor()
  await b.locator('article .primary').first().click()
  await b.getByText('已采纳', { exact: true }).waitFor()
  assert.equal(helper('me/tasks?id=' + id).items[0].works[0].status, 'settled')
  const refundable = await post('取消未认领任务')
  await b.goto(app.url + '/post/' + refundable)
  await b.getByText('取消并退款', { exact: true }).click()
  await b.getByText('确认', { exact: true }).click()
  await b.getByText('已取消', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('桌面和移动端验证通过')
} finally {
  await browser?.close()
  await app.stop()
}
