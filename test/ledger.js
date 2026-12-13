import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
export async function ledger(port, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'owq-test-'))
  const env = {
    PATH: process.env.PATH,
    PAY_MODE: 'sandbox',
    PAY_SECRET: randomBytes(32).toString('hex'),
    DATA_DIR: dir,
    XDG_CACHE_HOME: dir,
    PORT: port,
    PAY_PORT: port + 1,
    PAY_URL: 'http://127.0.0.1:' + (port + 1),
    ...options,
  }
  const url = 'http://127.0.0.1:' + port
  env.PAY_NOTIFY_URL = url
  const children = ['payments', 'web'].map((name) =>
    spawn(process.execPath, ['--import', './test/provider.js', 'server/' + name + '.js'], {
      env,
      stdio: 'inherit',
    }),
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
      await Promise.all([fetch(url + '/health'), fetch(env.PAY_URL + '/health')])
      return { stop, url, env }
    } catch {
      await sleep(80)
    }
  }
  await stop()
  throw Error('startup failed')
}
