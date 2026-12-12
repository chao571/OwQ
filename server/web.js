import { showcase } from './showcase.js'
import { migrate } from './store.js'
import { webhook, drain, evaluate, reserveBudget, normalized, queue } from './automation.js'
import { upload, download } from './storage.js'
import { publicPages, community, invalidateFunds } from './public.js'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { randomUUID, scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { verifyMessage, getAddress } from 'ethers'
import { z } from 'zod'
import { check, token, hash, equal, errors, env, sandbox } from './common.js'
import { one, all, run, atomic, activity, access, visible, person, summary } from './store.js'
import { oauth, githubEnabled, project, gh, pull, assist } from './connect.js'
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
  seed()
}
migrate()
if (demo) showcase()
setInterval(drain, 1000).unref()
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
webhook(app)
const sessionName = secure ? '__Host-owq' : 'owq'
app.use(
  '/api',
  limit(240),
  (req, res, next) => {
    res.set('Cache-Control', 'private,no-store')
    if (req.method !== 'GET') {
      check(
        req.get('x-owq') === '1' &&
          req.is('application/json') &&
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
    if (req.method !== 'GET' && !req.path.startsWith('/auth/')) check(req.uid, 'Sign in / 请先登录', 401)
    next()
  },
  express.json({ limit: '3mb' }),
)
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
      run('update users set password=? where id=? and password=?', encoded, req.uid, password).changes,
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
const derive = async (pass, salt) =>
  (await promisify(scrypt)(pass, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })).toString('hex')
app.post('/api/auth/:action', limit(20, 300000), async (req, res) => {
  const a = req.params.action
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
        equal(await derive(password, salt), key) && existing?.password,
        'Invalid credentials / 用户名或密码错误',
        401,
      )
      uid = existing.id
    }
  }
  const sid = token(),
    maxAge = 14 * 86400000
  run('delete from sessions where id=? or expires<=?', req.sid, Date.now())
  run('insert into sessions(id,user,expires) values(?,?,?)', hash(sid), uid, Date.now() + maxAge)
  res.cookie(sessionName, sid, { maxAge, httpOnly: true, ...cookieOptions })
  res.json({ id: uid })
})
oauth(app)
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
  run('update users set wallet=?,challenge=null where id=?', address, req.uid)
  res.json({ address })
})
const feed =
  `select e.user,e.kind,e.created,e.post,p.title from events e join posts p on e.post=p.id where ` +
  access
