// Image checks without a native image library, for the Cloudflare build. The browser has already
// redrawn photos (which bakes in their rotation and drops camera data). This reads the format and
// size from the bytes and removes the metadata blocks that a file could still carry.
const be16 = (b, i) => b.readUInt16BE(i)
function jpeg(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  const keep = [b.subarray(0, 2)]
  let i = 2,
    width = 0,
    height = 0
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1]
    if (marker === 0xff) {
      i++
      continue
    }
    if (marker === 0xda) {
      keep.push(b.subarray(i))
      break
    }
    if (marker >= 0xd0 && marker <= 0xd9) {
      keep.push(b.subarray(i, i + 2))
      i += 2
      continue
    }
    const len = be16(b, i + 2)
    if (len < 2 || i + 2 + len > b.length) return null
    if (
      [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)
    ) {
      height = be16(b, i + 5)
      width = be16(b, i + 7)
    }
    // APP1 (Exif, XMP), APP12, APP13 (IPTC) and comments go. APP0, APP2 (colour profile) and APP14 stay.
    if (![0xe1, 0xec, 0xed, 0xfe].includes(marker) && !(marker >= 0xe3 && marker <= 0xeb))
      keep.push(b.subarray(i, i + 2 + len))
    i += 2 + len
  }
  return width && height ? { format: 'jpeg', width, height, data: Buffer.concat(keep) } : null
}
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
function png(b) {
  if (b.length < 33 || !b.subarray(0, 8).equals(PNG) || b.toString('latin1', 12, 16) !== 'IHDR')
    return null
  const keep = [b.subarray(0, 8)]
  let i = 8,
    end = false
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i),
      type = b.toString('latin1', i + 4, i + 8)
    if (i + 12 + len > b.length) return null
    if (!['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(type)) keep.push(b.subarray(i, i + 12 + len))
    i += 12 + len
    if (type === 'IEND') {
      end = true
      break
    }
  }
  return end
    ? { format: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20), data: Buffer.concat(keep) }
    : null
}
function gif(b) {
  const head = b.toString('latin1', 0, 6)
  if (head !== 'GIF87a' && head !== 'GIF89a') return null
  return { format: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8), data: b }
}
function webp(b) {
  if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP')
    return null
  const keep = []
  let i = 12,
    width = 0,
    height = 0,
    vp8x = -1
  while (i + 8 <= b.length) {
    const type = b.toString('latin1', i, i + 4),
      len = b.readUInt32LE(i + 4),
      size = 8 + len + (len & 1)
    if (i + 8 + len > b.length) return null
    if (type === 'VP8X') {
      width = 1 + b.readUIntLE(i + 12, 3)
      height = 1 + b.readUIntLE(i + 15, 3)
    } else if (type === 'VP8 ' && !width) {
      width = b.readUInt16LE(i + 14) & 0x3fff
      height = b.readUInt16LE(i + 16) & 0x3fff
    } else if (type === 'VP8L' && !width) {
      const bits = b.readUInt32LE(i + 9)
      width = (bits & 0x3fff) + 1
      height = ((bits >> 14) & 0x3fff) + 1
    }
    if (type !== 'EXIF' && type !== 'XMP ') {
      if (type === 'VP8X') vp8x = keep.reduce((n, c) => n + c.length, 12)
      keep.push(b.subarray(i, Math.min(i + size, b.length)))
    }
    i += size
  }
  if (!width || !height) return null
  const body = Buffer.concat([Buffer.from('RIFF0000WEBP', 'latin1'), ...keep])
  body.writeUInt32LE(body.length - 8, 4)
  if (vp8x >= 0) body[vp8x + 8] &= ~0x0c // clear the EXIF and XMP flags
  return { format: 'webp', width, height, data: body }
}
export function inspect(data) {
  const b = Buffer.from(data)
  try {
    return jpeg(b) || png(b) || gif(b) || webp(b)
  } catch {
    return null
  }
}
