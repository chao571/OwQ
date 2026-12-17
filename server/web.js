import { enabled as oauthProviders } from './oauth-providers.js'
import { cards } from './unfurl.js'
import { translate, cloudTranslation } from './translate.js'
import { thumbnail } from './images.js'
import { messages, unread } from './messages.js'
import { people, pullSnapshot, close, votesFor } from './store.js'
import { stream, settings, alertParticipants, closeStreams } from './updates.js'
import { search, rank, knowledge, modelChoices, sourcesFor } from './discovery.js'
import { migrate, indexContent, activeSession } from './store.js'
import { webhook, drain } from './automation.js'
import { screenshots, download, multipart } from './storage.js'
import express from 'express'
import ipaddr from 'ipaddr.js'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { check, token, hash, equal, errors, env, normalized } from './common.js'
import { one, all, run, atomic, activity, access, visible, person, summaries } from './store.js'
import { oauth, githubEnabled, project, gh, pull, syncPull } from './connect.js'
import { publicPages } from './public.js'
import { seed } from './seed.js'
import { rules } from './rules.js'
import {
  paused,
  joinedCompetition,
  cancel,
  account,
  freeze,
  choosePool,
  review,
  claim,
  advance,
  vote,
  sweep,
  cancelBlocked,
} from './credits.js'
import { links, resources } from './resources.js'
import {
  isAdmin,
  bootstrapAdmin,
  queues,
  reviewReport,
  userAction,
  takedown,
  refundPost,
  dmAction,
  contentAuthor,
} from './admin.js'
const app = express(),
  demo = env.DEMO === '1',
  secure = env.ORIGIN?.startsWith('https://') || false
app.enable('case sensitive routing')
const preview = demo && env.CLOUD_PREVIEW === '1'
const cookieOptions = preview
  ? { path: '/', secure: true, sameSite: 'none', partitioned: true }
  : { path: '/', secure, sameSite: 'lax' }
migrate()
if (demo && !one('select 1 from users')) seed()
atomic(bootstrapAdmin)
sweep()
setInterval(() => {
  try {
    sweep()
  } catch (e) {
    console.error('Settlement deferred', e.message)
  }
}, 1000).unref()
indexContent()
setInterval(() => drain().catch(() => console.warn('Worker unavailable')), 1000).unref()
setInterval(() => {
  try {
    run('delete from link_cards where updated<?', Date.now() - 7 * 86400000)
    run('delete from oauth_flows where expires<=?', Date.now())
    run('delete from github_flow where expires<=?', Date.now())
    run('delete from sessions where expires<=?', Date.now())
  } catch {
    console.warn('Maintenance deferred')
  }
}, 3600000).unref()
if (env.PROXY_HOPS) app.set('trust proxy', Number(env.PROXY_HOPS))
else {
  // Behind a reverse proxy every visitor would share the proxy's address for rate limits.
  let warned = false
  app.use((req, res, next) => {
    if (!warned && req.get('x-forwarded-for')) {
      warned = true
      console.error(
        'X-Forwarded-For received but PROXY_HOPS=0: all visitors share one IP for rate limits. Set PROXY_HOPS to the number of proxies in front of OwQ.',
      )
    }
    next()
  })
}
app.use(
  helmet({
    xFrameOptions: preview ? false : undefined,
    contentSecurityPolicy: {
      directives: {
        'upgrade-insecure-requests': secure ? [] : null,
        'default-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'frame-src': ["'self'", 'https://player.bilibili.com'],
        'connect-src': ["'self'", 'https://react-tweet.vercel.app'],
        'media-src': ["'self'", 'https://video.twimg.com'],
        'object-src': ["'none'"],
        'frame-ancestors': preview
          ? [
              "'self'",
              'https://chatgpt.com',
              'https://*.chatgpt.com',
              'https://*.chatgpt.site',
              'https://chat.openai.com',
              'app://-',
            ]
          : ["'none'"],
      },
    },
    strictTransportSecurity: secure ? undefined : false,
  }),
)
const limit = (max, windowMs = 60000) =>
  rateLimit({
    limit: max,
    windowMs,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests / 请求过于频繁' },
  })
