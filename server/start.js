// One-command local demo. Deployment runs the two services independently.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { build } from 'vite'
await build()
const env = {
  ...process.env,
  PAY_MODE: 'sandbox',
  PAY_HOST: '127.0.0.1',
  PAY_NOTIFY_URL: 'http://127.0.0.1:' + (process.env.PORT || 3000),
  DEMO: '1',
  PAY_SECRET: randomBytes(32).toString('hex'),
  HOST: process.env.HOST || '127.0.0.1',
  PAY_URL: 'http://127.0.0.1:' + (process.env.PAY_PORT || 3901),
}
let children = []
function end(code) {
  for (const c of children) c.kill()
  process.exit(code)
}
for (const service of ['payments', 'web']) {
  const childEnv = { ...env }
  for (const key of Object.keys(childEnv))
    if (
      key.startsWith('SHK_') ||
      (service === 'payments' && /^(GH_|AI_|DECISION_|CF_|R2_|SMTP_|S3_)/.test(key))
    )
      delete childEnv[key]
  const c = spawn(process.execPath, ['server/' + service + '.js'], { env: childEnv, stdio: 'inherit' })
  children.push(c)
  c.on('exit', (code) => end(code || 0))
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => end(0))
