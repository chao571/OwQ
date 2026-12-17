import https from 'node:https'
import { check } from './common.js'
import { describe } from './resources.js'
import { publicAddress } from './updates.js'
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
    return new Promise((resolve, reject) => {
      const req = https.request(
        url,
        {
          agent: false,
          autoSelectFamily: false,
          lookup: (_, opts, done) => done(null, address, family),
          signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; OwQ/1.0; LinkPreview)',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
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
            const bytes = Buffer.concat(chunks)
            const encoding = /charset\s*=\s*["']?gb/i.test(
              (res.headers['content-type'] || '') + bytes.subarray(0, 1024).toString(),
            )
              ? 'gb18030'
              : 'utf-8'
            resolve({ text: new TextDecoder(encoding).decode(bytes) })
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