app.use('/hooks/github', limit(120))
webhook(app)
const largeJSON = express.json({ limit: '3mb', inflate: false })
const smallJSON = express.json({ limit: '32kb', inflate: false })
const sessionName = secure ? '__Host-owq' : 'owq'
app.use(
  '/api',
  limit(360),
  (req, res, next) => {
    check(!req.get('authorization'), '仅支持网页登录会话', 401)
    res.set('Cache-Control', 'private,no-store')
    if (!['GET', 'HEAD'].includes(req.method)) {
      check(
        req.get('x-owq') === '1' &&
          (req.is('application/json') || req.is('multipart/form-data')) &&
          (!env.ORIGIN || !req.get('origin') || req.get('origin') === env.ORIGIN),
        'Invalid request',
        403,
      )
    }
    const id = req.headers.cookie
      ?.split('; ')
      .find((s) => s.startsWith(sessionName + '='))
      ?.split('=')[1]
    req.sid = hash(id || '')
    req.uid =
      one(
        'select s.user from sessions s join users u on u.id=s.user where s.id=? and s.expires>? and u.banned=0',
        req.sid,
        Date.now(),
      )?.user || 0
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      req.path !== '/github' &&
      !/^\/oauth\/(github|google|linuxdo)$/.test(req.path) &&
      !req.path.startsWith('/auth/')
    )
      check(req.uid, 'Sign in / 请先登录', 401)
    next()
  },
  (req, res, next) => {
    // Reserve the larger JSON allowance for endpoints accepting files.
    const uploadRoute =
      /^\/messages\/\d+\/?$/i.test(req.path) ||
      /^\/posts(?:\/\d+\/(?:submit|comment))?\/?$/i.test(req.path)
    if (req.is('multipart/form-data')) {
      check(uploadRoute && req.method === 'POST', 'Invalid request', 403)
      return multipart(req, res, next)
    }
    return (uploadRoute ? largeJSON : smallJSON)(req, res, next)
  },
  (req, res, next) => {
    if (req.method === 'POST') {
      check(req.body && !Array.isArray(req.body))
      if (req.uid) check(activeSession(req), 'Session expired', 401)
    }
    next()
  },
)
cards(app, limit)
translate(app, limit)
settings(app, limit)
app.post('/api/security/set-password', limit(4), async (req, res) => {
  const pass = z.string().min(10).max(128).parse(req.body.next),
    salt = token()
  const encoded = salt + ':' + (await derive(pass, salt))
  check(
    activeSession(req) &&
      run(
        'update users set password=? where id=? and password is null and exists(select 1 from oauth_accounts where user_id=users.id)',
        encoded,
        req.uid,
      ).changes,
    'Unavailable',
    409,
  )
  res.json({})
})
app.post('/api/security/password', limit(6, 300000), async (req, res) => {
  const { old, next } = z
    .object({ old: z.string().max(128), next: z.string().min(10).max(128) })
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
          'update users set password=?,recovery=null where id=? and password=?',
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
      next: z.string().min(10).max(128),
    })
    .parse(req.body)
  const salt = token(),
    encoded = salt + ':' + (await derive(next, salt))
  atomic(() => {
    const row = one('select id,recovery from users where name=?', name)
    check(equal(hash(code), row?.recovery), 'Invalid recovery credentials', 401)
    run(
      'update users set recovery=null,password=?,secret=null,github=null,login=null where id=?',
      encoded,
      row.id,
    )
    run('delete from oauth_accounts where user_id=?', row.id)
    run('delete from sessions where user=?', row.id)
  })
  res.json({ ok: true })
})
app.get('/api/security/moderation', (req, res) => {
  check(req.uid, 'Sign in', 401)
  res.json({
    reports: all(
      'select id,post,event,status,reviewed from reports where reporter=? order by id desc limit 100',
      req.uid,
    ),
    decisions: all(
      `select r.id,r.post,r.event,r.status,r.reviewed,a.status appeal from reports r join posts p on p.id=r.post left join events e on e.id=r.event left join appeals a on a.report=r.id where r.status in ('redact','restore','credit_review','proposed','malicious','quality','cleared') and (case when r.event=0 then p.owner else e.user end)=? order by r.status in ('proposed','credit_review') desc,r.id desc limit 100`,
      req.uid,
    ),
  })
})
app.post('/api/security/appeal', limit(10, 300000), (req, res) => {
  const { report, reason } = z
    .object({ report: z.number().int().positive(), reason: z.string().trim().min(2).max(500) })
    .parse(req.body)
  atomic(() => {
    check(
      one(
        `select 1 from reports r join posts p on p.id=r.post left join events e on e.id=r.event where r.id=? and r.status in ('redact','proposed') and (case when r.event=0 then p.owner else e.user end)=?`,
        report,
        req.uid,
      ),
      'Not found',
      404,
    )
    check(
      run(
        'insert or ignore into appeals(report,author,reason,created) values(?,?,?,?)',
        report,
        req.uid,
        reason,
        Date.now(),
      ).changes,
      'Appeal exists',
      409,
    )
  })
  res.json({ ok: true })
})
app.post('/api/auth/register', limit(8, 3600000))
// Alt accounts usually come from one network: also cap sign-ups per /24 (IPv4) or /48 (IPv6),
// and optionally site-wide (SIGNUP_HOURLY, off by default because it can lock out real visitors).
const network = (req) => {
  try {
    let ip = ipaddr.process(req.ip || '')
    const bits = ip.kind() === 'ipv4' ? 24 : 48
    return (
      ip.kind() +
      ':' +
      ipaddr.fromByteArray(ip.toByteArray().map((b, i) => (i * 8 < bits ? b : 0))).toString()
    )
  } catch {
    return 'unknown'
  }
}
app.post(
  '/api/auth/register',
  rateLimit({
    limit: Number(env.SIGNUP_SUBNET_HOURLY || 20),
    windowMs: 3600000,
    keyGenerator: network,
    validate: { keyGeneratorIpFallback: false },
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests / 请求过于频繁' },
  }),
)
if (Number(env.SIGNUP_HOURLY))
  app.post(
    '/api/auth/register',
    rateLimit({
      limit: Number(env.SIGNUP_HOURLY),
      windowMs: 3600000,
      keyGenerator: () => 'site',
      validate: { keyGeneratorIpFallback: false },
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many sign-ups, try later / 注册人数过多，请稍后再试' },
    }),
  )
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
      .object({
        name: username,
        password: z
          .string()
          .min(a === 'login' ? 8 : 10)
          .max(128),
      })
      .parse(req.body)
    const existing = one('select * from users where name=?', name)
    if (a === 'register') {
      const salt = token(),
        encoded = salt + ':' + (await derive(password, salt))
      check(!one('select id from users where name=?', name), 'Name taken / 用户名已使用', 409)
      uid = run('insert into users(name,password) values(?,?)', name, encoded).lastInsertRowid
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
function signIn(req, res, uid) {
  check(
    !one('select banned from users where id=?', uid)?.banned,
    'Account suspended / 账号已被封禁',
    403,
  )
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
oauth(app, signIn, cookieOptions, limit)
const noticesFor = (uid) =>
  all(
    `select n.*,p.title,p.private from notices n join posts p on p.id=n.post where n.user=? and ` +
      access +
      ` and (n.event is null or exists(select 1 from events where id=n.event and post=n.post and redacted=0)) order by n.id desc limit 100`,
    uid,
    uid,
    uid,
  )
const feed =
  `select e.id,e.user,e.kind,e.created,e.post,p.title,p.private,case when e.kind='submit' then e.id else target.id end result,target.user recipient
from events e join posts p on e.post=p.id left join events target on e.kind='accept' and target.id=cast(e.body as integer) and target.post=p.id and target.redacted=0 where e.redacted=0 and e.kind in ('post','join','comment','submit','notice','accept','relay','dispute') and ` +
  access
const hydrate = (rows) => {
  const users = people(rows.map((e) => e.user))
  return rows.map((e) => ({ ...e, user: users.get(e.user) }))
}
app.get('/api/wishes', (req, res) => {
  const rail = req.query.rail === '1'
  const offset = z.coerce.number().int().min(0).max(100000).default(0).parse(req.query.offset)
  const rows = all(
    `select p.id,p.owner user,p.title,p.created,max(b.amount) bounty
     from posts p join pools b on b.post=p.id
     where p.private=0 and p.hidden=0 and p.state='open' and b.state='open' and b.amount>0
     group by p.id order by bounty desc,p.created desc,p.id desc limit ? offset ?`,
    rail ? -1 : 11,
    rail ? 0 : offset,
  )
  res.json({ items: hydrate(rail ? rows : rows.slice(0, 10)), more: !rail && rows.length > 10 })
})
app.get(['/api/home', '/api/notifications'], (req, res) => {
  const u = req.uid
  const inbox = u
    ? hydrate(
        all(
          'with incoming as (' +
            feed +
            `) select i.*, m.event is not null mentioned from incoming i
            join posts p on p.id=i.post left join mentions m on m.event=i.id and m.user=?
            where i.user!=? and (m.event is not null or p.owner=? or exists(select 1 from events a where a.post=p.id and a.user=?) or exists(select 1 from members m where m.post=p.id and m.user=?)) order by i.created desc,i.id desc limit 30`,
          u,
          u,
          u,
          u,
          u,
          u,
          u,
        ),
      ).map((e) => ({
        ...e,
        mentioned: !!e.mentioned,
      }))
    : []
  const me = u
    ? {
        ...person(u),
        ...account(u),
        accounts: all('select provider,login,avatar,trust_level from oauth_accounts where user_id=?', u),
        registered: !!one('select 1 from users where id=? and password is not null', u),
        admin: isAdmin(u),
        seen: one('select seen from users where id=?', u).seen,
      }
    : null
  if (req.path === '/api/notifications') {
    check(u, 'Sign in', 401)
    const items = noticesFor(u)
    return res.json({ items, seen: items.find((n) => n.created <= me.seen)?.id || 0 })
  }
  res.json({
    me,
    cloudTranslation,
    oauthProviders,
    github: githubEnabled,
    rules,
    smtp: !!(env.SMTP_URL && env.SMTP_FROM),
    dmUnread: unread(u),
    unread: inbox.filter((e) => e.created > me.seen).length,
    demo,

    githubEnabled,
    install: githubEnabled ? env.GH_INSTALL : null,

    bubbles: all(
      "select id,title from posts where hidden=0 and private=0 and state='open' order by created desc,id desc limit 6",
    ),
    inbox,
    modelChoices,
  })
})
app.post('/api/seen', (req, res) => {
  const seen =
    req.body.id == null ? Date.now() : noticesFor(req.uid).find((n) => n.id === req.body.id)?.created
  check(seen)
  run('update users set seen=max(seen,?) where id=?', seen, req.uid)
  res.json({})
})
app.get('/api/ledger', (req, res) => {
  check(req.uid, 'Sign in', 401)
  const before = z.coerce
    .number()
    .int()
    .positive()
    .default(Number.MAX_SAFE_INTEGER)
    .parse(req.query.before)
  const rows = all(
    'select * from journal where user=? and id<? order by id desc limit 51',
    req.uid,
    before,
  )
  res.json({ ...account(req.uid), items: rows.slice(0, 50), more: rows.length > 50 })
})
app.get('/api/users/:id', (req, res) => {
  const u = req.uid,
    id = z.coerce.number().int().positive().parse(req.params.id),
    user = person(id)
  check(user, '未找到用户', 404)
  const data = one('select bio,tools,links from users where id=?', id)
  Object.assign(user, data, {
    links: JSON.parse(data.links),
    reviewer: user.reputation >= rules.reputation,
  })
  if (id === u) Object.assign(user, account(u))
  const published = all(
    'select p.id,p.title,p.created,p.state from posts p where ' +
      access +
      ' and owner=? order by p.id desc',
    u,
    u,
    id,
  )
  const results = all(
    "select p.id,p.private,p.title,e.id result,e.created,e.stage,e.parent,substr(e.body,1,160) excerpt,r.at accepted from events e join posts p on p.id=e.post left join recognition r on r.event=e.id where e.redacted=0 and e.kind='submit' and e.user=? and " +
      access +
      ' order by e.id desc',
    id,
    u,
    u,
  )
  res.json({
    ...user,
    user,
    published,
    results,
    count: results.length,
    accepted: results.filter((x) => x.accepted).length,
  })
})
app.get('/api/posts', (req, res) => {
  const u = req.uid
  const {
    q = '',
    tab,
    scope,
    sort,
    status,
    tag,
    offset,
  } = z
    .object({
      q: z
        .string()
        .max(120)
        .regex(/^[^\x00]*$/)
        .optional(),
      tab: z.string().optional(),
      scope: z.string().optional(),
      sort: z.string().optional(),
      status: z.string().optional(),
      tag: z
        .string()
        .max(40)
        .regex(/^[^,，\x00]*$/)
        .optional(),
      offset: z.coerce.number().int().nonnegative().max(100000).default(0),
    })
    .parse(req.query)
  const args = [u, u],
    filters = [access]
  if (scope === 'mine') {
    filters.push(
      '(owner=? or exists(select 1 from events where post=p.id and user=?) or exists(select 1 from members where post=p.id and user=?))',
    )
    args.push(u, u, u)
  } else if (scope === 'saved') {
    filters.push('exists(select 1 from saves where post=p.id and user=?)')
    args.push(u)
  } else filters.push('private=0')
  const terms = search(q, filters, args)
  if (tag) {
    filters.push("instr(','||fold(tags)||',',','||fold(?)||',')>0")
    args.push(tag)
  }
  if (status) {
    filters.push('state=?')
    args.push(status)
  }
  if (tab === 'active') filters.push("exists(select 1 from pools where post=p.id and state='open')")
  if (tab === 'answered')
    filters.push("exists(select 1 from events where post=p.id and kind='submit' and redacted=0)")
  const order = rank(sort, u, terms, args)
  const rows = all(
    'select p.* from posts p where ' +
      filters.join(' and ') +
      ' order by ' +
      order +
      ' limit 11 offset ?',
    ...args,
    offset,
  )
  res.json({ items: summaries(rows.slice(0, 10), u), more: rows.length > 10 })
})
const file = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((s) => s.isWellFormed() && !/^[. ]+$|[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s))
    .regex(/^[^/\\\x00-\x1f]+$/),
  data: z.string().min(4).max(2796204).base64(),
})
const attach = (post, event, items, dm = null) => {
  for (const f of items) {
    if (f.key)
      check(
        run('delete from pending_objects where key=? and at>=?', f.key, Date.now() - 86400000).changes,
        'Object expired',
        409,
      )
    run(
      'insert into files(post,event,name,data,objectKey,thumb,digest,bytes,dm,mime) values(?,?,?,?,?,?,?,?,?,?)',
      post,
      event,
      f.name,
      f.data,
      f.key,
      f.thumb,
      f.digest,
      f.bytes,
      dm,
      f.mime || null,
    )
  }
}
messages(app, limit, attach)
app.get(['/api/files/:id', '/api/preview/:id'], async (req, res) => {
  const preview = req.path.startsWith('/api/preview/')
  const id = z.coerce.number().int().positive().parse(req.params.id)
  const allowed = () => {
    const f = one(
      `select id<=cast((select value from meta where key='images-original-v1') as integer) legacy,post,dm,name,objectKey,digest,bytes,mime,thumb is not null hasThumb from files where id=? and not exists(select 1 from events where id=files.event and redacted!=0)`,
      id,
    )
    check(
      f &&
        (f.hasThumb ||
          f.mime === 'image/webp' ||
          (!f.legacy &&
            f.digest &&
            ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(f.mime))) &&
        (!req.uid || activeSession(req)) &&
        (f.dm != null
          ? req.uid &&
            one(
              'select 1 from direct_messages where id=? and hidden=0 and (sender=? or recipient=?)',
              f.dm,
              req.uid,
              req.uid,
            )
          : visible(f.post, req.uid)),
      'Not found',
      404,
    )
    return f
  }
  const f = allowed()
  const small = preview && req.query.full !== '1'
  if (preview) res.set('Cache-Control', 'private,no-cache')
  const thumb = (small || f.legacy) && f.hasThumb
  if (!small && !thumb && f.digest) {
    const tag = '"' + f.digest + '"'
    res.set('ETag', tag)
    if (req.get('If-None-Match') === tag) return res.status(304).end()
  }
  let bytes = thumb
    ? one('select thumb from files where id=?', id).thumb
    : f.objectKey
      ? await download(f.objectKey)
      : one('select data from files where id=?', id).data
  allowed()
  check(
    bytes && (thumb || !f.digest || (bytes.length === f.bytes && hash(bytes) === f.digest)),
    'Attachment integrity check failed',
    502,
  )
  if (small && !thumb && !f.legacy) {
    bytes = await thumbnail(bytes)
    allowed()
    if (bytes.length <= 1048576) run('update files set thumb=? where id=? and thumb is null', bytes, id)
  }
  if (small) {
    const tag = '"' + hash(bytes) + '"'
    res.set('ETag', tag)
    if (req.get('If-None-Match') === tag) return res.status(304).end()
  }
  res.set('Content-Security-Policy', "default-src 'none'; sandbox")
  if (preview) res.type(small || thumb ? 'webp' : f.mime)
  else
    res.set({
      'Content-Disposition':
        "attachment; filename*=UTF-8''" + encodeURIComponent(f.name).replace(/'/g, '%27'),
      'Content-Type': 'application/octet-stream',
    })
  res.end(bytes)
})
const repoName = z
  .string()
  .max(140)
  .regex(/^([\w-]+\/[\w.-]+)?$/)
  .refine((s) => !s.endsWith('/..') && !s.endsWith('/.'))
  .default('')
const positive = z.number().int().positive()
const bounty = positive.min(rules.minimum).max(1000000)
const files = { file: file.optional(), files: z.array(file).max(4).optional() }
const postShape = z.strictObject({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(12000),
  links,
  ...files,
  repo: repoName,
  bounty,
  private: z.boolean().default(false),
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(30)
        .regex(/^[^,，\n]+$/),
    )
    .max(10)
    .default([]),
})
async function images(req, parsed) {
  if (parsed.file || parsed.files) {
    check(!req.files?.length)
    req.files = [...(parsed.file ? [parsed.file] : []), ...(parsed.files || [])].map((f) => ({
      originalname: f.name,
      buffer: Buffer.from(f.data, 'base64'),
    }))
  }
  return screenshots(req)
}
// Reserve no credits until uploads and GitHub checks complete. Recheck the
// operation inside the writer transaction in case two requests raced.
async function execute(req, res, prepare, required = false) {
  const key = z
    .string()
    .regex(/^[a-zA-Z0-9_.-]{8,100}$/)
    .optional()
    .parse(req.get('Idempotency-Key'))
  check(key || !required, '需要 Idempotency-Key')
  const digest =
    key &&
    hash(JSON.stringify([req.path, req.body, req.files?.map((f) => [f.originalname, hash(f.buffer)])]))
  function previous() {
    if (!key) return
    const row = one('select digest,result from operations where user=? and key=?', req.uid, key)
    if (!row) return
    check(row.digest === digest, 'Idempotency key conflict', 409)
    return JSON.parse(row.result)
  }
  const old = previous()
  if (old) return res.json(old)
  const apply = await prepare()
  res.json(
    atomic(() => {
      check(activeSession(req), 'Session expired', 401)
      const prior = previous()
      if (prior) return prior
      const result = apply()
      if (key)
        run('insert into operations values(?,?,?,?)', req.uid, key, digest, JSON.stringify(result))
      return result
    }),
  )
}
app.post('/api/posts', limit(30), (req, res) =>
  execute(
    req,
    res,
    async () => {
      const data = postShape.parse(req.body),
        u = req.uid
      check(account(u).balance >= data.bounty, '信用分不足', 409)
      const secret = one('select secret from users where id=?', u).secret
      const repo = data.repo ? await project(u, data.repo, data.private) : null
      const pics = await images(req, data)
      return () => {
        check(
          !repo || secret === one('select secret from users where id=?', u).secret,
          'GitHub account changed',
          409,
        )
        const id = run(
          "insert into posts(owner,title,body,tags,links,private,repo,project,created,link) values(?,?,?,?,?,?,?,?,?,'')",
          u,
          data.title,
          data.body,
          '',
          JSON.stringify(data.links),
          +data.private,
          data.repo,
          JSON.stringify(repo),
          Date.now(),
        ).lastInsertRowid
        freeze({ id, owner: u }, data.bounty)
        activity(id, u, 'post')
        attach(id, null, pics)
        return { id }
      }
    },
    true,
  ),
)
function requirePost(req, res, next) {
  const p = visible(z.coerce.number().int().positive().parse(req.params.id), req.uid)
  check(p, '未找到求助', 404)
  req.post = p
  req.owner = p.owner === req.uid
  next()
}
app.get('/api/posts/:id', requirePost, (req, res) => {
  const p = req.post,
    u = req.uid
  const events = hydrate(
    all(
      `select e.id,e.user,e.kind,e.created,e.updated,e.redacted,e.pool,e.disputed,e.replyTo,e.parent,e.stage,
 case when redacted=0 then body else '[已折叠]' end body,
 case when redacted=0 then method end method,case when redacted=0 then link end link,case when redacted=0 then links end links,
 case when redacted=0 then pr end pr,case when redacted=0 then knowledge end knowledge,r.at recognized
 from events e left join recognition r on r.event=e.id where e.post=? and kind in ('submit','comment','join','accept','notice','dispute','post','relay') order by e.id`,
      p.id,
    ),
  )
  const files = all(
    "select id,event,name,bytes,mime,1 preview from files where post=? and dm is null and ((mime='image/webp' or (id>cast((select value from meta where key='images-original-v1') as integer) and mime in ('image/png','image/jpeg','image/gif') and digest is not null)) or thumb is not null) and not exists(select 1 from events where id=files.event and redacted!=0)",
    p.id,
  )
  const byId = new Map(events.map((e) => [e.id, e]))
  const attachments = new Map()
  for (const f of files) {
    if (!attachments.has(f.event)) attachments.set(f.event, [])
    attachments.get(f.event).push(f)
  }
  for (const e of events) {
    const parent = byId.get(e.replyTo)
    if (parent && !parent.redacted)
      e.reply = { id: parent.id, name: parent.user.name, body: parent.body.slice(0, 160) }
    e.links = resources(e)
    delete e.link
    e.files = attachments.get(e.id) || []
    e.knowledge = JSON.parse(e.knowledge)
    if (e.method && e.knowledge) delete e.knowledge.method
    if (!Object.keys(e.knowledge || {}).length) e.knowledge = null
    e.pr = pullSnapshot(e.pr)
    if (e.kind === 'submit') {
      e.votes = votesFor(p.id, e.id, u)
      e.sources = sourcesFor(e.id)
      if (e.recognized && [p.owner, e.user.id].includes(u) && !e.redacted)
        e.contact = one('select contact from users where id=?', e.user.id).contact
      if (e.pr)
        e.versions = all(
          'select sha,state,ci,at from pr_history where event=? order by at desc limit 50',
          e.id,
        )
    }
  }
  const summary = summaries([p], u)[0]
  for (const x of summary.pools)
    x.cancellable = req.owner && x.state === 'open' && !cancelBlocked(p.id, x.id)
  res.json({
    ...summary,
    events,
    files,
    paused: paused(p.id),
    repoLocked: events.some((e) => e.pr),
    members:
      p.private && req.owner
        ? all('select user from members where post=?', p.id).map((m) => person(m.user))
        : [],
  })
})

