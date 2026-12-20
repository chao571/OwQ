import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { start, client } from './helpers.js'

test('个人主页：头像上传、简介、三个数字、标签页分页、流水只给本人', async (t) => {
  const app = await start(4210, { CREDIT_START: 200 })
  t.after(() => app.stop())
  const a = client(app),
    b = client(app),
    guest = client(app)
  const A = (await a('auth/register', { name: 'Alice', password: 'test-password-only' })).id
  await b('auth/register', { name: 'Bob', password: 'test-password-only' })
  await a('settings', { bio: '我的作品 https://example.com' })
  const image = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#c33' } })
    .png()
    .toBuffer()
  const form = new FormData()
  form.append('files', new Blob([image]), 'me.png')
  await a('settings/avatar', form)
  let profile = await guest('users/' + A)
  assert.equal(profile.bio, '我的作品 https://example.com')
  assert.match(profile.photo, /^\/api\/preview\//)
  assert.equal((await guest.request(profile.photo.slice(5))).status, 200)
  assert.equal(profile.balance, undefined)
  assert.equal(profile.points, 200)
  for (let i = 0; i < 12; i++) await a('posts', { title: '求助 ' + i, body: '内容 ' + i, bounty: 10 })
  const first = await guest('users/' + A)
  assert.deepEqual(
    [first.tab, first.items.length, first.more, first.counts.requests],
    ['requests', 10, true, 12],
  )
  const second = await guest('users/' + A + '?tab=requests&offset=10')
  assert.deepEqual([second.items.length, second.more], [2, false])
  const post = first.items[0].id
  const work = await b('posts/' + post + '/submit', {
    links: [{ url: 'https://github.com/owq/test' }],
    body: '完成了',
  })
  await a('posts/' + post + '/accept', work)
  const bob = (await b('home')).me.id
  const works = await guest('users/' + bob + '?tab=works')
  assert.deepEqual([works.counts.works, works.accepted, works.items.length], [1, 1, 1])
  assert.equal(works.reputation, 5)
  assert.equal((await a('users/' + A)).balance !== undefined, true)
  await a('settings/avatar', { remove: true })
  profile = await guest('users/' + A)
  assert.doesNotMatch(profile.photo || '', /^\/api\/preview\//)
})

test('探索页默认按最新动态，也可选最新发布', async (t) => {
  const app = await start(4211, { CREDIT_START: 200 })
  t.after(() => app.stop())
  const a = client(app),
    b = client(app)
  await a('auth/register', { name: 'Alice', password: 'test-password-only' })
  await b('auth/register', { name: 'Bob', password: 'test-password-only' })
  const old = (await a('posts', { title: '旧的求助', body: '内容', bounty: 10 })).id
  await new Promise((r) => setTimeout(r, 5))
  const fresh = (await a('posts', { title: '新的求助', body: '内容', bounty: 10 })).id
  await new Promise((r) => setTimeout(r, 5))
  await b('posts/' + old + '/comment', { body: '我有个想法' })
  const ids = async (q) => (await b('posts?scope=explore' + q)).items.map((p) => p.id)
  assert.deepEqual((await ids('')).slice(0, 2), [old, fresh])
  assert.deepEqual((await ids('&sort=new')).slice(0, 2), [fresh, old])
})

test('示例帖：四条带 demo 标记，有讨论、成果、采纳、新回合和到期平分', async (t) => {
  const app = await start(4212, { EXAMPLES: '1' })
  t.after(() => app.stop())
  const guest = client(app)
  const { items } = await guest('posts?scope=explore')
  const demos = items.filter((p) => p.example)
  assert.equal(demos.length, 4)
  const states = {}
  for (const p of demos) {
    const d = await guest('posts/' + p.id)
    states[p.title.slice(0, 4)] = d.pools.map((b) => b.state).join(',')
    assert.ok(d.events.some((e) => e.kind === 'comment'))
  }
  assert.deepEqual(Object.values(states).sort(), ['open', 'settled', 'settled', 'settled,open'])
  const wishes = await guest('wishes')
  assert.equal(wishes.items.length, 0)
  const stats = (await guest('transparency')).stats
  assert.deepEqual(
    [stats.accepted, stats.split, stats.helpful, stats.paid, stats.posts, stats.works, stats.bounty],
    [0, 0, 0, 0, 0, 0, 0],
  )
  assert.deepEqual((await guest('transparency?tab=board')).people, [])
  await guest('auth/register', { name: 'RealUser', password: 'test-password-only' })
  const post = demos.find((p) => p.state === 'open')
  await guest('agent/link', { post: post.id }, 409)
  assert.equal((await guest('transparency')).stats.users, 1)
  for (const action of ['claim', 'submit', 'vote', 'comment'])
    await guest('posts/' + post.id + '/' + action, {}, 403)
})