const hydrate = (rows) => rows.map((e) => ({ ...e, user: person(e.user) }))
app.get('/api/home', (req, res) => {
  const u = req.uid
  const recent = hydrate(all(feed + ' and p.private=0 order by e.created desc limit 24', u, u))
  const inbox = u
    ? hydrate(
        all(
          feed +
            ` and e.user!=? and (p.owner=? or exists(select 1 from events a where a.post=p.id and a.user=?) or exists(select 1 from members m where m.post=p.id and m.user=?)) order by e.created desc limit 30`,
          u,
          u,
          u,
          u,
          u,
          u,
        ),
      )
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
  const rows = all(
    `select p.id,p.private,p.title,e.id as result,r.event is not null as accepted,p.accepted=e.id as awarded,p.mode,p.price,e.created,e.stage,substr(e.body,1,160) excerpt from events e join posts p on p.id=e.post left join recognition r on e.id=r.event where e.redacted=0 and ` +
      access +
      " and e.user=? and e.kind='submit' order by e.created desc",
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
    count: rows.length,
    trust: await community(id),
    accepted: rows.filter((e) => e.accepted).length,
    results: rows.slice(0, 60),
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
      q: z.string().max(120).optional(),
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
  for (const term of q.trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
    filters.push(
      "(instr(lower(title||' '||body||' '||tags||' '||repo),lower(?))>0 or exists(select 1 from events e where e.post=p.id and e.kind='submit' and e.redacted=0 and instr(lower(e.body),lower(?))>0))",
    )
    args.push(term, term)
  }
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
  let order = 'created desc,id desc'
  if (sort === 'price') order = 'price desc,' + order
  if (sort === 'hot')
    order =
      "(select count(distinct user) from events where post=p.id and redacted=0 and kind in ('comment','submit') and user!=p.owner) desc," +
      order
  if (sort === 'match') {
    const interests = new Set(
      all(
        'select p.tags from posts p join events e on e.post=p.id where e.user=? and ' +
          access +
          ' order by e.created desc limit 50',
        u,
        u,
        u,
      )
        .flatMap((r) => r.tags.split(','))
        .filter(Boolean)
        .slice(0, 20),
    )
    if (interests.size) {
      order =
        [...interests].map(() => " (instr(','||tags||',',','||?||',')>0) ").join('+') + ' desc,' + order
      args.push(...interests)
    }
  }
  const rows = all(
    'select p.* from posts p where ' +
      filters.join(' and ') +
      ' order by ' +
      order +
      ' limit 11 offset ?',
    ...args,
    offset,
  )
  res.json({ items: rows.slice(0, 10).map((p) => summary(p, u)), more: rows.length > 10 })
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
const file = z
  .object({
    name: z
      .string()
      .max(120)
      .regex(/^[^/\\\x00-\x1f]+$/),
    data: z.string().max(2796204).base64(),
  })
  .optional()
const attach = (post, event, f) => {
  if (!f) return
  run(
    'insert into files(post,event,name,data,objectKey,thumb) values(?,?,?,?,?,?)',
    post,
    event,
    f.name,
    f.data,
    f.key,
    f.thumb,
  )
}
app.get('/api/files/:id', async (req, res) => {
  const allowed = () =>
    one(
      'select post,name,objectKey from files where id=? and not exists(select 1 from events where id=files.event and redacted=1)',
      req.params.id,
    )
  const f = allowed()
  check(f && visible(f.post, req.uid), 'Not found', 404)
  const bytes = f.objectKey
    ? await download(f.objectKey)
    : one('select data from files where id=?', req.params.id).data
  check(visible(f.post, req.uid) && allowed(), 'Not found', 404)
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
  file,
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
  const p = postShape.parse(req.body),
    u = req.uid
  check((p.mode === 'free') === (p.price === 0))
  const escrow = p.mode === 'escrow',
    refund = escrow ? wallet(u) : null
  check(!escrow || refund, 'Verify a refund wallet first / 请先验证退款钱包')
  const projectData = p.repo ? await project(u, p.repo, p.private) : null
  const attachment = await upload(p.file)
  const id = atomic(() => {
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
      headers: { Authorization: 'Bearer ' + env.PAY_SECRET, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
  } catch {}
  check(r, 'Payment service offline / 支付服务不可用', 503)
  const result = await r.json()
  check(r.ok, result?.error || 'Payment error', r.status)
  if (action !== 'read') invalidateFunds()
  return result
}
function requirePost(req, res, next) {
  const p = visible(req.params.id, req.uid)
  check(p, 'Not found / 未找到需求', 404)
  req.post = p
  req.owner = p.owner === req.uid
  next()
}
app.get('/api/posts/:id', requirePost, async (req, res) => {
  const p = req.post,
    u = req.uid
  const events = hydrate(
    all(
      "select e.id,e.user,e.kind,e.body,e.link,e.pr,e.created,e.stage,e.parent,e.redacted,(select value from meta where key='art-'||e.id) art,r.at as recognized from events e left join recognition r on e.id=r.event where e.post=? order by e.created,e.id",
      p.id,
    ),
  ).map((e) => ({ ...e, pr: JSON.parse(e.pr) }))
  let order = null
  if (p.orderId)
    try {
      const r = await payment(p, 'read')
      if (r)
        order = {
          state: r.state,
          entries: r.entries.map(({ state, at }) => ({ state, at })),
          ...(req.owner ? { address: r.address, amount: r.amount, refund: r.refund, id: r.id } : {}),
          ...(req.owner || events.find((e) => e.id === p.accepted)?.user.id === u ? { tx: r.tx } : {}),
        }
    } catch {
      order = { state: 'offline', entries: [] }
    }
  check(visible(p.id, u), 'Not found', 404)
  res.json({
    ...summary(p, u),
    insights: Object.fromEntries(
      all('select kind,value from insights where post=?', p.id).map((x) => [x.kind, x.value]),
    ),
    order,
    events,
    files: all(
      'select id,event,name,thumb is not null preview from files where post=? and not exists(select 1 from events where id=files.event and redacted=1)',
      p.id,
    ),
    members: p.private
      ? all('select user from members where post=?', p.id).map((e) => person(e.user))
      : [],
  })
})
function finalize(id, user, decision) {
  atomic(() => {
    const award = decision === 'cancel' ? null : Number(decision.split('-')[1])
    const changed = run(
      "update posts set state=?,accepted=?,decision=null where id=? and state='open' and accepted is null",
      award ? 'open' : 'cancelled',
      award,
      id,
    ).changes
    if (changed) {
      activity(id, user, award ? 'award' : 'cancel', award ? String(award) : '')
      if (award)
        evaluate(
          visible(id, user),
          award,
          'award',
          one('select user from events where id=?', award).user,
        )
    }
  })
}
async function decide(p, decision) {
  const submission =
    decision === 'cancel'
      ? null
      : one(
          "select * from events where post=? and kind='submit' and id=?",
          p.id,
          Number(decision.split('-')[1]),
        )
  check(!p.accepted, 'Reward already assigned', 409)
  check(
    decision === 'cancel' ||
      (p.price > 0 &&
        submission &&
        !submission.redacted &&
        one('select 1 from recognition where event=?', submission.id)),
    'Accept before awarding / 请先采纳该成果',
    409,
  )
  if (submission && p.orderId) check(submission.dest, 'No verified payout address', 409)
  if (!p.orderId) return finalize(p.id, p.owner, decision)
  // The persisted decision ties a retry to the same submission and wallet.
  check(!p.decision || p.decision === decision, 'Retry original decision', 409)
  if (!p.decision) {
    const r = await payment(p, 'read')
    check(
      r?.state === 'funded' ||
        (decision === 'cancel' && (!r || ['creating', 'waiting'].includes(r.state))),
      'Funding required or paused / 需先完成注资，或订单已暂停',
      409,
    )
    check(
      run(
        "update posts set decision=? where id=? and decision is null and accepted is null and state='open'",
        decision,
        p.id,
      ).changes,
      'Conflict',
      409,
    )
  }
  try {
    await payment(p, 'decide', {
      decision,
      dest: submission?.dest,
      cents: p.price * 100,
      refund: p.refund,
    })
  } catch (e) {
    if (e.codeHTTP === 409) run("update posts set decision=null where id=? and state='open'", p.id)
    throw e
  }
  finalize(p.id, p.owner, decision)
}
app.post('/api/posts/:id/:action', requirePost, async (req, res) => {
  const u = req.uid,
    p = req.post,
    a = req.params.action,
    b = req.body,
    owner = req.owner
  if (a === 'translate') {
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
  } else if (a === 'remove') {
    check(owner && p.private, 'Owner only', 403)
    const member = z.number().int().positive().parse(b.id)
    check(
      !p.orderId ||
        p.state !== 'open' ||
        p.accepted ||
        !one("select 1 from events where user=? and post=? and kind='submit'", member, p.id),
      'Pending bounty / 请先处理悬赏',
      409,
    )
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
              "select substr(body,1,500) body from events where post=? and kind='submit' order by id desc limit 8",
              p.id,
            )
          : [],
    }
    const language = b.en ? 'English' : 'Chinese'
    const key = hash(JSON.stringify({ action, data, language }))
    let value = one('select value from meta where key=?', key)?.value
    if (!value) {
      const last = 'last-' + u
      check(
        Date.now() - Number(one('select value from meta where key=?', last)?.value || 0) > 15000,
        'Wait 15s / 请稍后重试',
        429,
      )
      reserveBudget()
      run('insert or replace into meta values(?,?)', last, String(Date.now()))
      value = await assist(action, data, language)
      run('insert or replace into meta values(?,?)', key, value)
    }
    return res.json({ value })
  } else if (a === 'fork') {
    check(p.repo)
    const current = await project(u, p.repo, !!p.private)
    check(current.id === JSON.parse(p.project).id, 'Repository changed', 409)
    const repo = await gh(u, '/repos/' + p.repo + '/forks', 'POST')
    return res.json({ url: repo.html_url })
  } else if (a === 'sync') {
    const e = one('select pr from events where id=? and post=?', z.number().int().parse(b.id), p.id)
    check(e?.pr && p.repo)
    const info = await pull(u, p, JSON.parse(e.pr).number, false)
    run('update events set pr=? where id=?', JSON.stringify(info), b.id)
  } else if (a === 'invite') {
    check(owner && p.private, 'Owner only', 403)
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
      if (a === 'retry') check(p.decision)
      await decide(
        p,
        a === 'retry'
          ? p.decision
          : a === 'cancel'
            ? 'cancel'
            : 'accept-' + z.number().int().positive().parse(b.id),
      )
    } else {
      check(!p.decision, 'Processing', 409)
      if (a === 'invoice' || a === 'simulate') {
        check(owner && p.orderId, 'Owner only', 403)
        await payment(p, a, { cents: p.price * 100, refund: p.refund })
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
            file,
            pr: z.number().int().positive().optional(),
            stage: z.enum(['step', 'solution']).default('solution'),
            parent: z.number().int().positive().optional(),
          })
          .parse(b)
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
        const attachment = await upload(input.file, sub && !p.private)
        check(!input.pr || (sub && p.repo))
        const pr = input.pr ? await pull(u, p, input.pr) : null
        atomic(() => {
          const current = visible(p.id, u)
          check(current?.state === 'open' && !current.decision, 'Closed', 409)
          const event = activity(p.id, u, a, input.body, input.link, pr, dest)
          if (sub) {
            const fingerprint = hash(
              JSON.stringify([
                normalized(input.body),
                input.link,
                input.pr,
                input.file ? hash(input.file.data) : null,
              ]),
            )
            check(
              !one(
                'select 1 from events where post=? and user=? and fingerprint=?',
                p.id,
                u,
                fingerprint,
              ),
              'Duplicate contribution / 成果已提交',
              409,
            )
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
        })
      }
    }
  }
  res.json({ ok: true })
})
app.get('/health', (_, res) => res.json({ ok: true }))
app.use(/^\/(zh|en)\/(post|work|user)\/\d+\.png$/, limit(50))
publicPages(app)
app.use(express.static('dist'))
app.use(errors)
app.listen(Number(env.PORT || 3000), env.HOST || '127.0.0.1', () =>
  console.log('OwQ listening on', env.PORT || 3000),
)
