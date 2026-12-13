import { chromium } from 'playwright'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { ledger } from './ledger.js'
import { start } from './helpers.js'
import sharp from 'sharp'
const app = await ledger(4080, { DEMO: '1' })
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
  const stage = async (p, mode) => {
    await p.locator('.home[data-mode="' + mode + '"]').waitFor()
    assert.equal(await p.locator('.landing-feed').evaluate((el) => el.inert), mode === 'compose')
    await ready(p)
  }
  for (const p of [a, b]) {
    const input = p.locator('.composer textarea')
    await stage(p, 'browse')
    await input.click()
    await stage(p, 'compose')
    await p.locator('[data-expression=listening]').waitFor()
    await p.keyboard.press('Escape')
    await stage(p, 'browse')
    await p.keyboard.press('/')
    await stage(p, 'compose')
    await p.locator('.back-community').click()
    await stage(p, 'browse')
    await input.click()
    await stage(p, 'compose')
    await p.mouse.click(5, 450)
    await stage(p, 'browse')
    await input.click()
    await stage(p, 'compose')
    await click(p, '发布需求')
    await p.locator('[data-expression=shake]').waitFor()
    await p.locator('.face-switch').click()
    assert.ok(await input.inputValue())
    await p.locator('.face-switch').click()
    await click(p, '切换 OwQ 表情')
    await p.locator('[data-look=curious]').waitFor()
    await input.fill('这段文字要留在这里')
    await p.mouse.click(5, 450)
    await p.keyboard.press('Escape')
    await stage(p, 'compose')
    await p.locator('.back-community').click()
    await stage(p, 'browse')
    await click(p, '继续未完成的草稿')
    await stage(p, 'compose')
    assert.equal(await input.inputValue(), '这段文字要留在这里')
    await input.fill('')
    await p.keyboard.press('Escape')
    await stage(p, 'browse')
    await p.locator('.tags a').first().click()
    await p.waitForURL(/explore\?tag=/)
    const tag = new URL(p.url()).searchParams.get('tag')
    await p.locator('.card').first().waitFor()
    assert.ok(
      await p
        .locator('.card')
        .evaluateAll(
          (cards, tag) =>
            cards.every((c) =>
              [...c.querySelectorAll('.tags a')].some((a) => a.textContent === '#' + tag),
            ),
          tag,
        ),
    )
    await p.getByRole('link', { name: '清除标签' }).click()
    await p.waitForURL(app.url + '/explore')
    await p.goBack()
    await p.getByRole('link', { name: '清除标签' }).waitFor()
    await p.goBack()
    await stage(p, 'browse')
    await p.locator('[data-look=curious]').waitFor()
    for (let i = 0; i < 3; i++) await p.locator('.face-switch').click()
  }
  await b.setViewportSize({ width: 390, height: 420 })
  await b.emulateMedia({ reducedMotion: 'reduce' })
  const drag = await b.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'ideas.png', { type: 'image/png' }))
    return data
  })
  await b.dispatchEvent('body', 'dragenter', { dataTransfer: drag })
  await stage(b, 'compose')
  await b.locator('[data-expression=attentive]').waitFor()
  await b.dispatchEvent('.composer', 'drop', { dataTransfer: drag })
  await b.getByText('ideas.png').waitFor()
  await b.keyboard.press('Escape')
  await stage(b, 'compose')
  assert.ok(await b.locator('.send').evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight))
  assert.equal(await b.locator('.hero').evaluate((e) => e.getAnimations({ subtree: true }).length), 0)
  await b.locator('.back-community').click()
  await b.locator('.resume').click()
  await click(b, 'ideas.png')
  await b.keyboard.press('Escape')
  await stage(b, 'browse')
  await b.emulateMedia({ reducedMotion: 'no-preference' })
  await b.setViewportSize({ width: 390, height: 844 })
  await b.locator('footer .motion').click()
  await b.keyboard.press('/')
  await stage(b, 'compose')
  assert.equal(await b.locator('.hero').evaluate((e) => e.getAnimations({ subtree: true }).length), 0)
  await b.locator('footer .motion').click()
  await b.keyboard.press('Escape')
  await stage(b, 'browse')
  await click(a, '修复一张老照片')
  const body = a.locator('.composer textarea')
  assert.match(await body.inputValue(), /照片/)
  const markdown =
    '## 海报\n\n**作品** [bad](javascript:alert(1))\n\n- [x] 已核对\n\n| 字段 | 值 |\n| --- | --- |\n| 尺寸 | A3 |\n\n<img src=x onerror="window.bad=true">\n\n```js\nconst answer = 42\n```'
  await body.fill(markdown)
  await a.locator('.composer button[title="标题与标签"]').click()
  await a.getByPlaceholder('自定标题').fill('山景计划')
  await a.getByPlaceholder('标签，用逗号分隔').fill('海报, 山')
  await click(a, '添加悬赏')
  await a.getByLabel('币种').selectOption('CNY')
  await a.getByPlaceholder('预算').fill('99')
  await a.locator('[data-expression=budget]').waitFor()
  await click(a, '发布需求')
  await a.locator('[data-expression=shake]').waitFor()
  await a.getByPlaceholder('一句话验收说明').fill('一张横图')
  await click(a, '公开')
  await a.locator('[data-expression=private]').waitFor()
  await a.reload()
  await click(a, '继续未完成的草稿')
  await a.locator('[data-expression=private]').waitFor()
  assert.equal(await body.inputValue(), markdown)
  await click(a, '私有')
  const file = { name: 'original.jpg', mimeType: 'image/jpeg', buffer: readFileSync('server/lake.jpg') }
  const retryKey = () => a.evaluate(() => JSON.parse(localStorage.getItem('owq:request:guest'))?.key)
  async function requestKey() {
    await click(a, '发布需求')
    await a.locator('.login').waitFor()
    const key = await retryKey()
    await a.keyboard.press('Escape')
    await a.locator('.login').waitFor({ state: 'detached' })
    await stage(a, 'compose')
    return key
  }
  const firstKey = await requestKey()
  assert.ok(firstKey)
  assert.equal(await requestKey(), firstKey)
  await body.fill(markdown + ' ')
  assert.equal(await retryKey(), undefined)
  assert.notEqual(await requestKey(), firstKey)
  await a.locator('input[type=file]').setInputFiles(file)
  assert.equal(await retryKey(), undefined)
  await requestKey()
  await click(a, 'original.jpg')
  assert.equal(await retryKey(), undefined)
  await a.evaluate(() => {
    window.expressions = []
    const face = document.querySelector('.hero-face')
    new MutationObserver(() => window.expressions.push(face.dataset.expression)).observe(face, {
      attributes: true,
      attributeFilter: ['data-expression'],
    })
  })
  await a.locator('input[type=file]').setInputFiles(file)
  await click(a, '发布需求')
  await register(a, 'Author')
  await a.waitForURL(/\/post\/\d+$/)
  const url = a.url()
  await a.locator('.notice').waitFor()
  const expressions = await a.evaluate(() => window.expressions)
  for (const state of ['thinking', 'celebrate'])
    assert.ok(expressions.includes(state), expressions.join(','))
  await a.getByText('山景计划', { exact: true }).waitFor()
  await a.getByText('¥99').waitFor()
  await a.locator('.markdown strong').waitFor()
  await a.locator('.markdown table td').getByText('A3').waitFor()
  await a.locator('.markdown .task-item').waitFor()
  await a.locator('pre code').waitFor()
  assert.equal(await a.locator('.markdown img,.markdown a[href^=javascript]').count(), 0)
  assert.ok(!(await a.evaluate(() => window.bad)))
  assert.equal(await a.evaluate(() => localStorage.getItem('owq:request:guest')), null)
  await a.locator('.picture img').click()
  await a.locator('.lightbox').waitFor()
  await click(a, '关闭大图')
  await a.locator('.lightbox').waitFor({ state: 'detached' })
  await a.locator('.picture img').click()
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
  await b.locator('input[type=checkbox]').first().waitFor()
  assert.equal(await b.locator('input[type=checkbox]:checked').count(), 4)
  await b.getByText(/当前站点未配置 GitHub App/).waitFor()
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
  assert.equal(await b.locator('#work textarea').count(), 1)
  await b.locator('#work input[type=file]').setInputFiles(file)
  await b.locator('#work button[title="附加链接"]').click()
  await b.locator('#work input[type=url]').last().fill('https://pan.baidu.com/s/a')
  await b.locator('#work input[type=url]').last().fill('https://drive.google.com/a')
  const urls = b.locator('#work input[type=url]')
  await urls.first().fill('')
  assert.equal(await urls.nth(1).inputValue(), 'https://drive.google.com/a')
  assert.ok(await urls.first().evaluate((el) => el === document.activeElement))
  await urls.first().fill('http://bad.example.org')
  const toggle = b.locator('#work button[title="附加链接"]')
  await toggle.click()
  assert.equal(await b.locator('#work .link-chips .chip').count(), 2)
  await click(b, '确认提交')
  await b.locator('#work [role=alert]').waitFor()
  await urls.first().fill('https://pan.baidu.com/s/a')
  await urls.last().fill('https://example.org')
  await toggle.click()
  await b.locator('#work .link-chips .chip').last().click()
  assert.equal(await b.locator('#work .link-chips .chip').count(), 2)
  await ready(b)
  await click(b, '确认提交')
  await b.locator('.entry.work').waitFor()
  await ready(b)
  await click(b, '对比原图')
  await click(b, '查看成果')
  await b.locator('.entry.work').getByText('百度网盘').waitFor()
  await b.locator('.entry.work').getByText('Google Drive').waitFor()
  await a.locator('.entry.work').waitFor()
  assert.equal(await b.locator('iframe,video,audio,.escrow').count(), 0)
  await click(b.locator('.work'), '回复')
  await click(b, '发送')
  await b.locator('.comment .citation').click()
  assert.ok(await b.locator('.entry.work').evaluate((node) => node.getAnimations().length > 0))
  await click(b, '接着完善')
  await b
    .locator('#work form')
    .getByText(/基于成果/)
    .waitFor()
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
  const post = async (path, data = {}) => {
    const r = await a.request.post(app.url + '/api/' + path, { headers: { 'X-OWQ': '1' }, data })
    assert.equal(r.status(), 200)
    return r.json()
  }
  await b.goto(url)
  await b.locator('.detail > .row .message-link').first().click()
  await b.locator('.dm-compose .origin').waitFor()
  await b.locator('.dm-compose textarea').fill('**私聊测试**')
  const png = await sharp(readFileSync('server/lake.jpg')).resize(80).png().toBuffer()
  await b.locator('.dm-compose textarea').evaluate((node, bytes) => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([new Uint8Array(bytes)], 'clipboard', { type: 'image/png' }))
    node.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  }, Array.from(png))
  await b.getByText('screenshot.png').waitFor()
  await click(b, '发送')
  await b.locator('.bubble .picture img').waitFor()
  await ready(b)
  await a.locator('a[href="/messages"] sup').waitFor()
  await a.locator('.mast a[href="/messages"]').click()
  await a.locator('.thread').first().click()
  await a.locator('.bubble strong').getByText('私聊测试').waitFor()
  await a.locator('.bubble .origin').waitFor()
  assert.equal(await a.locator('.thread small').first().innerText(), '私聊测试')
  const firstChat = a.url()
  await a.locator('.dm-compose textarea').fill('保留草稿')
  await a.locator('.messages aside').evaluate((node) => (node.dataset.keep = 'yes'))
  await post('messages/1', { body: '', links: ['https://example.org'] })
  await a.locator('.thread[href="/messages/1"]').click()
  await a.locator('.bubble .sources').waitFor()
  assert.equal(await a.locator('.bubble .markdown').count(), 0)
  assert.equal(await a.locator('.dm-compose textarea').inputValue(), '')
  await a.locator('.thread[href="' + new URL(firstChat).pathname + '"]').click()
  await a.locator('.bubble strong').waitFor()
  assert.equal(await a.locator('.messages aside').getAttribute('data-keep'), 'yes')
  assert.equal(await a.locator('.dm-compose textarea').inputValue(), '保留草稿')
  await a.reload()
  await a.locator('.dm-compose textarea').waitFor()
  assert.equal(await a.locator('.dm-compose textarea').inputValue(), '保留草稿')
  await click(a, '发送')
  await a.locator('.bubble.out').getByText('保留草稿').waitFor()
  assert.ok(await a.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('owq:dm:'))))
  await a.locator('a[href="/messages"] sup').waitFor({ state: 'detached' })
  await ready(a)
  // Simulate browsers where scrollend is unavailable. Reading older messages must not clear the badge.
  const flowPane = a.locator('.flow')
  await flowPane.evaluate((el) =>
    el.addEventListener('scrollend', (e) => e.stopImmediatePropagation(), true),
  )
  await b.locator('.dm-compose textarea').fill('行程记录\n'.repeat(50))
  await click(b, '发送')
  await a
    .locator('.bubble')
    .getByText(/行程记录/)
    .first()
    .waitFor()
  await flowPane.evaluate((el) => {
    el.scrollTop = 0
    el.dispatchEvent(new Event('scroll'))
  })
  await b.locator('.dm-compose textarea').fill('读到这里')
  await click(b, '发送')
  await a.locator('.bubble').getByText('读到这里').waitFor()
  await a.locator('a[href="/messages"] sup').waitFor()
  await flowPane.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await a.locator('a[href="/messages"] sup').waitFor({ state: 'detached' })
  await confirmInline(a, '拉黑')
  await b.locator('.dm-compose').waitFor({ state: 'detached' })
  await confirmInline(a, '取消拉黑')
  await b.locator('.dm-compose').waitFor()
  await b.locator('.back-list').click()
  await b.locator('.thread').first().waitFor()
  await ready(b)
  const escrow = await post('posts', { title: '测试托管', body: '交付' })
  await a.goto(app.url + '/post/' + escrow.id)
  await click(a, '编辑 / 补充说明')
  await a.locator('input[aria-label=预算]').fill('10')
  await a.locator('select[aria-label=结算方式]').selectOption('escrow')
  await a.locator('input[name=terms]').fill('截图')
  await click(a, '保存')
  await a.locator('.escrow').waitFor()
  await click(a, '编辑 / 补充说明')
  await a.getByText(/悬赏与验收说明已锁定/).waitFor()
  assert.equal(await a.locator('input[aria-label=预算]').count(), 0)
  await click(a.locator('form:has(input[name=title])'), '取消')
  await click(a, '创建测试账单')
  await click(a, '模拟注资')
  await a
    .locator('.escrow')
    .getByText(/已注资/)
    .first()
    .waitFor()
  await b.goto(app.url + '/post/' + escrow.id)
  await b.locator('.escrow').waitFor()
  await ready(b)
  await ready(a)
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
  await post('posts/' + privatePost.id + '/close')
  await a.goto(app.url + '/post/' + privatePost.id)
  await a.locator('main h1').waitFor()
  assert.equal(await a.getByText('生成或重置邀请链接').count(), 0)
  await b.goto(app.url + '/post/3')
  await b.locator('.picture').first().waitFor()
  // Isolate route sweeps so the browser suite stays within the production per-IP limits.
  const testnet = await start(4187, {
    DEMO: '1',
    PAY_MODE: 'shkeeper-test',
    PAY_SECRET: 'a'.repeat(32),
    ORIGIN: 'http://127.0.0.1:4187',
  })
  try {
    const visitor = await page(390)
    await visitor.goto(testnet.url + '/gallery')
    await visitor
      .locator('article')
      .filter({ hasText: 'Reproduce missing subtitles' })
      .getByText(/GitHub PR/)
      .waitFor()
    await ready(visitor)
    await visitor.goto(testnet.url + '/post/2')
    await visitor.getByText(/演示 PR #42/).waitFor()
    await visitor
      .getByText(/CI success/)
      .first()
      .waitFor()
    assert.doesNotMatch(await visitor.locator('.sources').first().innerText(), /↗\s*↗/)
    await ready(visitor)
    await visitor.locator('.detail > .row .message-link').first().click()
    await visitor.locator('.login').waitFor()
    const chatURL = visitor.url()
    assert.match(chatURL, /messages\/2\?post=2$/)
    await click(visitor.locator('.login'), '关闭')
    await click(visitor, '登录后查看')
    await register(visitor, 'ChatVisitor')
    await visitor.locator('.dm-compose .origin').waitFor()
    assert.equal(visitor.url(), chatURL)
    await ready(visitor)
    await visitor.close()
    const p = await page(390)
    await p.goto(testnet.url + '/settings')
    await register(p, 'WalletUser')
    await p.getByText('签名验证测试网钱包').waitFor()
    await ready(p)
    for (const width of [390, 1440]) {
      await p.setViewportSize({ width, height: width === 390 ? 844 : 900 })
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
        await p.goto(testnet.url + path)
        await p.locator('main h1').first().waitFor()
        await ready(p)
        assert.equal(await p.locator('iframe,audio,video').count(), 0)
      }
    }
    await p.close()
  } finally {
    await testnet.stop()
  }
  const oauth = await start(4091, {
    DEMO: '1',
    NODE_OPTIONS: '--import=./test/services.js',
    GH_CLIENT: 'test',
    GH_SECRET: 'fake',
    AI_KEY: 'test',
    AI_BASE: 'https://model.example.org/v1',
    ORIGIN: 'http://127.0.0.1:4091',
  })
  try {
    for (const width of [390, 1440]) {
      const p = await page(width)
      await p.addInitScript(() => {
        window.open = () => null
        document.startViewTransition = undefined
      })
      await p.route('https://github.com/login/oauth/authorize**', (route) => {
        const authorization = new URL(route.request().url())
        const callback = new URL(authorization.searchParams.get('redirect_uri'))
        callback.searchParams.set('code', 'ok')
        callback.searchParams.set('state', authorization.searchParams.get('state'))
        return route.fulfill({ status: 302, headers: { Location: callback.href } })
      })
      if (width === 390) {
        await p.goto(oauth.url + '/')
        const input = p.locator('.composer textarea')
        await input.click()
        await click(p, '标题与标签')
        await p.locator('.composer a[href="/settings"]').waitFor()
        await click(p, '标题与标签')
        await p.locator('.composer button[title*="AI"]').click()
        await p.getByText('先写下你的想法吧').waitFor()
        assert.equal(await p.locator('.login').count(), 0)
        await input.fill('跨页面授权后发布')
        await p.locator('.face-switch').click()
        await p.getByText('帮我润色清楚').waitFor()
        await ready(p)
        await p.keyboard.press('Escape')
        await p.locator('.composer input[type=file]').setInputFiles(file)
        await click(p, '发布需求')
        await click(p, '使用 GitHub 继续')
        await p.waitForURL(/\/post\/\d+$/)
        await p.locator('h1').filter({ hasText: '跨页面授权后发布' }).waitFor()
        await p.locator('.picture img').waitFor()
        assert.equal(await p.evaluate(() => localStorage.getItem('owq:resume')), null)
        await p.goto(oauth.url + '/')
        await input.fill('改写我的想法')
        await p.locator('.face-switch').click()
        await click(p, '帮我润色清楚')
        await p.waitForFunction(
          () => document.querySelector('textarea')?.value === 'response 改写我的想法',
        )
        await ready(p)
        await input.fill('')
        await input.evaluate((node) => {
          const clipboardData = new DataTransfer()
          clipboardData.setData('text/plain', 'https://github.com/owq/test/issues/12')
          node.dispatchEvent(
            new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
          )
        })
        await p.waitForFunction(
          () => document.querySelector('.composer textarea').value === 'Repro steps',
        )
        assert.equal(await p.getByPlaceholder('自定标题').inputValue(), 'Sync title')
        await ready(p)
        const owner = await page(1440)
        const headers = { 'X-OWQ': '1' }
        const flow = await (
          await owner.request.post(oauth.url + '/api/github', { headers, data: {} })
        ).json()
        const state = new URL(flow.url).searchParams.get('state')
        await owner.request.get(oauth.url + '/api/github/callback?state=' + state + '&code=second', {
          maxRedirects: 0,
        })
        const created = await owner.request.post(oauth.url + '/api/posts', {
          headers,
          data: { title: 'PR', repo: 'owq/test', body: 'fix' },
        })
        const { id } = await created.json()
        const unlinked = await page(390)
        await unlinked.goto(oauth.url + '/post/' + id)
        await click(unlinked, '登录')
        await register(unlinked, 'GuestContributor')
        await click(unlinked, '提交成果')
        await unlinked.locator('#work a[href="/settings"]').waitFor()
        await unlinked.locator('#work textarea').fill('**供参考** https://github.com/owq/test/pull/7')
        await click(unlinked, '确认提交')
        await unlinked.locator('.work .markdown strong').waitFor()
        assert.equal(await unlinked.locator('.pr-meta').count(), 0)
        await unlinked.goto(oauth.url + '/gallery')
        await unlinked.locator('.text-art').filter({ hasText: '供参考' }).waitFor()
        assert.doesNotMatch(
          await unlinked.locator('.text-art').filter({ hasText: '供参考' }).innerText(),
          /\*\*/,
        )
        await ready(unlinked)
        await unlinked.close()
        await p.goto(oauth.url + '/post/' + id)
        await click(p, '提交成果')
        await p.locator('#work textarea').fill('https://github.com/owq/test/pull/7')
        await p.locator('#work form .chip').getByText(/PR #7/).waitFor()
        await click(p, '确认提交')
        await p
          .locator('.pr-meta')
          .getByText(/Fix bug/)
          .waitFor()
        await ready(p)
        await owner.close()
      } else {
        await p.goto(oauth.url + '/en/post/1')
        await p.locator('#work + section textarea').fill('Back to the original route')
        await click(p, 'Send')
        await click(p, 'Continue with GitHub')
        await p.locator('.comment').getByText('Back to the original route').waitFor()
        assert.equal(p.url(), oauth.url + '/en/post/1')
      }
      await p.close()
    }
  } finally {
    await oauth.stop()
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS · browse/compose, drafts & retries, invitations, OAuth fallback, images, links, tags, remix, replies, messaging, escrow and PR binding at 1440 and 390',
  )
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
  await app.stop()
}
