import { drive } from '../shared/share.js'
import { z } from 'zod'
import { isIP } from 'node:net'
import { check } from './common.js'

// No remote fetches, unfurling or redirects. Reject IP literals (including
// WHATWG-normalized integer/hex IPs), local suffixes and DNS wildcard gateways.
export function describe(value) {
  const raw = typeof value === 'string' ? { url: value } : value
  const url = raw.url.trim()
  check(
    /^https:\/\/[^/\s\\@]+(?:[/?#]|$)/i.test(url) && !/[<>"\s\\\u0000-\u001f\u007f]/u.test(url),
    '仅允许公开 HTTPS 链接',
  )
  let u
  try {
    u = new URL(url)
  } catch {
    check(false, '链接格式错误')
  }
  const h = u.hostname
  check(
    !u.username &&
      !u.password &&
      !u.port &&
      !isIP(h) &&
      h.length < 254 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]+$/.test(h) &&
      !/(^|\.)(localhost|local|internal|localdomain|homelab|svc|cluster|private|intranet|lan|home|corp|arpa|onion|test|invalid|nip\.io|sslip\.io|localtest\.me|lvh\.me|xip\.io)$/.test(
        h,
      ),
    '禁止内网地址和非公开主机',
  )
  const kind =
    /^(github\.com|www\.github\.com|gist\.github\.com|raw\.githubusercontent\.com|gist\.githubusercontent\.com)$/.test(
      h,
    )
      ? 'github'
      : drive(h) ||
          /(^|\.)(drive\.google\.com|docs\.google\.com|dropbox\.com|pan\.baidu\.com|pan\.quark\.cn|aliyundrive\.com|alipan\.com|1drv\.ms|onedrive\.live\.com|mega\.nz|lanzou[a-z]?\.com|cloud\.189\.cn|123pan\.com|pan\.xunlei\.com|weiyun\.com|sharepoint\.com)$/.test(
            h,
          )
        ? 'drive'
        : 'web'
  return {
    url: u.href,
    kind,
    access_code: raw.access_code || '',
    note: raw.note || '',
  }
}
const item = z.object({
  url: z.string().trim().min(1).max(2048),
  note: z.string().trim().max(160).optional(),
  access_code: z.string().trim().max(80).optional(),
})
export const links = z
  .array(item)
  .max(8)
  .default([])
  .transform((xs) => xs.map(describe))
// A submission is a description plus links to the files: a GitHub repository (or gist) or a
// cloud-drive share. Nothing is uploaded to OwQ. Links written only in the text count too.
export const deliveryRule =
  '成果只收说明 + GitHub 公开仓库或网盘链接，不上传文件 / A submission is a description plus GitHub or cloud-drive links'
export function deliverable(list, body = '', pr = null) {
  const out = [...list]
  if (!out.length)
    for (const m of body.matchAll(/https:\/\/[^\s<>"'()\[\]，。；、【】]+/gi)) {
      try {
        const item = describe(m[0].replace(/[.,;:!?）]+$/, ''))
        if (item.kind !== 'web' && !out.some((x) => x.url === item.url)) out.push(item)
      } catch {
        /* Not a usable link. */
      }
      if (out.length >= 8) break
    }
  check(
    out.every((x) => x.kind !== 'web'),
    deliveryRule,
  )
  check(out.length || pr, deliveryRule)
  return out
}
export function resources(row) {
  const out = new Map()
  for (const value of [row.link, ...JSON.parse(row.links || '[]')].filter(Boolean)) {
    try {
      const link = describe(value)
      out.set(link.url, link)
    } catch {
      /* Skip unsafe legacy URLs. */
    }
  }
  return [...out.values()]
}
