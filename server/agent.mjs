// Public, dependency-free terminal helper. No browser cookies or arbitrary target URLs.
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync, renameSync, lstatSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
const origin = '{{origin}}'
const root = join(homedir(), '.owq')
const file = join(root, createHash('sha256').update(origin).digest('hex'))
const windows = process.platform === 'win32'
class CredentialError extends Error {}
function protect(value, decode) {
  if (!windows) return value
  // The calling terminal may export a PowerShell 7 module path to Windows PowerShell.
  const setup =
    '$ErrorActionPreference="Stop"; Import-Module ($PSHOME + "/Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1"); '
  const operation = decode
    ? '$s=ConvertTo-SecureString ([Console]::In.ReadToEnd());[System.Net.NetworkCredential]::new("",$s).Password'
    : 'ConvertFrom-SecureString (ConvertTo-SecureString ([Console]::In.ReadToEnd()) -AsPlainText -Force)'
  try {
    const result = execFileSync(
      join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', setup + operation],
      {
        input: value,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 15000,
      },
    ).trim()
    if (!result) throw Error()
    return result
  } catch {
    // Never forward PowerShell output or treat a missing executable as a missing credential.
    throw new CredentialError(
      decode
        ? 'Windows 凭据解密失败，请使用原 Windows 账户并检查系统 PowerShell 安全模块。'
        : 'Windows 凭据加密失败，请检查系统 PowerShell 安全模块。未保存明文。',
    )
  }
}
function save(state) {
  const tmp = file + '.' + randomUUID()
  writeFileSync(tmp, protect(JSON.stringify(state), false), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, file)
}
function load() {
  mkdirSync(root, { mode: 0o700, recursive: true })
  const dir = lstatSync(root)
  if (!dir.isDirectory() || (!windows && (dir.uid !== process.getuid() || dir.mode & 0o077)))
    throw Error()
  try {
    const stat = lstatSync(file)
    if (!stat.isFile() || (!windows && (stat.uid !== process.getuid() || stat.mode & 0o077)))
      throw Error()
    return JSON.parse(protect(readFileSync(file, 'utf8'), true))
  } catch (e) {
    if (e.code === 'ENOENT') return {}
    throw e
  }
}
async function call(path, data, secret, key) {
  const headers = { 'Content-Type': 'application/json', 'X-OWQ': '1' }
  if (secret) headers.Authorization = 'Bearer ' + secret
  if (key) headers['Idempotency-Key'] = key
  const r = await fetch(origin + '/api/' + path, {
    method: data ? 'POST' : 'GET',
    body: JSON.stringify(data),
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  const result = await r.json()
  if (!r.ok && !['authorization_pending', 'slow_down'].includes(result.error)) {
    if (r.status === 401 || ['expired_token', 'access_denied'].includes(result.error)) save({})
    console.error(r.status, result.error)
    process.exitCode = 1
    return null
  }
  return result
}
async function main() {
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    !(url.protocol === 'https:' || ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
  )
    throw Error()
  const [path = 'pair', arg] = process.argv.slice(2)
  const state = load()
  if (path === 'pair') {
    if (state.secret) return (await call('me/tasks', undefined, state.secret)) && { connected: true }
    if (state.expires > Date.now()) return { code: state.code, url: state.url }
    const d = await call('device/start', { name: arg || 'Agent' })
    if (!d) return
    const expires = Date.now() + d.expires_in * 1000
    save({
      device: d.device_code,
      code: d.user_code,
      url: d.verification_uri_complete,
      expires,
      next: Date.now() + d.interval * 1000,
    })
    return { code: d.user_code, url: d.verification_uri_complete }
  }
  if (path === 'poll' && state.secret) return { connected: true }
  if (path === 'poll' && state.device) {
    while (Date.now() < state.expires) {
      await wait(Math.max(0, state.next - Date.now()))
      const d = await call('device/poll', { device_code: state.device })
      if (!d) return
      if (d.access_token) {
        save({ secret: d.access_token })
        return { connected: true }
      }
      state.next = Date.now() + d.interval * 1000
      save(state)
    }
    save({})
    return { error: 'expired_token' }
  }
  if (!state.secret) return { error: 'pair first' }
  if (/^(tasks|me\/tasks)(\?[^#]*)?$|^posts\/\d+$/.test(path)) return call(path, undefined, state.secret)
  if (!/^posts\/\d+\/(claim|release|comment|draft)$/.test(path)) throw Error()
  if (!arg || !/^[\w.-]{8,100}$/.test(arg)) throw Error()
  const data = /\/(claim|release)$/.test(path) ? {} : JSON.parse(readFileSync(0, 'utf8'))
  return call(path, data, state.secret, arg)
}
try {
  const result = await main()
  if (result) console.log(JSON.stringify(result))
} catch (error) {
  console.error(
    error instanceof CredentialError
      ? error.message
      : '请检查站点、网络、参数和本机私有凭据存储。请勿输出凭据文件。',
  )
  process.exitCode = 1
}
