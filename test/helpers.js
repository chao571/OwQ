import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
export async function start(port, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'owq-test-'))
  const env = {
    PATH: process.env.PATH,
    DATA_DIR: dir,
    XDG_CACHE_HOME: dir,
    PORT: port,
    // Newcomer payout holds are tested on their own; elsewhere pay out at settlement.
    NEWCOMER_MS: '0',
    // Most tests post several requests; the starter grant itself is tested in credits.test.js.
    CREDIT_START: '20',
    ...options,
  }
  const url = 'http://127.0.0.1:' + port
  const children = ['web'].map((name) =>
    spawn(
      process.execPath,
      [
        ...(env.NODE_OPTIONS ? [] : ['--import', './test/services.js']),
        // npm run test:durable runs the app on the Cloudflare database adapter.
        ...(process.env.OWQ_DURABLE === '1' ? ['--import', './test/durable-sqlite.js'] : []),
        'server/' + name + '.js',
      ],
      {
        env,
        stdio: 'inherit',
      },
    ),
  )
  const stop = async () => {
    await Promise.all(
      children.map(async (child) => {
        if (child.exitCode === null) {
          const done = once(child, 'exit')
          child.kill()
          await done
        }
      }),
    )
    rmSync(dir, { recursive: true, force: true })
  }
  for (let i = 0; i < 80; i++) {
    if (children.some((c) => c.exitCode !== null)) break
    try {
      await fetch(url + '/health')
      return { stop, url, env }
    } catch {
      await sleep(80)
    }
  }
  await stop()
  throw Error('startup failed')
}
export function client(app) {
  let cookie = ''
  async function request(path, body, headers = {}) {
    const options = { headers: { cookie, ...headers }, redirect: 'manual' }
    if (body !== undefined) {
      if (path === 'posts' || path.endsWith('/relay'))
        options.headers['Idempotency-Key'] ??= randomBytes(12).toString('hex')
      options.method = 'POST'
      options.headers['X-OWQ'] = '1'
      if (body instanceof FormData) options.body = body
      else {
        options.headers['Content-Type'] = 'application/json'
        options.body = JSON.stringify(body)
      }
    }
    const r = await fetch(app.url + '/api/' + path, options)
    for (const header of r.headers.getSetCookie()) cookie = header.split(';')[0]
    return r
  }
  async function call(path, body, status = 200, headers) {
    const r = await request(path, body, headers)
    if (r.status !== status)
      throw Error(
        path + ' expected ' + status + ' got ' + r.status + ' ' + (await r.text()).slice(0, 150),
      )
    return r.json()
  }
  return Object.assign(call, { request })
}
