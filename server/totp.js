// Time-based one-time codes (RFC 6238, the format Google Authenticator uses): SHA-1, 6 digits, 30 s.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const STEP = 30000

export function base32(bytes) {
  let bits = 0,
    value = 0,
    out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31]
  return out
}

export function unbase32(text) {
  let bits = 0,
    value = 0
  const out = []
  for (const char of text.toUpperCase().replace(/[\s=]/g, '')) {
    const i = alphabet.indexOf(char)
    if (i < 0) throw new Error('Invalid base32')
    value = (value << 5) | i
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export const newSecret = () => base32(randomBytes(20))

export function codeAt(secret, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', unbase32(secret)).update(counter).digest()
  const offset = mac[mac.length - 1] & 15
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 1000000
  return String(n).padStart(6, '0')
}

// The step a code belongs to, or 0. One step of clock drift either way is accepted, and a step
// at or before `last` is refused so a code cannot be used twice.
export function verify(secret, code, last = 0, now = Date.now()) {
  const given = String(code || '').replace(/\s/g, '')
  if (!/^\d{6}$/.test(given) || !secret) return 0
  const current = Math.floor(now / STEP)
  for (const step of [current, current - 1, current + 1]) {
    if (step <= last) continue
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(given))) return step
  }
  return 0
}

export const uri = (secret, account, issuer = 'OwQ') =>
  'otpauth://totp/' +
  encodeURIComponent(issuer + ':' + account) +
  '?secret=' +
  secret +
  '&issuer=' +
  encodeURIComponent(issuer) +
  '&algorithm=SHA1&digits=6&period=30'
