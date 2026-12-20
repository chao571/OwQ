import { start, client } from './helpers.js'
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const app = await start(4982)
let browser
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  const author = client(app),
    helper = client(app)
  await author('auth/register', { name: 'Author', password: 'test-password-only' })
  await helper('auth/register', { name: 'Helper', password: 'test-password-only' })
  for (const side of ['left', 'right']) {
    const long = '测试内容。\n\n'.repeat(100)
    const { id } = await author('posts', {
      title: '测试',
      body: side === 'left' ? '短正文' : long,
      bounty: 10,
    })
    if (side === 'left')
      await helper('posts/' + id + '/submit', {
        body: long,
        links: [{ url: 'https://github.com/owq/test' }],
      })
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    await p.goto(app.url + '/post/' + id)
    await p.locator('[data-follow-stack="' + side + '"]').waitFor({ timeout: 6000 })
    for (const y of [900, 1800, 99999]) {
      await p.evaluate((y) => scrollTo(0, y), y)
      await p.waitForFunction(
        ({ side, y }) => {
          const box = (s) => document.querySelector('.request-layout > .' + s).getBoundingClientRect()
          const brief = box('brief'),
            works = box('works-panel'),
            discussion = box('discussion-panel')
          const [upper, tall] = side === 'left' ? [brief, works] : [works, brief]
          return y === 99999
            ? Math.abs(tall.bottom - discussion.bottom) < 1
            : Math.abs(upper.top - 20) < 1 &&
                Math.abs(discussion.bottom - innerHeight + 20) < 1 &&
                upper.bottom < discussion.top
        },
        { side, y },
        { timeout: 4000 },
      )
    }
    await p.close()
    console.log(side + ' sticky column checks passed')
  }
} finally {
  await browser?.close()
  await app.stop()
}
