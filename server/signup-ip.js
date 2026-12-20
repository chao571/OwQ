import { createHmac } from 'node:crypto'
import ipaddr from 'ipaddr.js'
import { check } from './common.js'
import { one, run } from './store.js'

let key
function fingerprint(req) {
  // Express resolves trusted proxies. Never read a client-supplied header here.
  if (!req.ip || !ipaddr.isValid(req.ip)) return null
  const ip = ipaddr.process(req.ip)
  if (['loopback', 'unspecified'].includes(ip.range())) return null
  key ??= one("select value from meta where key='signup-ip-key'").value
  return createHmac('sha256', key).update(ip.toString()).digest('hex')
}

export function allowSignup(req) {
  const tag = fingerprint(req)
  if (!tag) return
  check(
    !one(
      `select 1 from signup_ips i join users u on u.id=i.user
       where (i.initial=? or i.recent=?) and u.banned=1 limit 1`,
      tag,
      tag,
    ),
    '此网络暂不可注册 / Registration unavailable on this network',
    403,
  )
}

// One row per account. A suspended login may fill an old missing record only
// after identity verification. It must never replace a known address.
export function rememberIP(req, user, suspended = false) {
  const tag = fingerprint(req)
  if (!tag) return
  const row = one('select recent from signup_ips where user=?', user)
  if (!row) run('insert into signup_ips(user,initial,recent) values(?,?,?)', user, tag, tag)
  else if (!suspended && row.recent !== tag)
    run('update signup_ips set recent=? where user=?', tag, user)
}
