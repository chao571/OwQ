// Set by cloudflare/worker.js inside the Durable Object. Plain Node leaves it null.
export const platform = globalThis.__owqPlatform || null

const jobs = []
// Node keeps timers running. A Durable Object only runs while it handles a request or an alarm,
// so its jobs run from tick(), which the worker calls on requests and on a recurring alarm.
export function every(ms, fn) {
  if (!platform) return void setInterval(fn, ms).unref()
  jobs.push({ ms, fn, last: 0 })
}
export async function tick() {
  const now = Date.now()
  for (const job of jobs) {
    if (now - job.last < job.ms) continue
    job.last = now
    try {
      await job.fn()
    } catch (e) {
      console.warn('Job deferred', e?.message || e)
    }
  }
}
// A fresh isolate loses job.last. Keep the hourly schedule across hibernation,
// and check it only on alarms, never on the user request path.
const maintenance = []
export function hourly(fn) {
  if (!platform) return every(3600000, fn)
  maintenance.push(fn)
}
async function maintain() {
  const now = Date.now()
  const key = 'maintenance:next'
  if ((await platform.storage.get(key)) > now) return
  for (const fn of maintenance) {
    try {
      await fn()
    } catch (e) {
      console.warn('Maintenance deferred', e?.message || e)
    }
  }
  await platform.storage.put(key, now + 3600000)
}
if (platform) Object.assign(platform, { tick, maintain })

// Built files: dist/ on disk under Node, the static assets binding on Cloudflare.
export async function asset(path, type = 'text') {
  if (platform) {
    const r = await platform.assets.fetch(new Request('https://assets.local/' + path))
    if (!r.ok) throw Object.assign(new Error('Missing asset ' + path), { codeHTTP: 404 })
    return type === 'text' ? r.text() : Buffer.from(await r.arrayBuffer())
  }
  const { readFile } = await import('node:fs/promises')
  return readFile('dist/' + path, type === 'text' ? 'utf8' : undefined)
}
