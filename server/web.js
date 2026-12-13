import { multipart } from './storage.js'
import { stream, settings, alertParticipants } from './updates.js'
import { search, rank, knowledge, sourcesFor } from './discovery.js'
import { showcase } from './showcase.js'
import { awards, allocation } from './allocation.js'
import { migrate, indexContent, activeSession } from './store.js'
import { webhook, drain, evaluate, queue } from './automation.js'
import { uploads, download } from './storage.js'
import { publicPages, community, invalidateFunds } from './public.js'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { randomUUID, scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { verifyMessage, getAddress } from 'ethers'
import { z } from 'zod'
import { check, token, hash, equal, errors, env, sandbox, normalized } from './common.js'
import { one, all, run, atomic, activity, access, visible, person, summaries } from './store.js'
import { oauth, githubEnabled, project, gh, pull, syncPull } from './connect.js'
import { assist } from './models.js'
import { seed } from './seed.js'
const app = express(),
  demo = env.DEMO === '1',
  secure = env.ORIGIN?.startsWith('https://') || false
const preview = demo && env.CLOUD_PREVIEW === '1'
const cookieOptions = preview
  ? { path: '/', secure: true, sameSite: 'none', partitioned: true }
  : { path: '/', secure, sameSite: 'lax' }
if (demo) {
  check(sandbox)
  migrate()
  seed()
}
migrate()
if (demo) showcase()
indexContent()
setInterval(() => drain().catch(() => console.warn('Worker unavailable')), 1000).unref()
setInterval(() => {
  try {
    run('delete from github_flow where expires<=?', Date.now())
    run('delete from post_requests where created<?', Date.now() - 86400000)
    run('delete from ai_cache where expires<=?', Date.now())
    run('delete from sessions where expires<=?', Date.now())
  } catch {
    console.warn('Maintenance deferred')
  }
}, 3600000).unref()
if (!sandbox) check(secure && !demo, 'HTTPS required')
if (env.PROXY_HOPS) app.set('trust proxy', Number(env.PROXY_HOPS))
app.use(
  helmet({
    xFrameOptions: preview ? false : undefined,
    contentSecurityPolicy: {
      directives: {
        'upgrade-insecure-requests': secure ? [] : null,
        'default-src': ["'self'"],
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
  limit(240),
  (req, res, next) => {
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
    req.uid = one('select user from sessions where id=? and expires>?', req.sid, Date.now())?.user || 0
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      req.path !== '/github' &&
      !req.path.startsWith('/auth/')
    )
      check(req.uid, 'Sign in / 请先登录', 401)
    next()
  },
  (req, res, next) => {
    // Reserve the larger JSON allowance for endpoints accepting files.
    const uploadRoute = /^\/posts(?:\/\d+\/(?:submit|comment))?\/?$/i.test(req.path)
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
settings(app, limit)
app.post('/api/polish', limit(8), async (req, res) => {
  const body = z.string().trim().min(2).max(8000).parse(req.body.body)
  const valid = () => activeSession(req)
  const text = await assist(null, 'polish', { body }, req.body.en ? 'English' : 'Chinese', {
    user: req.uid,
    valid,
  })
  check(valid(), 'Session expired', 401)
  check(text.length <= 8000, 'Edited text too long', 422)
  res.json({ text })
})
app.post('/api/security/set-password', limit(4), async (req, res) => {
  const pass = z.string().min(10).max(128).parse(req.body.next),
    salt = token()
  const encoded = salt + ':' + (await derive(pass, salt))
  check(
    activeSession(req) &&
      run(
        'update users set password=? where id=? and password is null and github is not null',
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
      next: z.string().min(10).max(128),
    })
    .parse(req.body)
  const salt = token(),
    encoded = salt + ':' + (await derive(next, salt))
  atomic(() => {
    const row = one('select id,recovery from users where name=?', name)
    check(equal(hash(code), row?.recovery), 'Invalid recovery credentials', 401)
    run(
      'update users set recovery=null,password=?,challenge=null,secret=null,github=null,login=null where id=?',
      encoded,
      row.id,
    )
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
      `select r.id,r.post,r.event,r.status,r.reviewed,a.status appeal from reports r join posts p on p.id=r.post left join events e on e.id=r.event left join appeals a on a.report=r.id where r.status in ('redact','restore') and (case when r.event=0 then p.owner else e.user end)=? order by r.reviewed desc limit 100`,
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
        `select 1 from reports r join posts p on p.id=r.post left join events e on e.id=r.event where r.id=? and r.status='redact' and (case when r.event=0 then p.owner else e.user end)=?`,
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
      .object({ name: username, password: z.string().min(10).max(128) })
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
const wallet = (u) => (sandbox ? 'sandbox-' + u : one('select wallet from users where id=?', u)?.wallet)
app.post('/api/challenge', (req, res) => {
  const message = `Verify OwQ testnet payout and refund wallet only\nSite ${env.ORIGIN}\nUser ${req.uid}\nNonce ${token()}`
  run('update users set challenge=?,expires=? where id=?', message, Date.now() + 300000, req.uid)
  res.json({ message })
})
app.post('/api/wallet', (req, res) => {
  const u = one('select challenge,expires from users where id=?', req.uid)
  check(!sandbox && u.challenge && u.expires > Date.now())
  let address
  try {
    address = getAddress(req.body.address)
    check(verifyMessage(u.challenge, req.body.signature) === address)
  } catch {
    check(false, 'Invalid signature / 钱包签名无效')
  }
  check(!/^0x0{40}$/i.test(address), 'Invalid address')
  run('update users set wallet=?,challenge=null where id=?', address, req.uid)
  res.json({ address })
})
const feed =
  `select e.id,e.user,e.kind,e.created,e.post,p.title,p.private,
    case when e.kind='submit' then e.id else target.id end as result,
    target.user as recipient,a.cents
    from events e join posts p on e.post=p.id
    left join events target on e.kind in ('accept','award') and target.id=cast(e.body as integer)
      and target.kind='submit' and target.post=p.id and target.redacted=0
    left join awards a on e.kind='award' and a.event=target.id
    where e.redacted=0 and ` + access
const hydrate = (rows) => {
  const users = new Map(
    all(
      'select id,name,avatar,login from users where id in (select value from json_each(?))',
      JSON.stringify([...new Set(rows.map((e) => e.user))]),
    ).map((x) => [x.id, x]),
  )
  return rows.map((e) => ({ ...e, user: users.get(e.user) }))
}
app.get('/api/home', (req, res) => {
  const u = req.uid
  const recent = hydrate(all(feed + ' and p.private=0 order by e.created desc limit 24', u, u))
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
        registered: !!one('select 1 from users where id=? and password is not null', u),
        wallet: wallet(u),
        seen: one('select seen from users where id=?', u).seen,
      }
    : null
  const tags = new Map()
  for (const p of all(
    'select tags from posts where hidden=0 and private=0 order by created desc limit 400',
  ))
    for (const t of p.tags.split(',')) if (t) tags.set(t, (tags.get(t) || 0) + 1)
  res.json({
    me,
    demo,
    sandbox,
    githubEnabled,
    install: githubEnabled ? env.GH_INSTALL : null,
    ai: !!env.AI_KEY,
    decision: !!env.DECISION_KEY,
    recent,
    bubbles: all(
      "select id,title from posts where hidden=0 and private=0 and state='open' order by created desc,id desc limit 6",
    ),
    inbox,
    tags: [...tags].sort((a, b) => b[1] - a[1]).slice(0, 10),
  })
})
app.post('/api/seen', (req, res) => {
  run('update users set seen=? where id=?', Date.now(), req.uid)
  res.json({})
})
app.get('/api/users/:id', async (req, res) => {
  const u = req.uid,
    id = z.coerce.number().int().positive().parse(req.params.id),
    user = person(id)
  check(user, 'Not found', 404)
  const trust = await community(id)
  check(!u || activeSession(req), 'Session expired', 401)
  if (
    u !== id &&
    !one(
      'select 1 from events e join posts p on p.id=e.post where e.user=? and e.redacted=0 and ' +
        access +
        ' limit 1',
      id,
      u,
      u,
    )
  )
    user.login = null
  const rows = all(
    `select count(*) over() as total,count(r.event) over() as acceptedCount,p.id,p.private,p.title,e.id as result,r.event is not null as accepted,a.event is not null as awarded,p.mode,coalesce(a.cents/100.0,p.price) price,e.created,e.stage,substr(e.body,1,160) excerpt from events e join posts p on p.id=e.post left join recognition r on e.id=r.event left join awards a on a.event=e.id where e.redacted=0 and ` +
      access +
      " and e.user=? and e.kind='submit' order by e.created desc,e.id desc limit 60",
    u,
    u,
    id,
  )
  res.json({
    user,
    published: all(
      'select p.id,p.title,p.created from posts p where ' +
        access +
        ' and owner=? order by created desc limit 30',
      u,
      u,
      id,
    ),
    count: rows[0]?.total ?? 0,
    trust,
    accepted: rows[0]?.acceptedCount ?? 0,
    results: rows.map(({ total, acceptedCount, ...result }) => result),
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
      tag: z.string().optional(),
      offset: z.coerce.number().int().nonnegative().default(0),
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
    filters.push("instr(','||tags||',',','||?||',')>0")
    args.push(tag)
  }
  if (status) {
    filters.push('state=?')
    args.push(status)
  }
  if (tab === 'paid') filters.push("price>0 and accepted is null and state='open'")
  if (tab === 'free') filters.push('price=0')
  if (tab === 'direct' || tab === 'escrow') {
    filters.push('mode=?')
    args.push(tab)
  }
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
const url = z
  .string()
  .trim()
  .max(800)
  .refine((s) => {
    if (!s) return true
    try {
      const u = new URL(s)
      return u.protocol === 'https:' && !u.username && !u.password
    } catch {
      return false
    }
  })
  .default('')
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
function withFiles(parsed, req) {
  if (req.files?.length) {
    check(!parsed.file && !parsed.files?.length)
    parsed.files = req.files.map((f) => ({
      name: file.shape.name.parse(f.originalname),
      buffer: f.buffer,
    }))
  }
  return parsed
}
const attachments = { file: file.optional(), files: z.array(file).max(8).optional() }
const attach = (post, event, items) => {
  for (const f of items) {
    if (f.key)
      check(run('delete from pending_objects where key=?', f.key).changes, 'Object expired', 409)
    run(
      'insert into files(post,event,name,data,objectKey,thumb,digest,bytes) values(?,?,?,?,?,?,?,?)',
      post,
      event,
      f.name,
      f.data,
      f.key,
      f.thumb,
      f.digest,
      f.bytes,
    )
  }
}
app.get('/api/files/:id', async (req, res) => {
  const allowed = () =>
    one(
      'select post,name,objectKey,digest,bytes from files where id=? and not exists(select 1 from events where id=files.event and redacted=1)',
      req.params.id,
    )
  const f = allowed()
  check(f && visible(f.post, req.uid), 'Not found', 404)
  const bytes = f.objectKey
    ? await download(f.objectKey)
    : one('select data from files where id=?', req.params.id).data
  check(
    !f.digest || (bytes.length === f.bytes && hash(bytes) === f.digest),
    'Attachment integrity check failed',
    502,
  )
  check((!req.uid || activeSession(req)) && visible(f.post, req.uid) && allowed(), 'Not found', 404)
  res.set({
    'Content-Disposition':
      "attachment; filename*=UTF-8''" + encodeURIComponent(f.name).replace(/'/g, '%27'),
    'Content-Type': 'application/octet-stream',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  })
  res.end(bytes)
})
const repoName = z
  .string()
  .max(140)
  .regex(/^([\w-]+\/[\w.-]+)?$/)
  .refine((s) => !s.endsWith('/..') && !s.endsWith('/.'))
  .default('')
const postShape = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(2).max(8000),
  link: url,
  ...attachments,
  repo: repoName,
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(22)
        .regex(/^[^,，\n]+$/),
    )
    .max(6)
    .default([]),
  private: z.boolean().default(false),
  terms: z.string().trim().max(500).optional(),
  mode: z.enum(['free', 'direct', 'escrow']),
  price: z.number().int().min(0).max(100000).default(0),
})
app.post('/api/posts', limit(20), async (req, res) => {
  const p = withFiles(postShape.parse(req.body), req),
    u = req.uid
  check((p.mode === 'free') === (p.price === 0))
  const escrow = p.mode === 'escrow',
    refund = escrow ? wallet(u) : null
  check(!escrow || refund, 'Verify a refund wallet first / 请先验证退款钱包')
  const key = z
    .string()
    .regex(/^[a-zA-Z0-9_.-]{8,100}$/)
    .optional()
    .parse(req.get('Idempotency-Key'))
  const digest =
    key &&
    hash(
      JSON.stringify(
        req.files?.length
          ? { ...p, files: p.files.map((f) => ({ name: f.name, digest: hash(f.buffer) })) }
          : p,
      ),
    )
  function replay() {
    if (!key) return
    const original = one('select digest,post from post_requests where user=? and key=?', u, key)
    if (!original) return
    check(original.digest === digest && visible(original.post, u), 'Idempotency key conflict', 409)
    return original.post
  }
  const previous = replay()
  if (previous) return res.json({ id: previous })
  const repoToken = p.repo && one('select secret from users where id=?', u).secret
  const projectData = p.repo ? await project(u, p.repo, p.private) : null
  const attachment = await uploads(p, true)
  const id = atomic(() => {
    check(activeSession(req), 'Session expired', 401)
    const existing = replay()
    if (existing) return existing
    check(
      !p.repo || one('select 1 from users where id=? and secret=?', u, repoToken),
      'GitHub account changed',
      409,
    )
    check(!refund || refund === wallet(u), 'Wallet changed', 409)
    const id = run(
      'insert into posts(owner,title,body,tags,link,mode,price,private,repo,project,created,orderId,payMode,refund) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      u,
      p.title,
      p.body,
      [...new Set(p.tags)].join(','),
      p.link,
      p.mode,
      p.price,
      +p.private,
      p.repo,
      JSON.stringify(projectData),
      Date.now(),
      escrow ? randomUUID() : null,
      escrow ? env.PAY_MODE : null,
      refund,
    ).lastInsertRowid
    if (key) run('insert into post_requests values(?,?,?,?,?)', u, key, digest, id, Date.now())
    if (p.price) run('update posts set terms=? where id=?', p.terms || p.body, id)
    const event = activity(id, u, 'post')
    attach(id, null, attachment)
    evaluate(visible(id, u), event, 'post', u)
    return id
  })
  res.json({ id })
})
async function payment(p, action, data = {}) {
  check(p.orderId && p.payMode === env.PAY_MODE, 'Payment mode mismatch', 409)
  let r
  try {
    r = await fetch((env.PAY_URL || 'http://127.0.0.1:3901') + '/internal/' + p.orderId + '/' + action, {
      method: 'POST',
      headers: {
        'X-OwQ-Mode': env.PAY_MODE,
        Authorization: 'Bearer ' + env.PAY_SECRET,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
  } catch {}
  check(r, 'Payment service offline / 支付服务不可用', 503)
  const result = await r.json()
  check(r.ok, result?.error || 'Payment error', r.status)
  if (result)
    check(
      result.mode === env.PAY_MODE &&
        result.id === p.orderId &&
        result.cents === p.price * 100 &&
        result.refund === p.refund,
      'Order mismatch',
      409,
    )
  if (action !== 'read') invalidateFunds()
  return result
}
function requirePost(req, res, next) {
  const p = visible(z.coerce.number().int().positive().parse(req.params.id), req.uid)
  check(p, 'Not found / 未找到需求', 404)
  req.post = p
  req.owner = p.owner === req.uid
  next()
}
app.get('/api/posts/:id', requirePost, async (req, res) => {
  const p = req.post,
    u = req.uid
  let order = null,
    ledger = null
  if (p.orderId)
    try {
      const r = (ledger = await payment(p, 'read'))
      if (r)
        order = {
          state: r.state,
          entries: r.entries.map(({ state, at }) => ({ state, at })),
          ...(req.owner ? { address: r.address, amount: r.amount, refund: r.refund, id: r.id } : {}),
        }
    } catch {
      order = { state: 'offline', entries: [] }
    }
  const fresh = visible(p.id, u)
  check(fresh && (!u || activeSession(req)), 'Not found', 404)
  if (
    p.orderId &&
    (fresh.decision !== p.decision || fresh.accepted !== p.accepted || fresh.state !== p.state)
  ) {
    order = { state: 'offline', entries: [] }
    ledger = null
  }
  const events = hydrate(
    all(
      "select e.id,e.updated,e.replyTo,e.user,e.kind,e.body,e.link,e.pr,e.created,e.stage,e.parent,e.redacted,case when e.redacted=0 then e.knowledge end knowledge,(select value from meta where key='art-'||e.id) art,r.at as recognized from events e left join recognition r on e.id=r.event where e.post=? order by e.created,e.id",
      p.id,
    ),
  ).map((e) => ({
    ...e,
    pr: JSON.parse(e.pr),
    knowledge: JSON.parse(e.knowledge),
    ...(e.kind === 'submit' && !e.redacted
      ? {
          sources: sourcesFor(e.id),
          versions: e.pr
            ? all('select sha,state,ci,at from pr_history where event=? order by at desc limit 50', e.id)
            : [],
        }
      : {}),
  }))
  if (ledger) {
    const mine = (id) => req.owner || events.some((e) => e.id === id && e.user.id === u && !e.redacted)
    if (req.owner || (fresh.accepted && mine(fresh.accepted))) order.tx = ledger.tx
    order.payouts = ledger.payouts.map(({ event, cents, tx }) => ({
      event,
      cents,
      confirmed: !!tx,
      ...(mine(event) ? { tx } : {}),
    }))
  }
  res.json({
    ...summaries([fresh], u)[0],
    insights: Object.fromEntries(
      all(
        "select kind,value from insights where post=? and (kind!='related' or exists(select 1 from posts where hidden=0 and private=0 and id=insights.value))",
        p.id,
      ).map((x) => [x.kind, x.value]),
    ),
    order,
    events,
    files: all(
      'select id,event,name,digest,bytes,thumb is not null preview from files where post=? and not exists(select 1 from events where id=files.event and redacted=1)',
      p.id,
    ),
    members: p.private
      ? all('select user from members where post=?', p.id).map((e) => person(e.user))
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

function invalidateText(id) {
  run('delete from insights where post=?', id)
  run('delete from ai_cache where post=?', id)
  run("update work set generation=generation+1 where post=? and kind not like 'github-%'", id)
}
// JSON and multipart submissions of the same bytes share an identity.
function workFingerprint(body, link, pr, knowledge, digests) {
  return hash(
    JSON.stringify([
      normalized(body),
      link,
      pr,
      digests.length > 1 ? digests.sort() : (digests[0] ?? null),
      ...(knowledge ? [knowledge] : []),
    ]),
  )
}
function checkDuplicate(post, user, event, fingerprint, after = 0) {
  check(
    !one(
      'select 1 from events where post=? and user=? and fingerprint=? and id!=? and created>? and redacted=0',
      post,
      user,
      fingerprint,
      event,
      after,
    ),
    'Duplicate contribution / 内容已提交',
    409,
  )
}
const changes = new Set()
app.post('/api/posts/:id/edit', limit(30), requirePost, (req, res) => {
  const { post: p, uid } = req
  const data = z
    .object({
      title: postShape.shape.title.optional(),
      body: z.string().trim().min(1).max(8000).optional(),
      tags: postShape.shape.tags.removeDefault().optional(),
      id: z.number().int().positive().optional(),
    })
    .strict()
    .parse(req.body)
  check(!p.decision, 'Processing', 409)
  atomic(() => {
    if (data.id) {
      const e = one(
        "select * from events where id=? and post=? and kind in ('comment','submit') and redacted=0",
        data.id,
        p.id,
      )
      check(e && e.user === uid, 'Author only', 403)
      check(data.body && !data.tags && !data.title)
      const fp =
        e.kind === 'submit'
          ? workFingerprint(
              data.body,
              e.link,
              JSON.parse(e.pr)?.number,
              JSON.parse(e.knowledge),
              all('select digest from files where event=?', e.id).map((f) => f.digest),
            )
          : e.fingerprint &&
            hash('comment:' + (e.replyTo ? e.replyTo + ':' : '') + normalized(data.body))
      if (fp) checkDuplicate(p.id, uid, e.id, fp, e.kind === 'submit' ? 0 : Date.now() - 60000)
      run('update events set body=?,updated=?,fingerprint=? where id=?', data.body, Date.now(), fp, e.id)
      alertParticipants(p, e.id, 'edit', uid)
    } else {
      check(req.owner, 'Author only', 403)
      check(Object.keys(data).length && (data.body == null || data.body.length >= 2))
      run(
        'update posts set title=?,body=?,tags=?,updated=? where id=?',
        data.title ?? p.title,
        data.body ?? p.body,
        data.tags ? [...new Set(data.tags)].join(',') : p.tags,
        Date.now(),
        p.id,
      )
    }
    invalidateText(p.id)
  })
  res.json({ ok: true })
})
app.post('/api/posts/:id/delete', limit(30), requirePost, async (req, res) => {
  const { post: p, uid } = req
  const { id } = z.object({ id: z.number().int().positive().optional() }).strict().parse(req.body)
  check(!p.decision, 'Processing', 409)
  if (id) {
    atomic(() => {
      const e = one(
        "select * from events where id=? and post=? and kind in ('comment','submit') and redacted=0",
        id,
        p.id,
      )
      check(e && e.user === uid, 'Author only', 403)
      check(!one('select 1 from recognition where event=?', id), 'Accepted work', 409)
      run(
        "update events set body='[已删除 / Deleted]',redacted=1,knowledge=null,pr=null,link='',fingerprint=null where id=?",
        id,
      )
      run('delete from mentions where event=?', id)
      invalidateText(p.id)
    })
  } else {
    check(req.owner, 'Owner only', 403)
    check(!p.accepted && !changes.has(p.id), 'Processing', 409)
    changes.add(p.id)
    try {
      check(
        !one("select 1 from events where post=? and kind='submit' and redacted=0", p.id),
        'Has contributions',
        409,
      )
      if (p.orderId) {
        const order = await payment(p, 'read')
        check(
          !order || order.state === 'cancelled',
          'Cancel an unpaid order first / 请先取消未入金订单',
          409,
        )
      }
      atomic(() => {
        check(activeSession(req), 'Session expired', 401)
        check(
          run(
            "update posts set hidden=1 where id=? and hidden=0 and decision is null and accepted is null and not exists(select 1 from events where post=? and kind='submit' and redacted=0)",
            p.id,
            p.id,
          ).changes,
          'Conflict',
          409,
        )
        invalidateText(p.id)
      })
    } finally {
      changes.delete(p.id)
    }
  }
  res.json({ ok: true })
})

function finalize(p, decision, parts) {
  atomic(() => {
    const changed = run(
      "update posts set state=?,accepted=?,decision=null where id=? and state='open' and accepted is null and decision is ?",
      parts.length ? 'open' : 'cancelled',
      parts[0]?.id || null,
      p.id,
      p.orderId ? decision : null,
    ).changes
    if (!changed) return
    if (!parts.length) activity(p.id, p.owner, 'cancel')
    for (const part of parts) {
      run('insert into awards values(?,?,?)', p.id, part.id, part.cents)
      activity(p.id, p.owner, 'award', String(part.id))
      evaluate(p, part.id, 'award', part.user)
    }
  })
}
async function decide(req, decision) {
  const p = req.post
  check(
    !p.accepted && (!p.decision || p.decision === decision),
    'Reward already assigned or processing',
    409,
  )
  const parts = awards(decision, p.price * 100).map((part) => {
    const e = one(
      "select user,dest from events e join recognition r on e.id=r.event where e.post=? and e.kind='submit' and e.id=? and e.redacted=0 and e.user!=?",
      p.id,
      part.id,
      p.owner,
    )
    check(e, 'Accept before awarding / 请先采纳该成果', 409)
    if (p.orderId)
      check(e.dest && e.dest.toLowerCase() !== p.refund.toLowerCase(), 'Check payout wallet', 409)
    return { ...part, ...e }
  })
  if (!p.orderId) return finalize(p, decision, parts)
  if (!p.decision) {
    const r = await payment(p, 'read')
    check(
      r?.state === 'funded' || (!parts.length && (!r || ['creating', 'waiting'].includes(r.state))),
      'Funding required or paused',
      409,
    )
    atomic(() => {
      check(activeSession(req), 'Session expired', 401)
      check(
        run(
          "update posts set decision=? where id=? and hidden=0 and decision is null and accepted is null and state='open'",
          decision,
          p.id,
        ).changes,
        'Conflict',
        409,
      )
    })
  }
  let result
  try {
    result = await payment(p, 'decide', {
      decision,
      dest: parts[0]?.dest,
      destinations: parts.map((x) => x.dest),
      cents: p.price * 100,
      refund: p.refund,
    })
  } catch (e) {
    // Never unlock an ambiguous intent. Only a confirmed refusal without a ledger decision is reversible.
    if (e.codeHTTP === 409 || e.codeHTTP === 400) {
      const current = await payment(p, 'read')
      if (current && !current.decision)
        run(
          "update posts set decision=null where id=? and decision=? and state='open' and accepted is null",
          p.id,
          decision,
        )
    }
    throw e
  }
  check(
    result?.decision === decision &&
      (parts.length ? ['paid', 'sending'] : ['refunded', 'cancelled', 'sending']).includes(result.state),
    'Reconciliation required',
    409,
  )
  finalize(p, decision, parts)
}
app.post('/api/posts/:id/:action', requirePost, async (req, res) => {
  const u = req.uid,
    p = req.post,
    a = req.params.action,
    b = req.body,
    owner = req.owner
  if (a === 'reconcile') {
    check(owner && p.orderId && !sandbox, 'Unavailable', 403)
    await payment(p, 'reconcile')
  } else if (a === 'translate') {
    check(!p.private && env.AI_KEY, 'Unavailable', 403)
    const kind = b.en ? 'en' : 'zh'
    if (
      !one('select 1 from insights where post=? and kind=?', p.id, kind) &&
      !one('select 1 from work where post=? and kind=?', p.id, kind)
    )
      queue(p.id, kind)
  } else if (a === 'report') {
    const reason = z.string().trim().min(2).max(500).parse(b.reason)
    const event = z
      .number()
      .int()
      .nonnegative()
      .parse(b.id || 0)
    check(
      !event ||
        one("select 1 from events where id=? and post=? and kind in ('submit','comment')", event, p.id),
    )
    run(
      'insert or ignore into reports(post,event,reporter,reason,created) values(?,?,?,?,?)',
      p.id,
      event,
      u,
      reason,
      Date.now(),
    )
    return res.json({
      ok: true,
      report: one('select id from reports where post=? and event=? and reporter=?', p.id, event, u).id,
    })
  } else if (a === 'remove') {
    check(owner && p.private, 'Owner only', 403)
    const member = z.number().int().positive().parse(b.id)
    if (
      p.orderId &&
      one("select 1 from events where user=? and post=? and kind='submit'", member, p.id)
    ) {
      const order = await payment(p, 'read')
      check(
        order && ['paid', 'refunded', 'cancelled'].includes(order.state),
        'Pending bounty / 请先处理悬赏',
        409,
      )
      check(activeSession(req) && visible(p.id, u), 'Session expired', 401)
    }
    check(run('delete from members where post=? and user=?', p.id, member).changes)
    activity(p.id, u, 'remove')
  } else if (a === 'save') {
    if (!run('delete from saves where post=? and user=?', p.id, u).changes)
      run('insert into saves values(?,?)', p.id, u)
  } else if (a === 'assist') {
    check(!p.private, 'Private AI disabled', 403)
    check(env.AI_KEY, 'AI disabled', 503)
    const action = z.enum(['review', 'translate', 'plan']).parse(b.action)
    const data = {
      title: p.title,
      body: p.body.slice(0, action === 'review' ? 2000 : 5400),
      submissions:
        action === 'review'
          ? all(
              "select id,substr(body,1,500) body from events where post=? and redacted=0 and kind='submit' order by id desc limit 8",
              p.id,
            )
          : [],
    }
    const language = b.en ? 'English' : 'Chinese'
    const valid = () =>
      activeSession(req) &&
      visible(p.id, u) &&
      data.submissions.every((e) => one('select 1 from events where id=? and redacted=0', e.id))
    const value = await assist(p.id, action, data, language, { user: u, valid })
    check(valid(), 'Not found', 404)
    return res.json({ value })
  } else if (a === 'fork') {
    check(p.repo)
    const current = await project(u, p.repo, !!p.private)
    check(current.id === JSON.parse(p.project).id, 'Repository changed', 409)
    check(activeSession(req) && visible(p.id, u), 'Not found', 404)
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
  } else if (a === 'invite') {
    check(owner && p.private, 'Owner only', 403)
    check(p.state === 'open', 'Closed', 409)
    const member = one('select id from users where name=?', username.parse(b.name))
    check(member && member.id !== u, 'User not found / 找不到用户')
    if (run('insert or ignore into members values(?,?)', p.id, member.id).changes)
      activity(p.id, u, 'invite', b.name)
  } else {
    check(p.state === 'open', 'Closed / 已关闭', 409)
    if (a === 'accept') {
      check(owner, 'Owner only', 403)
      const event = z.number().int().positive().parse(b.id)
      check(
        one("select 1 from events where id=? and post=? and kind='submit' and redacted=0", event, p.id),
      )
      atomic(() => {
        check(
          run('insert or ignore into recognition values(?,?)', event, Date.now()).changes,
          'Already accepted',
          409,
        )
        activity(p.id, u, 'accept', String(event))
        alertParticipants(p, event, 'accept', u, one('select user from events where id=?', event).user)
        evaluate(p, event, 'accept', one('select user from events where id=?', event).user)
      })
    } else if (a === 'close') {
      check(owner, 'Owner only', 403)
      check(!p.decision && (!p.price || p.accepted), 'Resolve reward first', 409)
      atomic(() => {
        run("update posts set state='done' where id=?", p.id)
        activity(p.id, u, 'close')
      })
    } else if (a === 'award' || a === 'cancel' || a === 'retry') {
      check(owner, 'Owner only', 403)
      if (a === 'award') check(b.awards === undefined || b.id === undefined, 'Specify one allocation')
      if (a === 'retry') check(p.decision)
      await decide(
        req,
        a === 'retry'
          ? p.decision
          : a === 'cancel'
            ? 'cancel'
            : b.awards !== undefined
              ? 'split-' + JSON.stringify(allocation(b.awards, p.price * 100))
              : 'accept-' + z.number().int().positive().parse(b.id),
      )
    } else {
      check(!p.decision, 'Processing', 409)
      if (a === 'invoice' || a === 'simulate') {
        check(owner && p.orderId, 'Owner only', 403)
        check(!changes.has(p.id), 'Processing', 409)
        changes.add(p.id)
        try {
          await payment(p, a, { cents: p.price * 100, refund: p.refund })
        } finally {
          changes.delete(p.id)
        }
      } else if (a === 'hold') {
        check(
          p.orderId &&
            (owner || one("select id from events where user=? and post=? and kind='submit'", u, p.id)),
          'Participants only',
          403,
        )
        await payment(p, 'hold')
        evaluate(p, activity(p.id, u, 'hold'), 'hold', u)
      } else if (a === 'join') {
        check(
          !owner &&
            !one("select id from events where user=? and post=? and kind in ('join','submit')", u, p.id),
          'Already joined',
          409,
        )
        activity(p.id, u, 'join')
      } else {
        check(a === 'comment' || a === 'submit')
        const sub = a === 'submit'
        check(!sub || !owner, 'Cannot self-submit', 403)
        const input = z
          .object({
            body: z.string().trim().min(1).max(8000),
            link: url,
            ...attachments,
            replyTo: z.number().int().positive().optional(),
            pr: z.number().int().positive().optional(),
            stage: z.enum(['step', 'solution']).default('solution'),
            knowledge,
            sources: z.array(z.number().int().positive()).max(8).default([]),
            parent: z.number().int().positive().optional(),
          })
          .parse(b)
        withFiles(input, req)
        const dest = sub && p.orderId && !p.accepted ? wallet(u) : null
        if (input.parent)
          check(
            sub &&
              one(
                "select id from events where id=? and post=? and kind='submit' and redacted=0",
                input.parent,
                p.id,
              ),
          )
        check(!input.pr || (sub && p.repo))
        check(sub || (!input.knowledge && !input.sources.length))
        const attachment = await uploads(input, sub)
        const pr = input.pr ? await pull(u, p, input.pr) : null
        atomic(() => {
          const current = visible(p.id, u)
          check(current?.state === 'open' && !current.decision, 'Closed', 409)
          check(activeSession(req), 'Session expired', 401)
          check(!dest || dest === wallet(u), 'Wallet changed', 409)
          check(
            !pr || one('select 1 from users where id=? and github=?', u, pr.authorId),
            'GitHub account changed',
            409,
          )
          const target =
            input.replyTo &&
            one(
              "select user from events where post=? and id=? and redacted=0 and kind in ('submit','comment')",
              p.id,
              input.replyTo,
            )
          check(!input.replyTo || (!sub && target), 'Invalid reply')
          const event = activity(p.id, u, a, input.body, input.link, pr, dest)
          if (target) run('update events set replyTo=? where id=?', input.replyTo, event)
          if (!sub && !input.link && !attachment.length) {
            const fingerprint = hash(
              'comment:' + (input.replyTo ? input.replyTo + ':' : '') + normalized(input.body),
            )
            check(
              !one(
                'select 1 from events where post=? and user=? and fingerprint=? and created>?',
                p.id,
                u,
                fingerprint,
                Date.now() - 60000,
              ),
              'Duplicate comment',
              409,
            )
            run('update events set fingerprint=? where id=?', fingerprint, event)
          }
          if (sub) {
            for (const source of new Set([input.parent, ...input.sources].filter(Boolean))) {
              check(
                source !== event &&
                  one(
                    "select 1 from events e join posts p on p.id=e.post where e.id=? and e.kind='submit' and e.redacted=0 and p.hidden=0 and (e.post=? or (p.private=0 and ?!=e.id))",
                    source,
                    p.id,
                    input.parent || 0,
                  ),
                'Invalid source',
              )
              run('insert into sources values(?,?)', event, source)
            }
            if (input.knowledge)
              run('update events set knowledge=? where id=?', JSON.stringify(input.knowledge), event)
            if (pr)
              run('insert into pr_history values(?,?,?,?,?)', event, pr.sha, pr.state, pr.ci, pr.at)
            const fingerprint = workFingerprint(
              input.body,
              input.link,
              input.pr,
              input.knowledge,
              attachment.map((f) => f.digest),
            )
            checkDuplicate(p.id, u, event, fingerprint)
            // Older single-file requests hashed the Base64 representation.
            if (attachment.length === 1) {
              const file = input.file || input.files[0]
              const legacy = workFingerprint(input.body, input.link, input.pr, input.knowledge, [
                hash(file.data || file.buffer.toString('base64')),
              ])
              checkDuplicate(p.id, u, event, legacy)
            }
            run(
              'update events set parent=?,stage=?,fingerprint=? where id=?',
              input.parent || null,
              input.stage,
              fingerprint,
              event,
            )
          }
          attach(p.id, event, attachment)
          evaluate(current, event, a, u)
          alertParticipants(current, event, a, u, target?.user)
        })
      }
    }
  }
  res.json({ ok: true })
})
app.get('/health', (_, res) => res.json({ ok: true }))
app.use('/sitemap.xml', limit(90))
app.use(/^\/(zh|en)\/(post|work|user)\/\d+\.png$/, limit(50))
publicPages(app)
app.use('/assets', express.static('dist/assets', { immutable: true, maxAge: '1y' }))
app.use(express.static('dist'))
app.get(
  /^\/(?:(?:post|user|work)\/[1-9]\d{0,14}|invite\/[a-f0-9]{48}|explore|mine|saved|account|gallery|help|inbox|recent|transparency)\/?$/,
  (_, res) =>
    res
      .set({ 'Cache-Control': 'private,no-store', 'X-Robots-Tag': 'noindex' })
      .sendFile('index.html', { root: 'dist' }),
)
app.use(errors)
app.listen(Number(env.PORT || 3000), env.HOST || '127.0.0.1', () =>
  console.log('OwQ listening on', env.PORT || 3000),
)
