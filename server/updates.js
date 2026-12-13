import { lookup } from 'node:dns/promises'
import https from 'node:https'
import ipaddr from 'ipaddr.js'
import { z } from 'zod'
import { check, env } from './common.js'
import { activeSession, all, one, run, visible } from './store.js'

// Only opaque invalidations cross this channel. The subsequent GET enforces field-level access.
const live = new Map()
const allowed = (c) => (!c.uid || activeSession(c)) && (!c.id || visible(c.id, c.uid))
function disconnect(c, reason) {
  live.delete(c)
  clearTimeout(c.expiry)
  if (!c.res.destroyed && !c.res.writableEnded)
    c.res.end(reason ? 'event: revoked\ndata: {}\n\n' : undefined)
}
function send(c, kind = 'change') {
  if (c.res.destroyed || c.res.writableEnded) return disconnect(c)
  if (!allowed(c)) return disconnect(c, true)
  const message = kind === 'heartbeat' ? ': keepalive\n\n' : 'event: ' + kind + '\ndata: {}\n\n'
  if (!c.res.write(message)) disconnect(c)
}
function expire(c, at) {
  const remaining = at - Date.now()
  if (remaining <= 0) return disconnect(c, true)
  c.expiry = setTimeout(() => expire(c, at), Math.min(remaining, 2147483647))
  c.expiry.unref()
}
let cursor = 0
const latest = () => one('select coalesce(max(id),0) id from events').id
export function stream(req, res) {
  const { id, orderId, payMode } = req.post || {}
  check(id || req.uid, 'Sign in', 401)
  const session = req.uid && one('select expires from sessions where id=? and user=?', req.sid, req.uid)
  check(!req.uid || session?.expires > Date.now(), 'Session expired', 401)
  const address = req.ip
  check(
    live.size < 1000 && [...live].filter(([c]) => c.address === address).length < 20,
    'Too many streams',
    429,
  )
  const client = {
    id,
    orderId: payMode === env.PAY_MODE ? orderId : null,
    address,
    res,
    uid: req.uid,
    sid: req.sid,
  }
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'private,no-store,no-transform',
    'X-Accel-Buffering': 'no',
  })
  res.on('close', () => disconnect(client))
  if (!live.size) cursor = latest()
  live.set(client, id ? one('select version from revisions where post=?', id)?.version || 0 : 0)
  if (session) expire(client, session.expires)
  send(client, 'ready')
}
// Match the inbox rules only for new activity, without disclosing post IDs or message text.
function notices() {
  const last = latest()
  if (last <= cursor) return
  const viewers = [...new Set([...live.keys()].map((c) => c.uid).filter(Boolean))]
  if (viewers.length) {
    const ids = new Set(
      all(
        `select distinct v.value uid from events e join posts p on p.id=e.post
      cross join json_each(?) v
      where e.id>? and e.id<=? and e.redacted=0 and p.hidden=0 and e.user!=v.value
      and (p.owner=v.value or exists(select 1 from members m where m.post=p.id and m.user=v.value)
      or (p.private=0 and (exists(select 1 from mentions n where n.user=v.value and n.event=e.id)
        or exists(select 1 from events a where a.post=p.id and a.user=v.value))))`,
        JSON.stringify(viewers),
        cursor,
        last,
      ).map((row) => row.uid),
    )
    for (const c of live.keys()) if (ids.has(c.uid)) send(c, 'notice')
  }
  cursor = last
}
let ticks = 0,
  checking = false
setInterval(() => {
  if (!live.size) return
  try {
    ticks++
    notices()
    const ids = [...new Set([...live.keys()].map((c) => c.id).filter(Boolean))]
    const watched = new Map(
      ids.length
        ? all(
            'select post,version from revisions where post in (select value from json_each(?))',
            JSON.stringify(ids),
          ).map((r) => [r.post, r.version])
        : [],
    )
    for (const [c, last] of live) {
      const now = watched.get(c.id) || 0
      if (now !== last) {
        live.set(c, now)
        send(c)
      } else if (ticks % 30 === 0) send(c, 'heartbeat')
      else if (ticks % 4 === 0 && !allowed(c)) disconnect(c, true)
    }
    if (ticks % 6 === 1 && !checking)
      pollLedger()
        .catch(() => {})
        .finally(() => {
          checking = false
        })
  } catch {
    console.warn('Stream update deferred')
  }
}, 500).unref()
// Independent callbacks and operator reviews need no changes to the isolated payment process.
async function pollLedger() {
  checking = true
  const clients = [...live.keys()].filter((c) => c.orderId)
  const ids = [...new Set(clients.map((c) => c.orderId))]
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500)
    const response = await fetch((env.PAY_URL || 'http://127.0.0.1:3901') + '/internal/statuses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-OwQ-Mode': env.PAY_MODE,
        Authorization: 'Bearer ' + env.PAY_SECRET,
      },
      body: JSON.stringify({ ids: batch }),
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok) return
    const states = new Map((await response.json()).map((o) => [o.id, JSON.stringify(o)]))
    for (const c of clients)
      if (live.has(c) && batch.includes(c.orderId)) {
        const next = states.get(c.orderId) || ''
        if (c.state !== next) {
          c.state = next
          send(c)
        }
      }
  }
}

