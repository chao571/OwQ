import { scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { env, check, hash, token, equal } from './common.js'
import { one, run, atomic, activeSession } from './store.js'
const demo = env.DEMO === '1',
  secure = env.ORIGIN?.startsWith('https://') || false,
  preview = demo && env.CLOUD_PREVIEW === '1'
const cookieOptions = preview
  ? { path: '/', secure: true, sameSite: 'none', partitioned: true }
  : { path: '/', secure, sameSite: 'lax' }
const sessionName = secure ? '__Host-owq' : 'owq'
export function session(req, res, next) {
  const id = req.headers.cookie
    ?.split('; ')
    .find((s) => s.startsWith(sessionName + '='))
    ?.split('=')[1]
  req.sid = hash(id || '')
  req.uid = one('select user from sessions where id=? and expires>?', req.sid, Date.now())?.user || 0
  next()
}
export function signIn(req, res, uid) {
  const sid = token(),
    maxAge = 14 * 86400000
  run('delete from sessions where id=? or expires<=?', req.sid, Date.now())
  run(
    'delete from sessions where id in (select id from sessions where user=? order by expires desc limit -1 offset 19)',
    uid,
  )
  run('insert into sessions(id,user,expires) values(?,?,?)', hash(sid), uid, Date.now() + maxAge)
  res.cookie(sessionName, sid, { maxAge, httpOnly: true, ...cookieOptions })
}
export function auth(app, limit) {
  app.post('/api/security/password', limit(6, 300000), async (req, res) => {
    const { old, next } = z
      .object({ old: z.string().max(128), next: z.string().min(8).max(128) })
      .parse(req.body)
    const { password } = one('select password from users where id=?', req.uid)
    check(password, 'Temporary account', 403)
    const [salt, key] = password.split(':')
    check(equal(await derive(old, salt), key), 'Incorrect password / 原密码不正确', 403)
    const fresh = token(),
      encoded = fresh + ':' + (await derive(next, fresh))
    atomic(() => {
      check(
        activeSession(req) &&
          run(
            'update users set password=?,recovery=null,challenge=null where id=? and password=?',
            encoded,
            req.uid,
            password,
          ).changes,
        'Conflict',
        409,
      )
      run('delete from sessions where user=? and id!=?', req.uid, req.sid)
    })
    res.json({ ok: true })
  })
  app.post('/api/security/sessions', (req, res) => {
    run('delete from sessions where user=? and id!=?', req.uid, req.sid)
    res.json({ ok: true })
  })
  const username = z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N}_-]{2,30}$/u)
  let hashing = 0
  async function derive(pass, salt) {
    check(hashing < 4, 'Try again later', 429)
    hashing++
    try {
      return (await promisify(scrypt)(pass, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })).toString(
        'hex',
      )
    } finally {
      hashing--
    }
  }
  app.post('/api/security/recovery', limit(5, 300000), async (req, res) => {
    const password = z.string().max(128).parse(req.body.password)
    const row = one('select password from users where id=?', req.uid)
    check(row?.password, 'Temporary account', 403)
    const [salt, key] = row.password.split(':')
    check(equal(await derive(password, salt), key), 'Incorrect password', 403)
    const code = token()
    check(
      activeSession(req) &&
        run('update users set recovery=? where id=? and password=?', hash(code), req.uid, row.password)
          .changes,
      'Conflict',
      409,
    )
    res.json({ code })
  })
  app.post('/api/auth/recover', limit(6, 300000), async (req, res) => {
    const { name, code, next } = z
      .object({
        name: username,
        code: z.string().regex(/^[a-f0-9]{48}$/),
        next: z.string().min(8).max(128),
      })
      .parse(req.body)
    const salt = token(),
      encoded = salt + ':' + (await derive(next, salt))
    atomic(() => {
      const row = one('select id,recovery from users where name=?', name)
      check(equal(hash(code), row?.recovery), 'Invalid recovery credentials', 401)
      run(
        'update users set recovery=null,password=?,wallet=null,challenge=null,secret=null,github=null,login=null where id=?',
        encoded,
        row.id,
      )
      run('delete from sessions where user=?', row.id)
    })
    res.json({ ok: true })
  })
  app.post('/api/auth/:action', limit(20, 300000), async (req, res) => {
    const a = req.params.action
    check(
      ['demo', 'login', 'logout', 'register'].includes(a) && (a !== 'demo' || demo),
      'Unknown action',
      404,
    )
    let uid
    if (a === 'logout') {
      run('delete from sessions where id=?', req.sid)
      res.clearCookie(sessionName, cookieOptions)
      return res.json({})
    }
    if (a === 'demo' && demo) {
      check(!req.uid)
      uid = run(
        'insert into users(name,avatar) values(?,15)',
        'Mika_' + token().slice(0, 7),
      ).lastInsertRowid
    } else {
      const { name, password } = z
        .object({ name: username, password: z.string().min(8).max(128) })
        .parse(req.body)
      const existing = one('select * from users where name=?', name)
      if (a === 'register') {
        const salt = token(),
          encoded = salt + ':' + (await derive(password, salt))
        uid = atomic(() => {
          check(!one('select id from users where name=?', name), 'Name taken / 用户名已使用', 409)
          return run('insert into users(name,password) values(?,?)', name, encoded).lastInsertRowid
        })
      } else {
        const [salt, key] = existing?.password?.split(':') || [token(), '']
        check(
          equal(await derive(password, salt), key) &&
            existing?.password &&
            one('select 1 from users where id=? and password=?', existing.id, existing.password),
          'Invalid credentials / 用户名或密码错误',
          401,
        )
        uid = existing.id
      }
    }
    signIn(req, res, uid)
    res.json({ id: uid })
  })
}
