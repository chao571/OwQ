import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { inspect } from '../server/images-lite.js'

test('Cloudflare image check reads size and removes camera data', async () => {
  const base = sharp({ create: { width: 300, height: 200, channels: 3, background: '#c33' } })
  for (const format of ['jpeg', 'png', 'webp', 'gif']) {
    const input = await base
      .clone()
      .withMetadata({ exif: { IFD0: { Copyright: 'SECRET-LOCATION' } } })
      [format]()
      .toBuffer()
    const out = inspect(input)
    assert.equal(out.format, format)
    assert.deepEqual([out.width, out.height], [300, 200])
    assert.ok(!out.data.includes('SECRET-LOCATION'), format)
    const decoded = await sharp(out.data).metadata()
    assert.deepEqual([decoded.width, decoded.height, !!decoded.exif], [300, 200, false])
  }
  assert.equal(inspect(Buffer.from('<svg></svg>')), null)
  assert.equal(inspect(Buffer.from([0xff, 0xd8, 0xff])), null)
})
