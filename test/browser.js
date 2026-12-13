import { chromium } from 'playwright'
import sharp from 'sharp'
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
  const a = await browser.newPage({ viewport: { width: 1440, height: 960 } }),
    b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  function watch(p) {
    p.setDefaultTimeout(12000)
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text() + ' ' + m.location().url)
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('dialog', (d) => {
      errors.push(d.message())
      d.dismiss()
    })
  }
  for (const p of [a, b]) {
    watch(p)
    await p.goto(app.url)
    await p.locator('.landing-feed article').first().waitFor()
  }
  const click = (p, s) => p.getByRole('button', { name: s, exact: true }).click()
  const fill = (p, name, v) => p.locator('dialog [name="' + name + '"]').fill(v)
  const draft = a.locator('.composer textarea')
  await a.evaluate(async () => {
    const fonts = await document.fonts.load('500 36px "OwQ Sans"', '今天想一起做什么？')
    if (!fonts.length) throw new Error('Missing heading font')
    const logo = new Image()
    logo.src = '/mark.svg'
    await logo.decode()
  })
  assert.equal(await a.locator('.landing img:not(.avatar), .intro svg:not(.hero-face)').count(), 0)
  assert.equal(await a.locator('.hero-face use').first().getAttribute('href'), '/mark.svg#frame')
  assert.equal(await a.locator('.intro h1').innerText(), '今天想一起做什么？')
  const face = a.locator('.hero-face')
  await a.waitForFunction(() => document.querySelector('.hero-face use')?.getBBox().width > 145)
  assert.equal(await face.getAttribute('data-expression'), 'idle')
  const mark = await a.request.get(app.url + '/mark.svg')
  assert.deepEqual(
    await a.evaluate(
      (svg) => {
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        return ['frame', 'curious', 'smile', 'wink'].map((id) =>
          [...doc.getElementById(id).querySelectorAll('circle,ellipse')].map((el) => [
            el.getAttribute('r'),
            el.closest('[fill]')?.getAttribute('fill'),
          ]),
        )
      },
      await mark.text(),
    ),
    [
      [
        ['22.5', 'white'],
        ['22.5', 'white'],
      ],
      [
        ['16', 'white'],
        ['24', 'white'],
      ],
      [],
      [['22.5', 'white']],
    ],
  )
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
  const changeFace = a.getByRole('button', { name: /切换表情/ })
  const animations = (page) =>
    page
      .locator('.hero-face')
      .evaluate((el) => el.getAnimations({ subtree: true }).map((a) => a.animationName))
  // Changing the face must never re-theme the surrounding page.
  const pageStyles = () =>
    a.evaluate(() =>
      ['html', '.composer', '.landing-feed', '.actions .add', '.actions .send'].map((selector) => {
        const { backgroundColor, backgroundImage, boxShadow } = getComputedStyle(
          document.querySelector(selector),
        )
        return [backgroundColor, backgroundImage, boxShadow]
      }),
    )
  const initialStyles = await pageStyles()
  assert.ok(initialStyles.every(([, image, shadow]) => image === 'none' && !shadow.includes('inset')))
  assert.notEqual(await face.locator('.features').evaluate((el) => getComputedStyle(el).filter), 'none')
  assert.ok((await animations(a)).includes('owq-blink'))
  for (const [look, key] of [
    ['curious', 'Enter'],
    ['smile', 'Space'],
    ['wink', null],
  ]) {
    if (key) await changeFace.press(key)
    else await changeFace.click()
    await a.locator('.hero-face[data-look="' + look + '"]').waitFor()
    assert.deepEqual(await pageStyles(), initialStyles)
    assert.equal(await face.locator('.rings').getAttribute('href'), '/mark.svg#' + look)
    assert.ok(await face.locator('.rings').evaluate((el) => el.getBBox().width > 120))
  }
  await a.reload()
  await a.locator('.hero-face[data-look="wink"]').waitFor()
  await changeFace.click()
  await a.locator('.hero-face[data-look="frame"]').waitFor()
  await a.emulateMedia({ forcedColors: 'active' })
  assert.equal(await a.locator('.composer').evaluate((el) => getComputedStyle(el).outlineStyle), 'solid')
  assert.equal(await face.locator('.features').evaluate((el) => getComputedStyle(el).filter), 'none')
  await a.emulateMedia({ forcedColors: 'none' })

  const fits = async (p) =>
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, p.url())
  const state = async (p, s) => p.locator('.hero-face[data-expression="' + s + '"]').waitFor()
  const paste = async (locator, text) =>
    locator.evaluate((el, text) => {
      const d = new DataTransfer()
      d.setData('text/plain', text)
      el.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: d }),
      )
    }, text)
  for (const p of [a, b]) {
    await fits(p)
    await p.keyboard.press('/')
    await state(p, 'listening')
    assert.equal(await p.locator('.landing-feed').evaluate((e) => e.inert), true)
    await p.keyboard.press('Escape')
    await state(p, 'idle')
    await p.locator('.composer textarea').click()
    await state(p, 'listening')
    await p.locator('.send').click()
    await state(p, 'shake')
    await state(p, 'listening')
    await p.waitForFunction(
      () => getComputedStyle(document.querySelector('.shelf')).filter === 'blur(5px)',
    )
    assert.equal(await p.getByText('文字草稿自动保存在此浏览器').count(), 0)
    await click(p, '给我灵感')
    assert.ok(await p.locator('.composer textarea').inputValue())
    await p.locator('.face-switch').click()
    await click(p, '切换表情')
    await p.keyboard.press('Escape')
    await p.locator('.landing[data-mode=compose]').waitFor()
    await p.locator('.back-community').click()
    await p.locator('.resume').click()
    await p.locator('.composer textarea').fill('')
    await p.keyboard.press('Escape')
    await state(p, 'idle')
  }
  await a.keyboard.press('/')
  assert.ok(await draft.evaluate((el) => el === document.activeElement))

  const transfer = await a.evaluateHandle(() => {
    const items = new DataTransfer()
    items.items.add(new File(['example'], 'example.txt', { type: 'text/plain' }))
    return items
  })
  await draft.dispatchEvent('dragover', { dataTransfer: transfer })
  await a.locator('.drop-target').waitFor()
  assert.equal(await face.getAttribute('data-expression'), 'attentive')
  await draft.dispatchEvent('drop', { dataTransfer: transfer })
  await a.locator('.attachments button').filter({ hasText: 'example.txt' }).click()
  await draft.evaluate(
    (el, data) =>
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      ),
    transfer,
  )
  await a.locator('.attachments button').filter({ hasText: 'example.txt' }).click()
  await transfer.dispose()

  await draft.fill('校对 OCR 的标注规范')
  await draft.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await a.locator('.back-community').click()
  await a.locator('article .tag').first().click()
  await a.waitForURL(/explore\?tag=/)
  await a.locator('.search input').fill('zero_match_case_owq_88762')
  await a.locator('.empty .owq-face').waitFor()
  await click(a, '清除筛选')
  await a.locator('article').first().waitFor()
  await click(a, '发布需求')
  await a.locator('.resume').click()
  assert.equal(await draft.inputValue(), '校对 OCR 的标注规范')
  await draft.press('Control+Enter')
  await a.waitForURL(/\/post\/\d+$/)
  await a.getByText('校对 OCR 的标注规范', { exact: true }).first().waitFor()
  assert.equal(await a.locator('.steps,dialog').count(), 0)
  await a.goto(app.url)
  await draft.fill('协作测试项目\nTest description')
  await click(a, '添加悬赏')
  await state(a, 'budget')
  await a.locator('select[name=mode]').selectOption('escrow')
  await a.locator('[name=price]').fill('45')
  await a.locator('[name=terms]').fill('报告通过测试')
  await click(a, '发布需求')
  await click(a, '创建测试订单')
  await click(a, '模拟入金')
  await a.getByText(/模拟担保.*已托管/).waitFor()
  assert.equal(await a.locator('.steps li').count(), 3)
  await b.goto(a.url())
  await click(b, '参与协作')
  await b.getByText('已参与', { exact: true }).waitFor()
  await click(b, '提交成果')
  const delivery = b.locator('.delivery.submit textarea')
  await paste(
    delivery,
    '```markdown\ntools：Codex\nprompt: 复核输出\nlink: https://example.org/report\n验证成功，附上报告\n```',
  )
  assert.equal(await delivery.inputValue(), '验证成功，附上报告')
  assert.equal(await b.locator('.delivery.submit .attachments button').count(), 3)
  await b
    .locator('.delivery.submit input[type=file]')
    .setInputFiles({ name: 'report.txt', mimeType: 'text/plain', buffer: Buffer.from('ok') })
  await click(b, '确认提交')
  await a.getByText('report.txt', { exact: true }).waitFor()
  await a.locator('.entry').getByRole('button', { name: '回复', exact: true }).click()
  await a.locator('.delivery.comment textarea').fill('请补充 `pytest` 的版本')
  await a.reload()
  const restored = a.locator('.delivery.comment textarea')
  assert.equal(await restored.inputValue(), '请补充 `pytest` 的版本')
  await a.locator('.delivery.comment .reference').waitFor()
  await restored.press('Control+Enter')
  await b.locator('.message code').getByText('pytest').waitFor()
  await b.locator('.message .reference').click()
  assert.ok(await b.locator('.entry').evaluate((el) => el === document.activeElement))
  await fits(b)
  await click(a, '采纳成果')
  await a.locator('.entry.accepted').waitFor()
  await click(a, '指定悬赏 $45')
  await click(a, '确认')
  await a.getByText(/模拟担保.*已支付/).waitFor()
  await b.locator('.entry.accepted').waitFor()
  await click(b, '接着完善')
  await delivery.fill('新增可复用的测试用例')
  await click(b, '确认提交')
  await a.getByText('新增可复用的测试用例', { exact: true }).first().waitFor()
  await click(a, '采纳成果')
  await a.waitForFunction(() => document.querySelectorAll('.entry.accepted').length === 2)
  assert.equal(await a.getByText(/指定悬赏/).count(), 0)
  await b.locator('.entry.accepted .person').first().click()
  await b.getByText('次采纳').waitFor()
  await click(b, '我的协作')
  await b.getByText('协作测试项目', { exact: true }).first().waitFor()
  await click(a, '探索')
  await a.locator('.search input').fill('协作测试项目')
  await a.waitForFunction(() => document.querySelectorAll('article').length === 1)
  await a.locator('article .save').click()
  await a.locator('.save.active').waitFor()
  await click(a, '我的收藏')
  await a.getByRole('article').getByText('协作测试项目', { exact: true }).waitFor()
  for (const width of [320, 360, 390, 600, 768, 980, 1024, 1366]) {
    await b.setViewportSize({ width, height: 850 })
    for (let i = 0; i < 2; i++) {
      await fits(b)
      await b.locator('.foot button').first().click()
    }
  }
  await b.setViewportSize({ width: 390, height: 480 })
  await b.emulateMedia({ reducedMotion: 'reduce' })
  await b.goto(app.url)
  await b.locator('.composer textarea').fill('私有附件测试')
  await click(b, '公开')
  await state(b, 'private')
  await b.locator('.back-community').click()
  assert.equal(await b.locator('.composer textarea').inputValue(), '')
  await b.locator('.resume').click()
  assert.equal(await b.locator('.composer textarea').inputValue(), '私有附件测试')
  await fits(b)
  assert.ok(await b.locator('.send').evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight))
  assert.deepEqual(await animations(b), [])
  assert.equal(await b.locator('.hero-face .rings').evaluate((e) => getComputedStyle(e).opacity), '0')
  assert.equal(await b.locator('.hero-face .lids').evaluate((e) => getComputedStyle(e).opacity), '1')
  const image = await sharp({ create: { width: 80, height: 40, channels: 3, background: '#442288' } })
    .png()
    .toBuffer()
  await b.locator('.composer input[type=file]').setInputFiles([
    { name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('ok') },
    { name: 'sample.png', mimeType: 'image/png', buffer: image },
  ])
  await click(b, '发布需求')
  await b.getByText('sample.txt', { exact: true }).waitFor()
  await b.locator('.picture').click()
  await click(b, '关闭大图')
  await b
    .locator('.delivery.comment textarea')
    .fill('```js\nconst n = 2\n```\n[unsafe](javascript:alert) <img src=x> [safe](https://example.org)')
  await click(b, '发送')
  await b.locator('.message .keyword').first().waitFor()
  assert.equal(
    await b.locator('.message .markdown img,.message .markdown a:not([href^="https:"])').count(),
    0,
  )
  assert.equal(await b.locator('.message .markdown a').count(), 1)
  await b.setViewportSize({ width: 390, height: 844 })
  for (const p of [a, b]) {
    await p.goto(app.url + '/#post/1')
    await p.locator('.pull').first().waitFor()
    await fits(p)
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await p.bringToFront()
    await p.locator('.entry').first().getByRole('button', { name: '复制给我的 AI' }).click()
    assert.match(
      await p.evaluate(() => navigator.clipboard.readText()),
      /owq-labs\/search-kit\/pull\/42/,
    )
    await p.goto(app.url + '/gallery')
    await p.locator('.piece').first().click()
    await p.waitForURL(/\/work\/\d+$/)
    await p.reload()
    await p.locator('.entry').first().waitFor()
    await fits(p)
    await p.locator('footer a[href="/transparency"]').click()
    await p.getByText('社区如何运作').waitFor()
    await fits(p)
    await p.goto(app.url + '/account')
    await p.locator('main').waitFor()
    await fits(p)
  }

  // Exercise the hosted preview in a cross-site frame without contacting an external site.
  const embedded = await start(4100, { DEMO: '1', CLOUD_PREVIEW: '1' })
  try {
    const page = await browser.newPage()
    watch(page)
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
      // Playwright route.fulfill accepts only a finite response. Forward the initial
      // handshake and cancel this test proxy's reader instead of draining an endless stream.
      if (res.headers.get('content-type')?.startsWith('text/event-stream')) {
        const reader = res.body.getReader()
        const first = await reader.read()
        await reader.cancel()
        assert.match(Buffer.from(first.value).toString(), /event: ready/)
        return r.fulfill({ contentType: 'text/event-stream', body: Buffer.from(first.value) })
      }
      await r.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      })
    })
    await page.goto('https://chatgpt.com/test')
    const frame = page.frameLocator('iframe')
    await frame.locator('.composer textarea').waitFor({ timeout: 6000 })
    assert.equal(await frame.locator('.avatarButton').count(), 1)
    await frame.locator('.hero-face use').first().waitFor({ state: 'visible', timeout: 6000 })
    await page.unrouteAll({ behavior: 'wait' })
    await page.close()
  } finally {
    await embedded.stop()
  }

  const fresh = await start(4110, {
    GH_CLIENT: 'fake',
    GH_SECRET: 'test',
    GH_TOKEN_KEY: 'ab'.repeat(32),
    ORIGIN: 'http://127.0.0.1:4110',
    AI_KEY: 'fake',
    AI_BASE: 'https://ai.test/v1',
  })
  try {
    const loginPage = async (width) => {
      const p = await browser.newPage({
        viewport: { width, height: 844 },
        isMobile: width === 390,
        hasTouch: width === 390,
      })
      watch(p)
      await p.context().route('https://github.com/login/oauth/authorize**', (r) => {
        const u = new URL(r.request().url()),
          cb = new URL(u.searchParams.get('redirect_uri'))
        cb.searchParams.set('state', u.searchParams.get('state'))
        cb.searchParams.set('code', 'ok')
        return r.fulfill({ status: 302, headers: { Location: cb.href } })
      })
      await p.goto(fresh.url)
      await p.locator('.composer textarea').waitFor()
      return p
    }
    const guest = await loginPage(1440)
    const text = guest.locator('.composer textarea')
    await guest.locator('footer .motion').click()
    assert.deepEqual(await animations(guest), [])
    await text.fill('登录前的草稿')
    const picker = guest.locator('.composer input[type=file]')
    const mockFile = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('Example ' + name) })
    for (const name of ['first.txt', 'second.txt']) await picker.setInputFiles(mockFile(name))
    assert.equal(await guest.locator('.attachments button').count(), 2)
    await click(guest, '发布需求')
    const key = () => guest.evaluate(() => JSON.parse(localStorage.getItem('owq:post:guest'))?.key)
    assert.ok(await key())
    await guest.keyboard.press('Escape')
    await text.fill('保留输入内容')
    assert.equal(await key(), undefined)
    await click(guest, '发布需求')
    await click(guest, '没有账户？注册')
    await fill(guest, 'name', 'new_user')
    await fill(guest, 'password', 'fresh-test-password')
    await click(guest, '注册')
    await guest.waitForURL(/\/post\/\d+$/)
    for (const name of ['first.txt', 'second.txt'])
      await guest.getByText(name, { exact: true }).waitFor()
    await guest.goto(fresh.url + '/account')
    await click(guest, '关联 GitHub')
    await guest.getByText(/@hubtest/).waitFor()
    await guest.goto(fresh.url)
    await text.click()
    await guest.locator('[title="仓库与链接"]').click()
    await guest.locator('.repos button').first().click()
    await paste(text, 'https://github.com/test/project/issues/8')
    await guest.getByText('Improve first paint', { exact: true }).waitFor()
    assert.equal(await text.inputValue(), 'Defer non-critical styles.')
    await click(guest, '发布需求')
    await guest.waitForURL(/\/post\/\d+$/)
    const repoPost = guest.url()
    assert.ok(
      (
        await guest.request.post(fresh.url + '/api/unlink', { headers: { 'X-OWQ': '1' }, data: {} })
      ).ok(),
    )
    const visitor = await loginPage(390)
    await visitor.locator('.composer textarea').fill('移动端跨页面续发')
    await visitor.locator('.composer input[type=file]').setInputFiles(mockFile('resume.txt'))
    await click(visitor, '发布需求')
    await click(visitor, '使用 GitHub 登录')
    await visitor.waitForURL(/\/post\/\d+$/)
    await visitor.getByText('resume.txt', { exact: true }).waitFor()
    assert.equal(await visitor.evaluate(() => localStorage.getItem('owq:post:guest')), null)
    await visitor.goto(repoPost)
    await click(visitor, '提交成果')
    const work = visitor.locator('.delivery.submit')
    assert.equal(await work.locator('textarea').count(), 1)
    await click(visitor, '#42 Performance fix')
    const chip = work.locator('button[title="42"]')
    await chip.click()
    for (const ref of ['#42', 'https://github.com/test/project/pull/42']) {
      await paste(work.locator('textarea'), ref)
      await chip.click()
    }
    await paste(work.locator('textarea'), 'pr: #42\ntools：Cursor\n测试通过')
    await chip.waitFor()
    await work
      .locator('input[type=file]')
      .setInputFiles([mockFile('draft.txt'), mockFile('second-draft.txt')])
    await visitor.locator('.delivery.comment textarea').fill('先问一下交稿格式')
    await click(visitor, '发送')
    await visitor.locator('.message').getByText('先问一下交稿格式').waitFor()
    assert.equal(await work.locator('textarea').inputValue(), '测试通过')
    assert.equal(await work.locator('.attachments button').count(), 4)
    await click(visitor, '确认提交')
    await guest
      .locator('.pull')
      .getByText(/Performance fix/)
      .waitFor()
    await visitor.locator('.entry').getByText('draft.txt', { exact: true }).waitFor()
    await fits(visitor)
    await fits(guest)
    await visitor.close()
    await guest.close()
  } finally {
    await fresh.stop()
  }

  // Two contributors, one final decision, an exact partial refund in the sandbox.
  const buyer = await browser.newPage()
  watch(buyer)
  await buyer.goto(app.url)
  await buyer.locator('.avatarButton').waitFor()
  const post = async (page, path, data = {}) => {
    const response = await page.request.post(app.url + '/api/' + path, {
      headers: { 'X-OWQ': '1' },
      data,
    })
    assert.ok(response.ok(), await response.text())
    return response.json()
  }
  const { id: project } = await post(buyer, 'posts', {
    title: '多人分配测试',
    body: '一起校对',
    terms: '校对完成',
    mode: 'escrow',
    price: 12,
  })
  const thread = 'posts/' + project
  await post(buyer, thread + '/invoice')
  await post(buyer, thread + '/simulate')
  await post(a, thread + '/submit', { body: '完成第一段校对' })
  await post(b, thread + '/submit', { body: '完成第二段校对' })
  await buyer.goto(app.url + '/zh/post/' + project)
  for (const n of [1, 2]) {
    await buyer.getByRole('button', { name: '采纳成果' }).first().click()
    await buyer
      .locator('.entry.accepted')
      .nth(n - 1)
      .waitFor()
  }
  await buyer.getByText('分配给多人或部分奖励').click()
  await click(buyer, '按成果均分')
  const amounts = buyer.locator('main input[type=number]')
  assert.equal(await amounts.first().inputValue(), '6')
  await amounts.first().fill('9')
  assert.ok(await buyer.getByRole('button', { name: '核对分配' }).isDisabled())
  await amounts.first().fill('3.05')
  await amounts.last().fill('6.12')
  await buyer.getByText('退回发布者 · $2.83').waitFor()
  await click(buyer, '核对分配')
  await click(buyer, '确认分配')
  await buyer.getByText('获奖 $3.05').waitFor()
  await buyer.getByText('获奖 $6.12').waitFor()
  await buyer.getByText('订单账本').click()
  await buyer.getByText('退款 · $2.83 · 已确认', { exact: false }).waitFor()
  const portfolio = await (
    await buyer.request.get(app.url + '/api/posts?tag=' + encodeURIComponent('旅行'))
  ).json()
  await buyer.goto(app.url + '/post/' + portfolio.items[0].id)
  await buyer.locator('.compare').click()
  assert.equal(await buyer.locator('.compare').getAttribute('aria-pressed'), 'true')
  assert.equal(
    await buyer.locator('.entry .picture img').first().getAttribute('src'),
    await buyer.locator('.picture img').first().getAttribute('src'),
  )
  await buyer.locator('.compare').click()
  await buyer.close()
  // Existing signed-in sessions at desktop and phone sizes, with no reload on receipt.
  const who = async (page) => (await (await page.request.get(app.url + '/api/home')).json()).me
  const alice = await who(a),
    bob = await who(b)
  await b.goto(app.url + '/user/' + alice.id)
  await b.locator('.chat-link').first().waitFor()
  await b.getByText(/信用分明细|Credit breakdown/).click()
  await b
    .getByText(/基础分|Base/)
    .first()
    .waitFor()
  await a.goto(app.url + '/messages/' + bob.id + '?post=1')
  const sendMessage = async (page, body) => {
    await page.locator('.dm-compose textarea').fill(body)
    await page.locator('.dm-compose textarea').press('Control+Enter')
  }
  await sendMessage(a, '能发一下 **检索基准** 的运行参数吗？')
  await b.locator('.messages-link i').waitFor()
  await b.locator('.chat-link').first().click()
  await b.locator('.bubble').getByText('检索基准', { exact: true }).waitFor()
  await b.locator('.messages-link i').waitFor({ state: 'detached' })
  await sendMessage(b, '用相同的 500 条查询，预热 3 轮。')
  await a
    .locator('.bubble')
    .getByText(/预热 3 轮/)
    .waitFor()
  await sendMessage(a, '收到，我把冷启动的数据也单独列出来。')
  await b
    .locator('.bubble')
    .getByText(/冷启动/)
    .waitFor()
  for (const page of [a, b]) {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('.dm-compose button.primary').getBoundingClientRect().right <=
            innerWidth,
      ),
    )
    if (process.env.UPDATE_SCREENSHOTS)
      await page.screenshot({ path: page === a ? 'docs/messages.png' : 'docs/messages-mobile.png' })
  }
  await b.locator('.chat-head button').last().click()
  await b.locator('.chat-head .review button').first().click()
  await a.locator('.dm-compose').waitFor({ state: 'detached' })
  await b.locator('.chat-head button').last().click()
  await b.locator('.chat-head .review button').first().click()
  await a.locator('.dm-compose').waitFor()
  await b.goto(app.url + '/settings')
  await b.locator('textarea[maxlength="400"]').first().fill('检索与测试')
  await b.getByRole('button', { name: /保存设置|Save settings/ }).click()
  await b
    .getByText(/设置已保存|Saved/)
    .first()
    .waitFor()
  await b.goto(app.url + '/user/' + bob.id)
  await b.getByText('检索与测试', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · desktop + mobile, two sessions, posting → funding → collaboration → attachment → acceptance → receipt → search and saved, viewport sweep',
  )
} finally {
  await browser?.close()
  await app.stop()
}
