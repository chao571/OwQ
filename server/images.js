import sharp from 'sharp'
import { check, hash } from './common.js'
import { inspect } from './images-lite.js'
const pixels = 40000000
const formats = { png: 'png', jpeg: 'jpg', gif: 'gif', webp: 'webp' }
const options = { limitInputPixels: pixels, failOn: 'warning' }
export async function prepare(name, data) {
  check(name.length <= 150 && !/[/\\\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(name), 'Bad filename')
  check(data.length > 0 && data.length <= 10 * 1048576, '10 MiB per image', 413)
  let bytes, format, size
  if (!sharp) {
    // Cloudflare build: no native library, so check and clean the bytes without re-encoding.
    const m = inspect(data)
    check(m && m.width * m.height <= pixels, 'Invalid or oversized image / 图片无效或像素超限')
    size = m
    bytes = m.data
    format = m.format
  } else
    try {
      const img = sharp(data, options)
      const m = await img.metadata()
      check(Object.hasOwn(formats, m.format) && m.width * m.height * (m.pages || 1) <= pixels)
      const { width, height } = m.autoOrient || m
      size = { width, height: m.pageHeight || height }
      const limit = height >= width * 2 ? 1600 : 2400
      const sensitive =
        m.exif ||
        m.iptc ||
        m.xmp ||
        m.comments?.length ||
        m.orientation ||
        m.icc ||
        (m.format === 'png' && ['tEXt', 'iTXt', 'zTXt'].some((chunk) => data.includes(chunk)))
      const eligible = width <= limit && !sensitive
      // Fully decode even a small input before keeping its bytes.
      if (eligible && data.length < 250 * 1024) {
        await img.stats()
        bytes = data
      } else {
        const encode =
          m.format === 'png'
            ? { nearLossless: true, quality: 80 }
            : { quality: 84, smartSubsample: true }
        const compressed = await sharp(data, { ...options, animated: m.pages > 1 })
          .autoOrient()
          .resize({ width: limit, withoutEnlargement: true })
          .webp(encode)
          .toBuffer()
        bytes = eligible && compressed.length > data.length * 0.85 ? data : compressed
      }
      format = bytes === data ? m.format : 'webp'
    } catch {
      check(false, 'Invalid or oversized image / 图片无效或像素超限')
    }
  check(bytes.length <= 10 * 1048576, 'Converted image exceeds 10 MiB', 413)
  return {
    name: (name.replace(/\.[^.]+$/, '') || 'screenshot') + '.' + formats[format],
    width: size.width,
    height: size.height,
    data: bytes,
    mime: 'image/' + format,
    thumb: null,
    bytes: bytes.length,
    digest: hash(bytes),
    key: null,
  }
}
export const canResize = !!sharp
export async function thumbnail(data) {
  if (!sharp) return null
  return sharp(data, options)
    .resize({ width: 1100, withoutEnlargement: true })
    .webp({ quality: 84, smartSubsample: true })
    .toBuffer()
}
