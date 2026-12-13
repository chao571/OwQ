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
  const a = await browser.newPage(),
    b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  for (const p of [a, b]) {
    p.setDefaultTimeout(6000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('dialog', (d) => d.accept())
    await p.goto(app.url)
    await p.locator('.composer textarea').waitFor()
    assert.equal(await p.locator('article').count(), 0)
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
  assert.equal(
    await a.locator('.landing img:not(.avatar), .intro svg:not(.hero-face), .float-slot svg').count(),
    0,
  )
  assert.equal(await a.locator('.hero-face use').first().getAttribute('href'), '/mark.svg#frame')
  assert.equal(await a.locator('.audience .avatar').count(), 3)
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
      ['html', '.composer', '.question', '.actions .add', '.actions .send'].map((selector) => {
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
  await a.keyboard.press('/')
  assert.ok(await draft.evaluate((el) => el === document.activeElement))
  assert.equal(await face.getAttribute('data-expression'), 'writing')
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
  await draft.fill('帮我把这张照片变成黑白线稿')
  await a.locator('.keyboard-note').waitFor()
  await draft.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await click(a, '探索')
  await a.locator('article').first().waitFor()
  await a.keyboard.press('/')
  await a.keyboard.insertText('zero_match_case_owq_88762')
  await a.locator('.empty .owq-face').waitFor()
  await click(a, '清除筛选')
  await a.locator('article').first().waitFor()
  assert.equal(await a.locator('.search input').inputValue(), '')
  await click(a, '发布需求')
  assert.equal(await draft.inputValue(), '帮我把这张照片变成黑白线稿')
  await draft.press('Enter')
  assert.equal(await draft.inputValue(), '帮我把这张照片变成黑白线稿\n')
  await draft.press('Control+Enter')
  await a.locator('dialog h2').getByText('帮我把这张照片变成黑白线稿').waitFor()
  assert.equal(
    await a.locator('dialog').getByText('帮我把这张照片变成黑白线稿', { exact: true }).count(),
    1,
  )
  await click(a, '关闭')
  assert.equal(await draft.inputValue(), '')
  await draft.fill('协作测试项目')
  await draft.press('Shift+Enter')
  await draft.pressSequentially('Test description')
  await click(a, '添加悬赏')
  await a.locator('select[name=mode]').selectOption('escrow')
  await fill(a, 'price', '45')
  await fill(a, 'terms', '报告通过测试')
  await click(a, '保存')
  await click(a, '发布需求')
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
    .locator('dialog input[type=file]')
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
      const gap = await b.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.ok(gap <= 1, 'overflow ' + gap + ' at ' + width)
      await b.locator('.foot button').click()
    }
  }
  await click(b, '发布需求')
  for (const width of [320, 360, 390, 768, 1366]) {
    await b.setViewportSize({ width, height: width < 370 ? 640 : 810 })
    for (let i = 0; i < 2; i++) {
      assert.ok(
        await b.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('.send').getBoundingClientRect().bottom <= innerHeight,
        ),
        'home size ' + width,
      )
      assert.ok(
        await b.locator('.float-slot:visible').evaluateAll(
          (elements) =>
            elements.length > 0 &&
            elements.every((el) => {
              const rect = el.getBoundingClientRect()
              return (
                document
                  .elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
                  ?.closest('button') === el
              )
            }),
        ),
        'blocked bubble ' + width,
      )
      await b.locator('.foot button').click()
    }
  }
  await b.emulateMedia({ reducedMotion: 'reduce' })
  await click(b, '公开')
  await click(b, '私有，仅邀请成员')
  await b
    .locator('#audience')
    .getByText(/仅你和受邀成员可见/)
    .waitFor()
  assert.equal(await b.locator('.audience .avatar').count(), 0)
  await b.locator('.composer textarea').fill('私有附件测试')
  await b.locator('.face-switch').click()
  assert.equal(await b.locator('.composer textarea').inputValue(), '私有附件测试')
  assert.equal(await b.locator('.hero-face').getAttribute('data-look'), 'curious')
  assert.deepEqual(await animations(b), [])
  assert.equal(await b.locator('.hero-face').getAttribute('data-expression'), 'private')
  assert.equal(await b.locator('.hero-face .rings').evaluate((el) => getComputedStyle(el).opacity), '0')
  assert.equal(await b.locator('.hero-face .lids').evaluate((el) => getComputedStyle(el).opacity), '1')
  assert.equal(
    await b.locator('.hero-face .rings').evaluate((el) => getComputedStyle(el).transitionDuration),
    '0s',
  )
  await b
    .locator('.composer input[type=file]')
    .setInputFiles({ name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('ok') })
  await click(b, '发布需求')
  await b.locator('dialog').getByText('sample.txt').waitFor()
  await b.locator('dialog .lucide-lock-keyhole').first().waitFor()
  await a.goto(app.url)
  await click(a, '探索')
  await click(a, '成果展厅')
  await a.locator('dialog .piece').first().click()
  await a.waitForURL(/\/zh\/work\/\d+$/)
  await a.reload()
  await a.locator('dialog .entry').waitFor()
  await click(a, '关闭')
  await a.locator('footer a[href="#transparency"]').click()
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
    await frame.locator('.composer textarea').waitFor({ timeout: 6000 })
    assert.equal(await frame.locator('.avatarButton').count(), 1)
    await frame.locator('.hero-face use').first().waitFor({ state: 'visible', timeout: 6000 })
    await page.close()
  } finally {
    await embedded.stop()
  }
  const fresh = await start(4110)
  try {
    const guest = await browser.newPage({
      viewport: { width: 320, height: 680 },
      isMobile: true,
      hasTouch: true,
    })
    guest.on('pageerror', (e) => errors.push(e.message))
    guest.setDefaultTimeout(5000)
    await guest.goto(fresh.url)
    const text = guest.locator('.composer textarea')
    // Templates never publish. Files selected in separate batches survive signing up.
    await guest.locator('.motion').click()
    assert.equal(
      await guest
        .locator('.question')
        .first()
        .evaluate((el) => getComputedStyle(el).animationPlayState),
      'paused',
    )
    await guest.locator('.face-switch').tap()
    await guest.locator('.hero-face[data-look="curious"]').waitFor()
    assert.deepEqual(await animations(guest), [])
    await guest.locator('button.slot-0').click()
    assert.equal(await text.inputValue(), '帮我画一张旅行海报')
    await guest.locator('.slot-0').waitFor({ state: 'hidden' })
    assert.ok(await guest.locator('.motion').isVisible())
    await text.fill('')
    await guest.locator('.slot-0').waitFor()

    const picker = guest.locator('.composer input[type=file]')
    const mockFile = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('Example ' + name) })
    for (const name of ['first.txt', 'second.txt']) await picker.setInputFiles(mockFile(name))
    assert.equal(await guest.locator('.attachments button').count(), 2)
    await guest.locator('.slot-0').waitFor({ state: 'hidden' })
    await text.fill('保留输入内容')
    await text.press('Enter')
    assert.equal(await text.inputValue(), '保留输入内容\n')
    await click(guest, '发布需求')
    await click(guest, '没有账户？注册')
    await fill(guest, 'name', 'new_user')
    await fill(guest, 'password', 'fresh-test-password')
    await click(guest, '注册')
    await guest.locator('.avatarButton').waitFor()
    assert.equal(await text.inputValue(), '保留输入内容\n')
    await click(guest, '发布需求')
    await guest.locator('dialog h2').getByText('保留输入内容').waitFor()
    for (const name of ['first.txt', 'second.txt'])
      await guest.locator('dialog').getByText(name).waitFor()
    const visitor = await browser.newPage({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    })
    visitor.setDefaultTimeout(6000)
    visitor.on('pageerror', (e) => errors.push(e.message))
    await visitor.goto(fresh.url)
    await visitor.locator('button.slot-0').click()
    await visitor.waitForURL(/\/zh\/post\/1$/)
    await click(visitor, '提交成果')
    await click(visitor, '没有账户？注册')
    await fill(visitor, 'name', 'guest_contributor')
    await fill(visitor, 'password', 'visitor-test-password')
    await click(visitor, '注册')
    await visitor.getByRole('button', { name: '确认提交' }).waitFor()
    await fill(visitor, 'body', '我的成果草稿')
    await visitor.locator('dialog summary').filter({ hasText: '附件' }).click()
    await visitor
      .locator('dialog input[type=file]')
      .setInputFiles([mockFile('draft.txt'), mockFile('second-draft.txt')])
    await fill(visitor, 'link', 'https://example.com/for-submission-only')
    await visitor.locator('dialog summary').filter({ hasText: '附件' }).click()
    await click(visitor, '参与讨论')
    assert.equal(await visitor.locator('dialog [name=body]').inputValue(), '')
    assert.equal(await visitor.locator('dialog [name=link]').inputValue(), '')
    assert.equal(await visitor.locator('dialog .attachments button').count(), 0)
    await fill(visitor, 'body', '先问一下交稿格式')
    const commenting = visitor.waitForRequest((r) => r.url().endsWith('/comment'))
    await click(visitor, '发送')
    const sent = (await commenting).postDataJSON()
    assert.deepEqual(sent.files, [])
    assert.equal(sent.link, '')
    await visitor.locator('dialog .entry').getByText('先问一下交稿格式').waitFor()
    await click(visitor, '提交成果')
    assert.equal(await visitor.locator('dialog [name=body]').inputValue(), '我的成果草稿')
    assert.equal(await visitor.locator('dialog .attachments button').count(), 3)
    await visitor.locator('dialog summary').filter({ hasText: '分享方法' }).click()
    await fill(visitor, 'method', '使用校验表逐项复核')
    await click(visitor, '确认提交')
    await visitor.locator('dialog .entry').getByText('draft.txt', { exact: true }).waitFor()
    await click(visitor, '关闭')
    await click(visitor, '探索')
    await visitor.locator('.search input').fill('校验表')
    await click(visitor, '成果展厅')
    await visitor.locator('dialog .piece').getByText('我的成果草稿').waitFor()
    await visitor.close()
    await guest.close()
  } finally {
    await fresh.stop()
  }
  // Two contributors, one final decision, an exact partial refund in the sandbox.
  const buyer = await browser.newPage()
  buyer.on('dialog', (dialog) => dialog.accept())
  buyer.on('pageerror', (e) => errors.push(e.message))
  buyer.setDefaultTimeout(6000)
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
  const amounts = buyer.locator('dialog input[type=number]')
  assert.equal(await amounts.first().inputValue(), '6')
  await amounts.first().fill('9')
  assert.ok(await buyer.getByRole('button', { name: '核对分配' }).isDisabled())
  await amounts.first().fill('3.05')
  await amounts.last().fill('6.12')
  await buyer.getByText('退回发布者 · $2.83').waitFor()
  await click(buyer, '核对分配')
  await buyer.getByText('获奖 $3.05').waitFor()
  await buyer.getByText('获奖 $6.12').waitFor()
  await buyer.getByText('订单账本').click()
  await buyer.getByText('退款 · $2.83 · 已确认', { exact: false }).waitFor()
  await buyer.close()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · desktop + mobile, two sessions, posting → funding → collaboration → attachment → acceptance → receipt → search and saved, viewport sweep',
  )
} finally {
  await browser?.close()
  await app.stop()
}