export async function publicAddress(url) {
  const dest = new URL(url)
  check(
    dest.protocol === 'https:' && !dest.port && !dest.username && !dest.password && !dest.hash,
    'Use a public HTTPS URL',
  )
  const host = dest.hostname.replace(/^\[|\]$/g, '')
  const records = await lookup(host, { all: true }).catch(() => [])
  check(
    records.length &&
      records.every(({ address }) => {
        const ip = ipaddr.parse(address)
        return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3))
      }),
    'Public addresses only / 仅限公网地址',
  )
  return records[0]
}
async function webhook(url, data) {
  const { address, family } = await publicAddress(url)
  await new Promise((resolve, reject) => {
    // Connect to the checked address while retaining the URL hostname for TLS. No redirect or pooling.
    const r = https.request(
      url,
      {
        method: 'POST',
        agent: false,
        autoSelectFamily: false,
        lookup: (_, opts, done) => done(null, address, family),
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
      },
      (res) => {
        res.destroy()
        if (res.statusCode >= 200 && res.statusCode < 300) resolve()
        else reject(Error('Webhook unavailable'))
      },
    )
    r.on('error', reject)
    r.end(JSON.stringify(data))
  })
}
let transport
if (env.SMTP_URL && env.SMTP_FROM) {
  try {
    const { default: mailer } = await import('nodemailer')
    transport = mailer.createTransport(env.SMTP_URL, { disableFileAccess: true, disableUrlAccess: true })
  } catch {
    console.warn('Mail disabled')
  }
}
const categories = ['submit', 'comment', 'accept', 'mention']
export function settings(app, limit) {
  app.get('/api/settings', (req, res) => {
    check(req.uid, 'Sign in', 401)
    const row = one('select email,webhook,alerts from users where id=?', req.uid)
    res.json({ ...row, alerts: JSON.parse(row.alerts), smtp: !!transport })
  })
  app.post('/api/settings', limit(8), async (req, res) => {
    const data = z
      .object({
        email: z.union([z.email().max(254), z.literal('')]).default(''),
        webhook: z.union([z.url({ protocol: /^https$/ }).max(1024), z.literal('')]).default(''),
        alerts: z.array(z.enum(categories)).max(4).default(categories),
      })
      .parse(req.body)
    if (data.webhook) await publicAddress(data.webhook)
    check(activeSession(req), 'Session expired', 401)
    run(
      'update users set email=?,webhook=?,alerts=? where id=?',
      data.email,
      data.webhook,
      JSON.stringify([...new Set(data.alerts)]),
      req.uid,
    )
    res.json({ ok: true })
  })
}
const jobs = []
let running = 0
function flush() {
  while (running < 3 && jobs.length) {
    running++
    const { post, event, user, kind } = jobs.shift()
    deliver(post, event, user, kind)
      .catch(() => console.warn('Alert unavailable'))
      .finally(() => {
        running--
        flush()
      })
  }
}
async function deliver(post, event, user, kind) {
  const row = one('select email,webhook,alerts from users where id=?', user)
  if (
    !row ||
    !JSON.parse(row.alerts).includes(kind) ||
    !visible(post, user) ||
    !one('select 1 from events where id=? and redacted=0', event)
  )
    return
  const url = (env.PUBLIC_URL || env.ORIGIN || '').replace(/\/$/, '') + '/post/' + post
  const tasks = []
  if (row.webhook) tasks.push(webhook(row.webhook, { kind, post, event, url }))
  if (row.email && transport)
    tasks.push(
      transport.sendMail({
        from: env.SMTP_FROM,
        to: row.email,
        subject: 'OwQ · ' + kind + ' #' + post,
        text: url,
      }),
    )
  await Promise.all(tasks)
}
// Run only after the transaction commits. Never export titles, messages, or attachment data.
export function alertParticipants(p, event, kind, actor, target) {
  const recipients = new Map()
  const previous = new Set()
  if (kind === 'edit') {
    for (const row of all('select user from mentions where event=?', event)) previous.add(row.user)
    run('delete from mentions where event=?', event)
  } else if (kind !== 'accept') recipients.set(p.owner, kind)
  if (target) recipients.set(target, kind)
  if (kind !== 'accept') {
    const { body } = one('select body from events where id=?', event)
    let count = 0
    for (const [, name] of body.matchAll(
      /(?:^|[^\p{L}\p{N}_.@-])@([\p{L}\p{N}_-]{2,30})(?![\p{L}\p{N}_-])/gu,
    )) {
      if (++count > 12) break
      const user = one('select id from users where name=?', name)?.id
      if (user && user !== actor && visible(p.id, user)) {
        run('insert or ignore into mentions values(?,?)', event, user)
        if (!previous.has(user)) recipients.set(user, 'mention')
      }
    }
  }
  for (const [user, type] of recipients)
    if (user !== actor && jobs.length < 150) jobs.push({ post: p.id, event, user, kind: type })
  setImmediate(flush)
}