app.get('/api/stream', limit(100), stream)
app.get('/api/posts/:id/stream', limit(100), requirePost, stream)
app.post('/api/posts/:id/invite-link', limit(20), requirePost, (req, res) => {
  const p = req.post
  check(req.owner && p.private, 'Owner only', 403)
  check(p.state === 'open', 'Closed', 409)
  const secret = token()
  run('insert or replace into invitations values(?,?)', p.id, hash(secret))
  res.json({ path: '/invite/' + secret })
})
app.post('/api/invite/:token', limit(30), (req, res) => {
  const id = atomic(() => {
    const p = one(
      "select p.id,p.owner from posts p join invitations i on p.id=i.post where i.digest=? and p.hidden=0 and p.private=1 and p.state='open'",
      hash(req.params.token),
    )
    check(p, 'Invalid invitation / 邀请已失效', 404)
    if (req.uid !== p.owner && run('insert or ignore into members values(?,?)', p.id, req.uid).changes)
      activity(p.id, req.uid, 'join')
    return p.id
  })
  res.json({ id })
})

const contribution = z.strictObject({
  body: z.string().trim().min(1).max(12000),
  method: z.string().trim().max(4000).optional(),
  parent: positive.nullish(),
  replyTo: positive.nullish(),
  pr: positive.optional(),
  knowledge,
  stage: z.enum(['step', 'solution']).default('solution'),
  links,
  ...files,
})
app.post('/api/posts/:id/:action', requirePost, async (req, res) => {
  const { post: p, uid: u, body: b, owner } = req,
    a = req.params.action
  if (a === 'fork') {
    check(p.repo && !JSON.parse(p.project)?.demo)
    const current = await project(u, p.repo, !!p.private)
    check(current.id === JSON.parse(p.project).id, 'Repository changed', 409)
    check(activeSession(req) && visible(p.id, u)?.project === p.project, 'Not found', 404)
    const repo = await gh(u, '/repos/' + p.repo + '/forks', 'POST')
    return res.json({ url: repo.html_url })
  } else if (a === 'sync') {
    const e = one(
      'select id,user,pr from events where redacted=0 and id=? and post=?',
      z.number().int().parse(b.id),
      p.id,
    )
    check(e?.pr && p.repo)
    await syncPull(e, p, req)
    return res.json({ ok: true })
  }
  const creditAction = ['vote', 'accept', 'reject', 'relay', 'submit', 'claim', 'cancel'].includes(a)
  if (creditAction) atomic(() => advance(p.id))
  return execute(
    req,
    res,
    async () => {
      const sub = a === 'submit'
      const input = sub || a === 'comment' ? contribution.parse(b) : null
      let pics,
        pr = null,
        secret
      if (input) {
        check(sub ? !input.replyTo : !input.parent && !input.pr && !input.knowledge?.models)
        if (sub) choosePool(p, input.parent ?? null, u)
        if (a === 'submit') secret = one('select secret from users where id=?', u).secret
        if (secret && p.repo && !input.pr) {
          const m = input.body.match(/https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/pull\/(\d+)/i)
          if (m && m[1].toLowerCase() === p.repo.toLowerCase()) input.pr = Number(m[2])
        }
        if (input.pr) {
          check(p.repo && !JSON.parse(p.project)?.demo, '请从网页关联 PR')
          pr = await pull(u, p, input.pr)
        }
        pics = await images(req, input)
      }
      const repoEdit = a === 'edit' && b.repo !== undefined && !b.id
      if (repoEdit) check(owner, 'Owner only', 403)
      const repo = repoEdit && b.repo ? await project(u, repoName.parse(b.repo), !!p.private) : null
      return () => {
        const fresh = visible(p.id, u)
        check(fresh, 'Not found', 404)
        if (creditAction || a === 'edit') check(!paused(p.id), '人工复核中，请稍后再试', 409)
        if (input) {
          check(
            fresh.repo === p.repo &&
              (!pr || secret === one('select secret from users where id=?', u).secret),
            '仓库已改变',
            409,
          )
          const parent = input.parent ?? null
          const pool = sub ? choosePool(fresh, parent, u) : null
          const kind = sub ? 'submit' : 'comment'
          const reply =
            input.replyTo &&
            one(
              "select user from events where id=? and post=? and redacted=0 and kind in ('comment','submit')",
              input.replyTo,
              p.id,
            )
          check(!input.replyTo || reply, '回复目标无效')
          const fingerprint = hash(
            JSON.stringify([
              normalized(input.body),
              input.method,
              input.links,
              parent,
              input.replyTo,
              pics.map((f) => f.digest),
              input.pr,
            ]),
          )
          check(
            !one(
              'select 1 from events where post=? and user=? and kind=? and fingerprint=? and created>?',
              p.id,
              u,
              kind,
              fingerprint,
              Date.now() - 60000,
            ),
            '请勿重复提交',
            409,
          )
          const id = activity(p.id, u, kind, input.body, '', pr)
          run(
            'update events set pool=?,parent=?,replyTo=?,method=?,stage=?,knowledge=?,links=?,fingerprint=? where id=?',
            pool,
            parent,
            input.replyTo ?? null,
            input.method || '',
            input.stage,
            JSON.stringify(
              input.method ? { ...input.knowledge, method: input.method } : input.knowledge || null,
            ),
            JSON.stringify(input.links),
            fingerprint,
            id,
          )
          if (pr) run('insert into pr_history values(?,?,?,?,?)', id, pr.sha, pr.state, pr.ci, pr.at)
          if (parent) run('insert into sources values(?,?)', id, parent)
          if (sub) {
            run('delete from claims where post=? and user=?', p.id, u)
            joinedCompetition(p.id, u)
          }
          attach(p.id, id, pics)
          alertParticipants(fresh, id, kind, u, reply?.user)
          return { id }
        }
        if (a === 'claim') return claim(fresh, u)
        if (a === 'release') {
          run('delete from claims where post=? and user=?', p.id, u)
          run('update revisions set version=version+1 where post=?', p.id)
          return { ok: true }
        }
        if (a === 'vote')
          return vote(fresh, u, z.number().int().nonnegative().default(0).parse(b.id), {
            direction: b.direction,
            emoji: b.emoji,
          })
        if (a === 'invite') {
          check(owner && fresh.private, 'Owner only', 403)
          check(fresh.state === 'open', 'Closed', 409)
          const member = one('select id from users where name=?', username.parse(b.name))
          check(member && member.id !== u, 'Unknown user', 404)
          if (run('insert or ignore into members values(?,?)', p.id, member.id).changes)
            activity(p.id, u, 'invite')
          return { ok: true }
        }
        if ((a === 'delete' || a === 'edit') && b.id) {
          const e = one(
            'select * from events where post=? and id=? and redacted=0',
            p.id,
            positive.parse(b.id),
          )
          check(e && e.user === u, 'Forbidden', 403)
          check(e.kind === 'comment', '已提交的成果不可改写', 409)
          if (a === 'delete') run('update events set redacted=2 where id=?', e.id)
          else {
            run(
              'update events set body=?,updated=? where id=?',
              z.string().trim().min(1).max(12000).parse(b.body),
              Date.now(),
              e.id,
            )
            alertParticipants(fresh, e.id, 'edit', u)
          }
          return { ok: true }
        }
        if (a === 'save') {
          if (!run('delete from saves where post=? and user=?', p.id, u).changes)
            run('insert into saves values(?,?)', p.id, u)
          return { ok: true }
        }
        if (a === 'report') {
          const reason = z.string().trim().min(2).max(500).parse(b.reason)
          const event = z
            .number()
            .int()
            .nonnegative()
            .parse(b.id || 0)
          check(
            !event ||
              one(
                "select 1 from events where id=? and post=? and kind in ('submit','comment')",
                event,
                p.id,
              ),
          )
          run(
            'insert or ignore into reports(post,event,reporter,reason,created) values(?,?,?,?,?)',
            p.id,
            event,
            u,
            reason,
            Date.now(),
          )
          return {
            ok: true,
            report: one('select id from reports where post=? and event=? and reporter=?', p.id, event, u)
              .id,
          }
        }
        check(['accept', 'reject', 'relay', 'remove', 'edit', 'cancel'].includes(a), 'Not found', 404)
        check(owner, '仅求助者可以操作', 403)
        if (a === 'cancel') return cancel(fresh, positive.parse(b.pool))
        if (a === 'relay') {
          const pool = freeze(fresh, bounty.parse(b.bounty), positive.parse(b.parent))
          activity(p.id, u, 'relay', String(b.parent))
          return { pool }
        }
        if (a === 'remove') {
          check(
            fresh.private &&
              !one(
                "select 1 from events where post=? and user=? and kind='submit' and redacted=0",
                p.id,
                positive.parse(b.id),
              ),
            '不能移除已提交成果的协作者',
            409,
          )
          check(run('delete from members where post=? and user=?', p.id, b.id).changes)
          activity(p.id, u, 'remove')
          return { ok: true }
        }
        if (a === 'edit') {
          const data = postShape
            .pick({ repo: true, title: true, body: true, tags: true, links: true })
            .partial()
            .parse(b)
          for (const field of Object.keys(data)) if (!Object.hasOwn(b, field)) delete data[field]
          const onlyRepo = repoEdit && Object.keys(data).length === 1
          check(
            fresh.state === 'open' &&
              !one(
                "select 1 from events where post=? and kind='submit' and (?=0 or pr is not null)",
                p.id,
                +onlyRepo,
              ) &&
              !one('select 1 from votes where post=?', p.id),
            '已产生投票或成果，无法修改',
            409,
          )
          run(
            'update posts set title=?,body=?,tags=?,links=?,repo=?,project=?,updated=? where id=?',
            data.title ?? fresh.title,
            data.body ?? fresh.body,
            fresh.tags,
            data.links ? JSON.stringify(data.links) : fresh.links,
            data.repo ?? fresh.repo,
            data.repo === undefined ? fresh.project : JSON.stringify(repo),
            Date.now(),
            p.id,
          )
          return { ok: true }
        }
        return review(fresh, positive.parse(b.id), a === 'accept')
      }
    },
    ['relay', 'cancel'].includes(a),
  )
})

