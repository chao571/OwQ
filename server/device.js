import { z } from 'zod'
import { readFileSync } from 'node:fs'
import { hash, token, check } from './common.js'
import { one, run, atomic, activeSession } from './store.js'

const code = z.string().regex(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
const name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\p{L}\p{N} ._-]+$/u)
  .default('Agent')
const lifetime = 600,
  interval = 5

// Called inside a writer transaction for both manual and paired credentials.
function issue(user, name) {
  check(one('select count(*) n from agent_tokens where user=?', user).n < 10, '最多 10 个 Token', 409)
  const secret = 'owq_' + token()
  const id = run(
    'insert into agent_tokens(user,name,digest,created) values(?,?,?,?)',
    user,
    name,
    hash(secret),
    Date.now(),
  ).lastInsertRowid
  return { id, name, token: secret }
}

export function devices(app, limit, origin) {
  const guide = readFileSync(new URL('./agent.md', import.meta.url), 'utf8').replaceAll(
    '{{origin}}',
    origin,
  )
  const helper = readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8').replace(
    "'{{origin}}'",
    JSON.stringify(new URL(origin).origin),
  )
  app.get('/agent.mjs', (_, res) => res.type('text/plain').send(helper))
  app.get('/agent.md', (_, res) =>
    res.set('Content-Security-Policy', "default-src 'none'; sandbox").type('text/markdown').send(guide),
  )
  app.post('/api/tokens', limit(12), (req, res) => {
    res.json(atomic(() => issue(req.uid, name.parse(req.body.name))))
  })
  app.post('/api/device/start', limit(8, 300000), (req, res) => {
    const label = name.parse(req.body.name)
    const device_code = token(),
      user_code = token()
        .slice(0, 8)
        .toUpperCase()
        .replace(/^(.{4})/, '$1-')
    const now = Date.now()
    run('delete from devices where expires<=?', now)
    run(
      'insert into devices(digest,code,name,expires,next,interval) values(?,?,?,?,?,?)',
      hash(device_code),
      hash(user_code),
      label,
      now + lifetime * 1000,
      now + interval * 1000,
      interval,
    )
    res.json({
      device_code,
      user_code,
      verification_uri_complete: origin + '/account?pair=' + user_code,
      expires_in: lifetime,
      interval,
    })
  })
  app.get('/api/device/:code', limit(30), (req, res) => {
    check(req.uid, 'Sign in', 401)
    const row = one(
      'select name,expires from devices where code=? and expires>? and user is null and denied=0',
      hash(code.parse(req.params.code)),
      Date.now(),
    )
    check(row, '配对已处理或已失效', 404)
    res.json(row)
  })
  app.post('/api/device/decision', limit(12), (req, res) => {
    const input = z.strictObject({ code, approve: z.boolean() }).parse(req.body)
    atomic(() => {
      check(activeSession(req), 'Sign in', 401)
      check(
        run(
          'update devices set user=?,session=?,denied=? where code=? and expires>? and user is null and denied=0',
          req.uid,
          req.sid,
          +!input.approve,
          hash(input.code),
          Date.now(),
        ).changes,
        '配对已处理或已失效',
        409,
      )
    })
    res.json({ ok: true })
  })
  app.post('/api/device/poll', limit(90), (req, res) => {
    const digest = hash(
      z
        .string()
        .regex(/^[a-f0-9]{48}$/)
        .parse(req.body.device_code),
    )
    const result = atomic(() => {
      const now = Date.now(),
        row = one('select * from devices where digest=?', digest)
      if (!row || row.expires <= now) return { error: 'expired_token' }
      if (row.denied) return { error: 'access_denied' }
      const early = now < row.next
      if (early || !row.user) {
        const delay = row.interval + (early ? 5 : 0)
        run('update devices set next=?,interval=? where digest=?', now + delay * 1000, delay, digest)
        return { error: early ? 'slow_down' : 'authorization_pending', interval: delay }
      }
      check(
        one('select 1 from sessions where id=? and user=? and expires>?', row.session, row.user, now),
        'expired_token',
      )
      run('delete from devices where digest=?', digest)
      const grant = issue(row.user, row.name)
      return { access_token: grant.token, token_type: 'Bearer', id: grant.id }
    })
    res.status(result.error ? 400 : 200).json(result)
  })
}
