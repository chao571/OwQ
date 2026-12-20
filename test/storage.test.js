import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import sharp from 'sharp'
import { setTimeout as sleep } from 'node:timers/promises'
import { prepare, thumbnail } from '../server/images.js'
test('保留安全的小图，长截图仅限宽，照片转正清除 EXIF', async () => {
  const make = (width, height) =>
    sharp({ create: { width, height, channels: 3, background: '#e9effb' } })
  const small = await make(250, 400).png().toBuffer()
  const result = await prepare('tiny.png', small)
  assert.equal(result.mime, 'image/png')
  assert.deepEqual(result.data, small)
  const tall = await make(1800, 7200)
    .composite([
      { input: Buffer.from('<svg width="300" height="80"><text x="12" y="42">Tiny UI</text></svg>') },
    ])
    .png()
    .toBuffer()
  const screen = await prepare('long.png', tall)
  const m = await sharp(screen.data).metadata()
  assert.deepEqual([m.width, m.height, m.format], [1600, 6400, 'webp'])
  assert.equal((await sharp(await thumbnail(screen.data)).metadata()).width, 1100)
  const jpg = await make(3000, 800).withMetadata({ orientation: 6 }).jpeg().toBuffer()
  const photo = await sharp((await prepare('photo.jpg', jpg)).data).metadata()
  assert.deepEqual([photo.width, photo.height, photo.exif], [800, 3000, undefined])
  const wide = await make(3200, 300).jpeg().toBuffer()
  assert.equal((await sharp((await prepare('wide.jpg', wide)).data).metadata()).width, 2400)
})
test('私有 R2 签名上传、读取原件、按需缓存缩略图及安全清理', async (t) => {
  const opts = {
    R2_ENDPOINT: 'https://test.r2.cloudflarestorage.com',
    R2_BUCKET: 'shots',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
  }
  const app = await start(4834, opts)
  t.after(app.stop)
  const user = client(app)
  await user('auth/register', { name: 'storage', password: 'password123' })
  const data = await sharp({ create: { width: 1200, height: 300, channels: 3, background: '#eee' } })
    .png()
    .toBuffer()
  const form = new FormData()
  form.append('payload', JSON.stringify({ title: 'images', body: 'screenshots', bounty: 10 }))
  form.append('files', new Blob([data]), 'sample.png')
  const { id } = await user('posts', form)
  const f = (await user('posts/' + id)).files[0]
  const db = new DatabaseSync(join(app.env.DATA_DIR, 'owq.sqlite'))
  try {
    const file = () => db.prepare('select * from files where id=?').get(f.id)
    assert.equal(file().thumb, null)
    assert.ok(file().objectKey)
    const bytes = async (path) => Buffer.from(await (await user.request(path)).arrayBuffer())
    const preview = await bytes('preview/' + f.id)
    assert.equal((await sharp(preview).metadata()).width, 1100)
    assert.ok(file().thumb.length)
    assert.deepEqual(await bytes('files/' + f.id), data)
    assert.deepEqual(await bytes('preview/' + f.id + '?full=1'), data)
    db.prepare("update meta set value=? where key='images-original-v1'").run(String(f.id))
    assert.deepEqual(await bytes('preview/' + f.id + '?full=1'), preview)
    assert.deepEqual(await bytes('files/' + f.id), preview)
    db.prepare('insert into pending_objects values(?,0),(?,0),(?,?)').run(
      'orphan',
      file().objectKey,
      'fresh',
      Date.now(),
    )
    const child = await start(4835, { ...opts, DATA_DIR: app.env.DATA_DIR })
    try {
      // Startup cleanup runs after the server answers /health, so wait for it.
      const pending = () =>
        db
          .prepare('select key from pending_objects order by key')
          .all()
          .map((row) => row.key)
      for (let i = 0; i < 50 && pending().includes('orphan'); i++) await sleep(50)
      assert.deepEqual(pending(), ['fresh', file().objectKey].sort())
      assert.match(readFileSync(join(app.env.DATA_DIR, 'deliveries'), 'utf8'), /owq\/orphan/)
    } finally {
      await child.stop()
    }
  } finally {
    db.close()
  }
})

test('单帖允许十张图，拒绝第十一张并可一次移除十张', async (t) => {
  const app = await start(4838)
  t.after(app.stop)
  const user = client(app)
  await user('auth/register', { name: 'tenpics', password: 'password123' })
  const image = await sharp({ create: { width: 60, height: 60, channels: 3, background: '#ff0' } })
    .png()
    .toBuffer()
  function upload(n, payload = { title: 'ten', body: 'ten pictures', bounty: 10 }) {
    const form = new FormData()
    form.append('payload', JSON.stringify(payload))
    for (let i = 0; i < n; i++) form.append('files', new Blob([image]), i + '.png')
    return form
  }
  await user('posts', upload(11), 413)
  const { id } = await user('posts', upload(10))
  const path = 'posts/' + id
  const { files } = await user(path)
  assert.equal(files.length, 10)
  await user(path + '/edit', upload(1, { body: 'eleven' }), 413)
  await user(path + '/edit', { body: 'no images', removed: files.map((f) => f.id) })
  assert.equal((await user(path)).files.length, 0)
})