// Admin page. Accounts with users.admin=1 run the same operator actions as
// server/moderate.js from the website. Everything is recorded in admin_log.
const adminOnly = (req, res, next) => {
  check(isAdmin(req.uid), 'Not found', 404)
  next()
}
const adminId = z.coerce.number().int().positive()
const userRow = (u) => ({
  ...person(u.id),
  balance: u.balance,
  frozen: u.frozen,
  banned: !!u.banned,
  admin: !!u.admin,
  trusted: u.reputation >= rules.reputation,
})
app.get('/api/admin', adminOnly, (req, res) => {
  const q = queues()
  const target = (r) =>
    r.event
      ? one('select body,method from events where id=? and post=?', r.event, r.post)
      : one('select title,body from posts where id=?', r.post)
  const withContent = (rows) =>
    rows.map((r) => {
      const c = target(r) || {}
      const author = contentAuthor(r)
      return {
        ...r,
        author: author ? person(author) : null,
        mine: author === req.uid,
        title: c.title || '',
        body: (c.body || '').slice(0, 1200),
      }
    })
  const now = Date.now()
  res.json({
    stats:
      one(`select (select count(*) from users) users,(select count(*) from users where banned=1) banned,
 (select count(*) from posts) posts,(select count(*) from posts where hidden=1) hidden,
 (select count(*) from users where admin=1) admins`),
    credit: withContent(q.credit).map((r) => ({
      ...r,
      votes: (({ validUp, validDown, up, down }) => ({ validUp, validDown, up, down }))(
        votesFor(r.post, r.event, 0),
      ),
      canPenalize:
        r.status === 'proposed' && (r.appealStatus === 'open' || now >= r.reviewed + rules.appeal),
    })),
    reports: withContent(q.reports),
    appeals: withContent(q.appeals),
    dm: q.dm.map((d) => ({ ...d, sender: person(d.sender), body: d.body.slice(0, 600) })),
    admins: all('select id from users where admin=1').map((u) => person(u.id)),
    log: all('select * from admin_log order by id desc limit 50').map((l) => ({
      ...l,
      admin: l.admin ? person(l.admin) : null,
    })),
  })
})
app.get('/api/admin/users', adminOnly, (req, res) => {
  const q = z
    .string()
    .trim()
    .max(40)
    .default('')
    .parse(req.query.q ?? '')
  const rows = /^\d+$/.test(q)
    ? all('select * from users where id=?', +q)
    : q
      ? all(
          "select * from users where name like ? escape '\\' order by id limit 30",
          '%' + q.replace(/[\\%_]/g, '\\$&') + '%',
        )
      : all('select * from users order by id desc limit 30')
  res.json({ users: rows.map(userRow) })
})
app.post('/api/admin/users/:id', limit(60), adminOnly, (req, res) => {
  const id = adminId.parse(req.params.id)
  const { action } = z
    .object({ action: z.enum(['ban', 'unban', 'seed', 'admin', 'unadmin']) })
    .parse(req.body)
  atomic(() => userAction(id, action, req.uid))
  res.json({ user: userRow(one('select * from users where id=?', id)) })
})
app.post('/api/admin/reports/:id', limit(60), adminOnly, (req, res) => {
  const id = adminId.parse(req.params.id)
  const { action } = z
    .object({
      action: z.enum([
        'clear',
        'quality',
        'propose',
        'penalize',
        'dismiss',
        'redact',
        'restore',
        'uphold',
      ]),
    })
    .parse(req.body)
  res.json(atomic(() => reviewReport(id, action, req.uid)))
})
app.post('/api/admin/posts/:id', limit(60), adminOnly, (req, res) => {
  const id = adminId.parse(req.params.id)
  const { action, event } = z
    .object({ action: z.enum(['takedown', 'refund']), event: z.number().int().min(0).default(0) })
    .parse(req.body)
  res.json(atomic(() => (action === 'refund' ? refundPost(id, req.uid) : takedown(id, event, req.uid))))
})
app.post('/api/admin/dm/:id', limit(60), adminOnly, (req, res) => {
  const id = adminId.parse(req.params.id)
  const { action } = z.object({ action: z.enum(['hide', 'restore']) }).parse(req.body)
  res.json(atomic(() => dmAction(id, action, req.uid)))
})
app.get('/health', (_, res) => res.json({ ok: true }))
app.use('/sitemap.xml', limit(90))
app.use(/^\/(?:(?:zh|en)\/)?(post|work|user)\/\d+\.png$/, limit(50))
publicPages(app)
app.use('/assets', express.static('dist/assets', { immutable: true, maxAge: '1y' }))
app.use(express.static('dist'))
app.get(
  // Personal views. Public landing pages and public posts are rendered in public.js.
  /^\/(?:(?:post|user|work)\/[1-9]\d{0,14}|invite\/[a-f0-9]{48}|mine|saved|account|admin|messages(?:\/[1-9]\d{0,14})?|settings|notifications|inbox|login)\/?$/,
  (_, res) =>
    res
      .set({ 'Cache-Control': 'private,no-store', 'X-Robots-Tag': 'noindex' })
      .sendFile('index.html', { root: 'dist' }),
)
app.use(errors)
const server = app.listen(Number(env.PORT || 3000), env.HOST || '127.0.0.1', () =>
  console.log('OwQ listening on', env.PORT || 3000),
)
server.keepAliveTimeout = 65000
server.headersTimeout = 66000
let stopping = false
function shutdown() {
  if (stopping) return
  stopping = true
  closeStreams()
  server.closeIdleConnections?.()
  const force = setTimeout(() => {
    try {
      close()
    } catch {}
    process.exit(0)
  }, 4000)
  force.unref()
  server.close(() => {
    try {
      close()
    } catch {}
    process.exit(0)
  })
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, shutdown)
