import https from 'node:https'
import { check } from './common.js'
import { describe } from './resources.js'
import { publicAddress } from './updates.js'
import { platform } from './platform.js'
const headersBase = {
  'User-Agent': 'Mozilla/5.0 (compatible; OwQ/1.0; LinkPreview)',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
}
function decode(bytes, type) {
  const gb = /charset\s*=\s*["']?gb/i.test(type + bytes.subarray(0, 1024).toString())
  try {
    return new TextDecoder(gb ? 'gb18030' : 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}
export function publicReader() {
  const signal = AbortSignal.timeout(4000)
  let remaining = 1048576
  return async function read(raw, headers = {}) {
    const url = new URL(describe(raw).url)
    url.hash = ''
    signal.throwIfAborted()
    const { address, family } = await Promise.race([
      publicAddress(url),
      new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
      ),
    ])
    signal.throwIfAborted()
    if (platform) {
      const res = await fetch(url, {
        redirect: 'manual',
        signal,
        headers: { ...headersBase, ...headers },
      })
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location')) {
        await res.body?.cancel()
        return { redirect: describe(new URL(res.headers.get('location'), url).href).url }
      }
      if (res.status !== 200) {
        await res.body?.cancel()
        return {}
      }
      check(!(Number(res.headers.get('content-length')) > remaining), 'Card too large', 413)
      const chunks = []
      const reader = res.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        remaining -= value.length
        if (remaining < 0) {
          await reader.cancel()
          check(false, 'Card too large', 413)
        }
        chunks.push(value)
      }
      return {
        text: decode(Buffer.concat(chunks), res.headers.get('content-type') || ''),
        framable: framable(res.headers.get('x-frame-options'), res.headers.get('content-security-policy')),
      }
    }
    return new Promise((resolve, reject) => {
      const req = https.request(
        url,
        {
          agent: false,
          autoSelectFamily: false,
          lookup: (_, opts, done) => done(null, address, family),
          signal,
          headers: {
            ...headersBase,
            'Accept-Encoding': 'identity',
            ...headers,
          },
        },
        async (res) => {
          try {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
              const dest = new URL(Buffer.from(res.headers.location, 'latin1').toString(), url)
              return resolve({ redirect: describe(dest.href).url })
            }
            if (res.statusCode !== 200) return resolve({})
            check(!(Number(res.headers['content-length']) > remaining), 'Card too large', 413)
            const chunks = []
            for await (const chunk of res) {
              remaining -= chunk.length
              check(remaining >= 0, 'Card too large', 413)
              chunks.push(chunk)
            }
            resolve({
              text: decode(Buffer.concat(chunks), res.headers['content-type'] || ''),
              framable: framable(res.headers['x-frame-options'], res.headers['content-security-policy']),
            })
          } catch (err) {
            reject(err)
          } finally {
            res.destroy()
          }
        },
      )
      req.on('error', reject)
      req.end()
    })
  }
}

// Whether another site may show the page in a frame: no X-Frame-Options, and frame-ancestors (if any) allows any https site.
function framable(xfo, csp) {
  if (xfo) return false
  const ancestors = /frame-ancestors([^;]*)/i.exec(csp || '')
  return !ancestors || /(^|\s)(\*|https:)(\s|$)/.test(ancestors[1])
}
