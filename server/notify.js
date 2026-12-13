import { personal } from './stream.js'
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import ipaddr from 'ipaddr.js'
import nodemailer from 'nodemailer'
import { env } from './common.js'
import { all, run, one, visible } from './store.js'
const mail = env.SMTP_URL && env.SMTP_FROM ? nodemailer.createTransport(env.SMTP_URL) : null
export const smtp = !!mail
async function webhook(target, text) {
  const url = new URL(target)
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return
  const { address } = await lookup(url.hostname, { family: 4 })
  if (ipaddr.parse(address).range() !== 'unicast') return
  // Pin the validated address, preserve TLS hostname verification, never follow redirects.
  await new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        agent: false,
        family: 4,
        lookup: (_, opts, cb) => cb(null, address, 4),
        signal: AbortSignal.timeout(6000),
        headers: { 'Content-Type': 'application/json' },
      },
      (res) => {
        res.destroy()
        resolve()
      },
    )
    req.on('error', reject)
    req.end(JSON.stringify({ content: text, text }))
  })
}
export function notifyDM(id) {
  if (outbox.length < 500) {
    outbox.push({ dm: id })
    setImmediate(drain)
  }
}
async function send(job) {
  const n = job.dm
    ? one(
        "select 'dm' kind,m.sender,u.email,u.webhook,u.alerts from direct_messages m join users u on u.id=m.recipient where m.id=? and m.hidden=0 and not exists(select 1 from blocks where blocker=m.recipient and blocked=m.sender)",
        job.dm,
      )
    : one(
        'select n.*,u.email,u.webhook,u.alerts from notices n join users u on u.id=n.user where n.id=?',
        job,
      )
  if (!n || !JSON.parse(n.alerts).includes(n.kind) || (!job.dm && !visible(n.post, n.user))) return
  const subject =
    'OwQ · ' +
    {
      dm: '新私聊 / New private message',
      comment: '新回复 / New reply',
      submit: '新成果 / New work',
      accept: '成果已采纳 / Work accepted',
    }[n.kind]
  const text =
    subject +
    '\n' +
    (env.ORIGIN || 'http://localhost:' + (env.PORT || 3000)) +
    (job.dm ? '/messages/' + n.sender : '/post/' + n.post)
  const deliveries = []
  if (mail && n.email)
    deliveries.push(mail.sendMail({ from: env.SMTP_FROM, to: n.email, subject, text }))
  if (n.webhook) deliveries.push(webhook(n.webhook, text))
  await Promise.all(deliveries)
}
const outbox = []
let running = false
async function drain() {
  if (running) return
  running = true
  try {
    while (outbox.length) await send(outbox.shift()).catch(() => console.warn('Delivery skipped'))
  } finally {
    running = false
  }
}
export function notify(p, actor, event, kind, to, body = '', replyTo) {
  const people = new Set(
    to ? [to] : [p.owner, ...all('select user from members where post=?', p.id).map((r) => r.user)],
  )
  if (kind === 'comment') {
    const parentUser = replyTo && one('select user from events where id=?', replyTo)?.user
    if (parentUser) people.add(parentUser)
    const matches = body.matchAll(/(?:^|[^\p{L}\p{N}_-])@([\p{L}\p{N}_-]{2,30})(?![\p{L}\p{N}_-])/gu)
    for (const [, name] of Array.from(matches).slice(0, 20)) {
      const target = one('select id from users where name=?', name)
      if (target && visible(p.id, target.id)) people.add(target.id)
    }
  }
  people.delete(actor)
  for (const u of people) {
    const id = run(
      'insert into notices(user,post,event,kind,created) values(?,?,?,?,?)',
      u,
      p.id,
      event,
      kind,
      Date.now(),
    ).lastInsertRowid
    setImmediate(() => personal(u))
    if (['comment', 'submit', 'accept'].includes(kind) && outbox.length < 500) outbox.push(id)
  }
  setImmediate(drain)
}
