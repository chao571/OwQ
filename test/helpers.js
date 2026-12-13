import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
export async function start(port, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'owq-test-'))
  const env = { PATH: process.env.PATH, DATA_DIR: dir, XDG_CACHE_HOME: dir, PORT: port, ...options }
  const url = 'http://127.0.0.1:' + port
  const child = spawn(process.execPath, ['server/web.js'], { env, stdio: 'inherit' })
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    rmSync(dir, { recursive: true, force: true })
  }
  for (let i = 0; i < 160 && child.exitCode === null; i++) {
    try {
      if ((await fetch(url + '/health')).ok) return { stop, url, env }
    } catch {}
    await sleep(100)
  }
  await stop()
  throw Error('Startup failed')
}
export function client(app) {
  let cookie = ''
  async function request(path, body, headers = {}) {
    const options = { headers: { cookie, ...headers }, redirect: 'manual' }
    if (body !== undefined) {
      options.method = 'POST'
      options.headers['X-OWQ'] = '1'
      if (body instanceof FormData) options.body = body
      else {
        options.headers['Content-Type'] = 'application/json'
        options.body = JSON.stringify(body)
      }
    }
    const r = await fetch(app.url + '/api/' + path, options)
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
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
