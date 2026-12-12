// Build-only dependency for Chinese social cards. The font is never sent to browsers.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
const response = await fetch(
  'https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf',
  { signal: AbortSignal.timeout(90000) },
)
const font = Buffer.from(await response.arrayBuffer())
if (
  createHash('sha256').update(font).digest('hex') !==
  '2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b'
)
  throw Error('Font checksum mismatch')
writeFileSync('NotoSansCJKsc-Regular.otf', font)
