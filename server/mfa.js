// Two-step sign-in for admins with an authenticator app (Google Authenticator and the like).
// Admin pages and actions need a session that passed a code. An admin without a code set up
// is sent to set one up first. ADMIN_MFA_RESET (see DEPLOY-cloudflare.md) clears it if the
// phone is lost.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { one, run, atomic } from './store.js'
import { check, env, hash } from './common.js'
import { githubKey as key } from './oauth-providers.js'
import { isAdmin, log } from './admin.js'
import { newSecret, verify, uri } from './totp.js'

function seal(text) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
function open(sealed) {
  try {
    const bytes = Buffer.from(sealed, 'base64')
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    decipher.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()
  } catch {
    return null
  }
}

const state = (user) => one('select name,totp,totp_on,totp_step from users where id=?', user)
export const mfaEnabled = (user) => !!state(user)?.totp_on
export const sessionVerified = (sid) => !!sid && !!one('select mfa from sessions where id=?', sid)?.mfa

// Checks a code for an account with two-step sign-in on and uses it up. Runs inside atomic().
export function useCode(user, code) {
  const row = state(user)
  if (!row?.totp_on) return false
  const step = verify(open(row.totp), code, row.totp_step)
  if (!step) return false
  run('update users set totp_step=? where id=?', step, user)
  return true
}

const markSession = (sid) => run('update sessions set mfa=1 where id=?', sid)

// Express middleware for every admin route.
export function adminOnly(req, res, next) {
  check(isAdmin(req.uid), 'Not found', 404)
  check(mfaEnabled(req.uid), '请先设置两步验证 / Set up two-step sign-in first', 403)
  check(sessionVerified(req.sid), '请输入验证码 / Enter your authenticator code', 403)
  next()
}

// ADMIN_MFA_RESET="name" (any text after the name makes a new request) clears that admin's
// authenticator once, so they can set it up again after losing the phone.
export function resetFromEnv() {
  const value = (env.ADMIN_MFA_RESET || '').trim()
  if (!value) return null
  const key = 'mfa-reset:' + hash(value)
  if (one('select 1 from meta where key=?', key)) return null
  const name = value.split(/\s+/)[0]
  const user = one('select id from users where name=? and admin=1', name)
  run('insert or replace into meta(key,value) values(?,?)', key, String(Date.now()))
  if (!user) {
    console.warn('ADMIN_MFA_RESET: 找不到管理员 ' + name)
    return null
  }
  run('update users set totp=null,totp_on=0,totp_step=0 where id=?', user.id)
  run('update sessions set mfa=0 where user=?', user.id)
  log(null, 'mfa-reset', user.id)
  console.log('已清除管理员 ' + name + ' 的两步验证，请重新设置')
  return user.id
}

const code = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
})

export function mfaRoutes(app, limit) {
  const admin = (req) => check(isAdmin(req.uid), 'Not found', 404)
  app.get('/api/admin/mfa', (req, res) => {
    admin(req)
    res.json({ enabled: mfaEnabled(req.uid), verified: sessionVerified(req.sid) })
  })
  // A new secret for the app. Changing an active one needs a verified session.
  app.post('/api/admin/mfa/setup', limit(10), (req, res) => {
    admin(req)
    const secret = newSecret()
    const name = atomic(() => {
      check(
        !mfaEnabled(req.uid) || sessionVerified(req.sid),
        '请先输入当前验证码 / Enter your current code first',
        403,
      )
      const row = state(req.uid)
      run('update users set totp=?,totp_on=0,totp_step=0 where id=?', seal(secret), req.uid)
      run('update sessions set mfa=0 where user=?', req.uid)
      return row.name
    })
    res.set('Cache-Control', 'no-store').json({ uri: uri(secret, name), secret })
  })
  // Confirms the app shows the right codes, then turns two-step sign-in on.
  app.post('/api/admin/mfa/enable', limit(10, 300000), (req, res) => {
    admin(req)
    const given = code.parse(req.body).code
    atomic(() => {
      const row = state(req.uid)
      check(row.totp && !row.totp_on, '请先扫码 / Scan the code first', 409)
      const step = verify(open(row.totp), given, 0)
      check(step, '验证码不对，请看手机上最新的 6 位数 / Wrong code', 401)
      run('update users set totp_on=1,totp_step=? where id=?', step, req.uid)
      markSession(req.sid)
      log(req.uid, 'mfa-on', req.uid)
    })
    res.json({ enabled: true, verified: true })
  })
  app.post('/api/admin/mfa/verify', limit(10, 300000), (req, res) => {
    admin(req)
    const given = code.parse(req.body).code
    atomic(() => {
      check(useCode(req.uid, given), '验证码不对或已用过 / Wrong or used code', 401)
      markSession(req.sid)
    })
    res.json({ enabled: true, verified: true })
  })
}
