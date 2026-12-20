// Packs public/skill/owq into dist/skill/owq.zip so users can hand the Skill to their AI.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join, relative, sep, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateRawSync, crc32 } from 'node:zlib'

export function zip(entries) {
  const locals = [],
    central = []
  let offset = 0
  // Fixed timestamp keeps the archive identical between builds.
  const time = 0,
    date = ((2026 - 1980) << 9) | (1 << 5) | 1
  for (const [name, data] of entries) {
    const packed = deflateRawSync(data)
    const crc = crc32(data)
    const nameBytes = Buffer.from(name, 'utf8')
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0x0800, 6)
    head.writeUInt16LE(8, 8)
    head.writeUInt16LE(time, 10)
    head.writeUInt16LE(date, 12)
    head.writeUInt32LE(crc, 14)
    head.writeUInt32LE(packed.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(nameBytes.length, 26)
    locals.push(head, nameBytes, packed)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0)
    dir.writeUInt16LE(0x0314, 4)
    dir.writeUInt16LE(20, 6)
    dir.writeUInt16LE(0x0800, 8)
    dir.writeUInt16LE(8, 10)
    dir.writeUInt16LE(time, 12)
    dir.writeUInt16LE(date, 14)
    dir.writeUInt32LE(crc, 16)
    dir.writeUInt32LE(packed.length, 20)
    dir.writeUInt32LE(data.length, 24)
    dir.writeUInt16LE(nameBytes.length, 28)
    dir.writeUInt32LE((0o100644 << 16) >>> 0, 38)
    dir.writeUInt32LE(offset, 42)
    central.push(dir, nameBytes)
    offset += head.length + nameBytes.length + packed.length
  }
  const size = central.reduce((n, b) => n + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...central, end])
}
export function files(dir, root = dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory()
        ? files(path, root)
        : [['owq/' + relative(root, path).split(sep).join('/'), readFileSync(path)]]
    })
}
export const pack = () => zip(files('public/skill/owq'))
if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  mkdirSync('dist/skill', { recursive: true })
  writeFileSync('dist/skill/owq.zip', pack())
  console.log('dist/skill/owq.zip written')
}
