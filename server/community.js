import { randomUUID } from 'node:crypto'
import { payEnabled } from './common.js'
import { wallet, orderFor } from './escrow.js'
import { changed } from './stream.js'
import { trust } from './trust.js'
import { url, attachments, linksJSON, unread } from './messages.js'
import { linksOf } from './store.js'
import { z } from 'zod'
import {
  one,
  all,
  run,
  atomic,
  activeSession,
  visible,
  access,
  summary,
  summaries,
  files,
  filesByEvents,
  person,
  people,
} from './store.js'
import { check, env, token, hash } from './common.js'
import { githubEnabled, project, pull } from './connect.js'
import { search, rank, knowledge, sourcesFor } from './discovery.js'
import { multipart, uploads, attach } from './storage.js'
import { notify, smtp } from './notify.js'
import { queueTags } from './automation.js'
import { enabled } from './models.js'
const id = z.coerce.number().int().positive()
const text = z.string().trim().min(1).max(12000)
const tag = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[^,，\n\0]+$/)
const tags = z
  .array(tag)
  .max(10)
  .default([])
  .transform((v) => [...new Set(v)])
const editable = z.object({
  title: text.max(120),
  body: text,
  tags,
  terms: z.string().trim().max(500).default(''),
})
const create = editable.extend({
  ...attachments,
  mode: z.enum(['direct', 'escrow', 'free']).default('direct'),
  repo: z
    .string()
    .max(140)
    .regex(/^([\w-]+\/[\w.-]+)?$/)
    .refine((v) => !v.endsWith('/.') && !v.endsWith('/..'))
    .default(''),
  price: z.number().int().min(0).max(10000000).default(0),
  currency: z.enum(['USD', 'CNY']).default('USD'),
  private: z.boolean().default(false),
})
const rewardLocked = (p) =>
  !!p.orderId || !!one('select 1 from recognition r join events e on e.id=r.event where e.post=?', p.id)
const repoLocked = (p) => !!one('select 1 from events where post=? and pr is not null', p.id)
function reward(p, u) {
  check(!p.price || p.terms, 'Add acceptance criteria / 请填写验收说明')
  const escrow = p.mode === 'escrow'
  const refund = escrow ? wallet(u) : null
  check(
    !escrow || (payEnabled && refund && p.currency === 'USD' && p.price >= 1 && p.price <= 100000),
    'Use USD 1–100000 and a verified wallet / 请验证退款钱包并使用美元',
  )
  return { escrow, refund }
}
const settings = z.object({
  bio: z.string().trim().max(400),
  tools: tags,
  links: z.array(url).max(3),
  contact: z.string().trim().max(400),
  email: z.union([z.email().max(254), z.literal('')]),
  webhook: url.refine((value) => !value || !new URL(value).port),
  alerts: z.array(z.enum(['submit', 'comment', 'accept', 'dm'])).max(4),
  avatar: z.number().int().min(-6).max(15),
})
function profile(user) {
  const row = one('select bio,tools,links from users where id=?', user)
  check(row, 'Not found', 404)
  return { ...person(user), ...row, links: JSON.parse(row.links) }
}
function entry(e, p, u) {
  const accepted = one('select at,thanked,received from recognition where event=?', e.id)
  const { dest, ...safe } = e
  const extra = {}
  if (accepted && !p.orderId) {
    extra.tipLinks = profile(e.user).links
    if (u === p.owner) extra.contact = one('select contact from users where id=?', e.user).contact
  }
  return {
    ...safe,
    links: linksOf(e),
    reply: e.replyTo
      ? one(
          'select e.id,e.kind,u.name,substr(e.body,1,140) body from events e join users u on u.id=e.user where e.id=? and e.post=? and e.redacted=0',
          e.replyTo,
          p.id,
        )
      : undefined,
    versions: e.pr ? all('select * from pr_history where event=? order by at desc limit 50', e.id) : [],
    user: person(e.user),
    files: files(p.id, e.id),
    knowledge: JSON.parse(e.knowledge),
    pr: JSON.parse(e.pr),
    sources: sourcesFor(e.id),
    accepted,
    ...extra,
  }
}
function entries(rows, p, u) {
  if (!rows.length) return []
  const ids = rows.map((e) => e.id)
  const idsJSON = JSON.stringify(ids)
  const users = people(rows.map((e) => e.user))
  const fileMap = filesByEvents(ids)
  const recognized = new Map(
    all(
      'select event,at,thanked,received from recognition where event in (select value from json_each(?))',
      idsJSON,
    ).map(({ event, ...r }) => [event, r]),
  )
  const replyIds = [...new Set(rows.map((e) => e.replyTo).filter(Boolean))]
  const replies = replyIds.length
    ? new Map(
        all(
          'select e.id,e.kind,u.name,substr(e.body,1,140) body from events e join users u on u.id=e.user where e.id in (select value from json_each(?)) and e.post=? and e.redacted=0',
          JSON.stringify(replyIds),
          p.id,
        ).map((r) => [r.id, r]),
      )
    : new Map()
  const prIds = rows.filter((e) => e.pr).map((e) => e.id)
  const versions = new Map()
  if (prIds.length) {
    for (const row of all(
      'select * from pr_history where event in (select value from json_each(?)) order by at desc',
      JSON.stringify(prIds),
    )) {
      const list = versions.get(row.event) || []
      if (list.length < 50) list.push(row)
      versions.set(row.event, list)
    }
  }
  const sources = new Map()
  for (const row of all(
    `select s.event parent,e.id,e.post,e.user,e.stage from sources s join events e on s.source=e.id join posts p on p.id=e.post join events child on child.id=s.event where s.event in (select value from json_each(?)) and child.redacted=0 and e.redacted=0 and p.hidden=0 and (p.private=0 or child.post=e.post)`,
    idsJSON,
  )) {
    const { parent, ...item } = row
    if (!sources.has(parent)) sources.set(parent, [])
    sources.get(parent).push(item)
  }
  const acceptedUsers = !p.orderId
    ? [...new Set(rows.filter((e) => recognized.has(e.id)).map((e) => e.user))]
    : []
  const extras = acceptedUsers.length
    ? new Map(
        all(
          'select id,links,contact from users where id in (select value from json_each(?))',
          JSON.stringify(acceptedUsers),
        ).map((r) => [r.id, r]),
      )
    : new Map()
  return rows.map((e) => {
    const accepted = recognized.get(e.id)
    const { dest, ...safe } = e
    const extra = {}
    if (accepted && !p.orderId) {
      const info = extras.get(e.user)
      extra.tipLinks = JSON.parse(info.links)
      if (u === p.owner) extra.contact = info.contact
    }
    return {
      ...safe,
      links: linksOf(e),
      reply: e.replyTo ? replies.get(e.replyTo) : undefined,
      versions: e.pr ? versions.get(e.id) || [] : [],
      user: users.get(e.user),
      files: fileMap.get(e.id) || [],
      knowledge: JSON.parse(e.knowledge),
      pr: JSON.parse(e.pr),
      sources: sources.get(e.id) || [],
      accepted,
      ...extra,
    }
  })
}
const page = z.coerce.number().int().nonnegative().max(100000).default(0)
const q = z.string().trim().max(120).default('')
const timeline = `select e.id,e.post,e.user,p.owner,p.title,r.at,r.thanked,r.received from recognition r join events e on e.id=r.event join posts p on p.id=e.post where e.redacted=0 and p.hidden=0 and p.private=0`
function filterTag(value, filters, args) {
  if (value === undefined || value === '') return
  filters.push("instr(','||fold(p.tags)||',',','||fold(?)||',')>0")
  args.push(tag.parse(value))
}
function pageOf(rows, map) {
  const slice = rows.slice(0, 12)
  return { items: map ? slice.map(map) : slice, more: rows.length > 12 }
}
function postFor(req) {
  const p = visible(id.parse(req.params.id), req.uid)
  check(p, 'Not found / 无法查看此需求', 404)
  return p
}
const noticeQuery = ` from notices n join posts p on p.id=n.post where n.user=? and ${access} and (n.event is null or exists(select 1 from events where id=n.event and redacted=0))`
export function community(app, limit) {
  app.get('/api/home', (req, res) => {
    const u = req.uid
    res.json({
      me: person(u) || null,
      dmUnread: unread(u),
      escrow: payEnabled ? env.PAY_MODE : null,
      wallet: u && payEnabled ? wallet(u) : null,
      demo: env.DEMO === '1',
      github: githubEnabled,
      ai: enabled,
      smtp,
      unread: u
        ? one(
            'select count(*) n' + noticeQuery + ' and n.id>(select seen from users where id=?)',
            u,
            u,
            u,
            u,
          ).n
        : 0,
    })
  })
  app.get('/api/notifications', (req, res) => {
    const u = req.uid
    check(u, 'Sign in', 401)
    res.json({
      seen: one('select seen from users where id=?', u).seen,
      items: all('select n.*,p.title' + noticeQuery + ' order by n.id desc limit 100', u, u, u),
    })
  })
  app.post('/api/seen', (req, res) => {
    const seen = id.parse(req.body.id)
    check(one('select 1 from notices where id=? and user=?', seen, req.uid))
    run('update users set seen=max(seen,?) where id=?', seen, req.uid)
    res.json({})
  })
  app.get('/api/settings', (req, res) => {
    check(req.uid, 'Sign in', 401)
    const row = one(
      'select email,webhook,alerts,contact,coalesce(avatar,0) avatar,password is not null hasPassword from users where id=?',
      req.uid,
    )
    const alerts = JSON.parse(row.alerts)
    // Existing databases defaulted to []. Keep deliberate opt-outs on configured channels.
    if (!alerts.length && !row.email && !row.webhook) alerts.push('submit', 'comment', 'accept', 'dm')
    res.json({ ...profile(req.uid), ...row, alerts })
  })
  app.post('/api/settings', limit(15), (req, res) => {
    const b = settings.parse(req.body)
    run(
      'update users set bio=?,tools=?,links=?,contact=?,email=?,webhook=?,alerts=?,avatar=? where id=?',
      b.bio,
      b.tools.join(','),
      JSON.stringify([...new Set(b.links.filter(Boolean))]),
      b.contact,
      b.email,
      b.webhook,
      JSON.stringify(b.alerts),
      b.avatar,
      req.uid,
    )
    res.json({})
  })
  app.get('/api/users/:id', (req, res) => {
    const u = id.parse(req.params.id)
    const rows = all(timeline + ' and (p.owner=? or e.user=?) order by r.at desc limit 100', u, u)
    const users = people(rows.flatMap((e) => [e.user, e.owner]))
    res.json({
      ...profile(u),
      trust: trust(u),
      history: rows.map((e) => ({ ...e, user: users.get(e.user), owner: users.get(e.owner) })),
      posts: all(
        'select id,title from posts where owner=? and private=0 and hidden=0 order by id desc limit 50',
        u,
      ),
      works: all(
        "select e.id,p.title from events e join posts p on p.id=e.post where e.user=? and e.kind='submit' and e.redacted=0 and p.private=0 and p.hidden=0 order by e.id desc limit 50",
        u,
      ),
    })
  })
  app.get('/api/posts', (req, res) => {
    const u = req.uid,
      filters = [access],
      args = [u, u]
    if (['mine', 'saved'].includes(req.query.scope)) check(u, 'Sign in', 401)
    if (req.query.scope === 'mine') {
      filters.push(
        '(p.owner=? or exists(select 1 from members where post=p.id and user=?) or exists(select 1 from events where post=p.id and user=? and redacted=0))',
      )
      args.push(u, u, u)
    } else if (req.query.scope === 'saved') {
      filters.push('exists(select 1 from saves where post=p.id and user=?)')
      args.push(u)
    } else filters.push('p.private=0')
    if (req.query.status === 'open') filters.push("p.state='open'")
    if (req.query.tab === 'paid') filters.push('p.price>0')
    if (req.query.tab === 'free') filters.push('p.price=0')
    filterTag(req.query.tag, filters, args)
    const terms = search(q.parse(req.query.q), filters, args)
    const order = rank(req.query.sort, u, terms, args)
    const rows = all(
      'select p.* from posts p where ' +
        filters.join(' and ') +
        ' order by ' +
        order +
        ' limit 13 offset ?',
      ...args,
      page.parse(req.query.offset),
    )
    res.json({ items: summaries(rows.slice(0, 12), u), more: rows.length > 12 })
  })
  app.get('/api/gallery', (req, res) => {
    const filters = ["p.hidden=0 and p.private=0 and e.redacted=0 and e.kind='submit'"],
      args = []
    if (req.query.recognized === '1') filters.push('r.event is not null')
    filterTag(req.query.tag, filters, args)
    search(q.parse(req.query.q), filters, args, true)
    const rows = all(
      `select e.id,e.body,e.post,e.created,e.user,p.title,r.at,e.pr is not null hasPR,(e.link!='' or json_array_length(e.links)>0) hasLinks from events e join posts p on p.id=e.post left join recognition r on r.event=e.id where ${filters.join(' and ')} order by (r.at is not null) desc,e.created desc limit 13 offset ?`,
      ...args,
      page.parse(req.query.offset),
    )
    const slice = rows.slice(0, 12)
    const users = people(slice.map((e) => e.user))
    const fileMap = filesByEvents(slice.map((e) => e.id))
    res.json({
      items: slice.map((e) => ({ ...e, user: users.get(e.user), files: fileMap.get(e.id) || [] })),
      more: rows.length > 12,
    })
  })
  app.get('/api/work/:id', (req, res) => {
    const e = one(
      "select * from events where id=? and kind='submit' and redacted=0",
      id.parse(req.params.id),
    )
    const p = e && visible(e.post, req.uid)
    check(p, 'Not found', 404)
    res.json({
      ...entry(e, p, req.uid),
      request: { ...summary(p, req.uid), files: files(p.id) },
      derived: all(
        `select e.id,e.post from sources s join events e on e.id=s.event join posts p on p.id=e.post where s.source=? and e.redacted=0 and ${access}`,
        e.id,
        req.uid,
        req.uid,
      ),
    })
  })
  app.get('/api/posts/:id', async (req, res) => {
    const u = req.uid
    const order = await orderFor(postFor(req), u)
    check(!u || activeSession(req), 'Expired', 401)
    const p = postFor(req)
    const rows = all(
      "select * from events where post=? and redacted=0 and kind in ('submit','comment') order by created,id",
      p.id,
    )
    const memberIds =
      p.private && u === p.owner
        ? all('select user from members where post=?', p.id).map((r) => r.user)
        : null
    const memberMap = memberIds ? people(memberIds) : null
    res.json({
      ...summary(p, u),
      files: files(p.id),
      events: entries(rows, p, u),
      rewardLocked: rewardLocked(p),
      repoLocked: repoLocked(p),
      order,
      joined: !!u && !!one('select 1 from members where post=? and user=?', p.id, u),
      members: memberIds ? memberIds.map((uid) => memberMap.get(uid)).filter(Boolean) : undefined,
    })
  })
  app.post('/api/posts', limit(20), multipart, async (req, res) => {
    const p = create.parse(req.body),
      u = req.uid
    const key = z
      .string()
      .regex(/^[\w.-]{8,100}$/)
      .optional()
      .parse(req.get('Idempotency-Key'))
    const digest =
      key && hash(JSON.stringify([p, req.files?.map((f) => [f.originalname, hash(f.buffer)])]))
    function replay() {
      if (!key) return
      const old = one('select * from post_requests where user=? and key=?', u, key)
      if (old) {
        check(old.digest === digest && visible(old.post, u), 'Conflict', 409)
        return old.post
      }
    }
    const prev = replay()
    if (prev) return res.json({ id: prev })
    const { escrow, refund } = reward(p, u)
    const links = linksJSON(p)
    const firstLink = JSON.parse(links)[0] || ''
    const repo = p.repo ? await project(u, p.repo, p.private) : null
    const items = await uploads(req)
    res.json({
      id: atomic(() => {
        check(activeSession(req), 'Expired', 401)
        const old = replay()
        if (old) return old
        check(!escrow || refund === wallet(u), 'Wallet changed', 409)
        const now = Date.now()
        const post = run(
          'insert into posts(owner,title,body,tags,link,links,price,currency,terms,private,repo,project,created,mode,orderId,payMode,refund) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          u,
          p.title,
          p.body,
          p.tags.join(','),
          firstLink,
          links,
          p.price,
          p.currency,
          p.terms,
          +p.private,
          p.repo,
          JSON.stringify(repo),
          now,
          escrow ? 'escrow' : p.price ? 'direct' : 'free',
          escrow ? randomUUID() : null,
          escrow ? env.PAY_MODE : null,
          refund,
        ).lastInsertRowid
        attach(post, null, items)
        if (key) run('insert into post_requests values(?,?,?,?,?)', u, key, digest, post, now)
        queueTags(post)
        return post
      }),
    })
  })
  app.post('/api/invite/:token', limit(20), (req, res) => {
    const p = one(
      "select p.* from invites i join posts p on p.id=i.post where digest=? and private=1 and hidden=0 and state='open'",
      hash(req.params.token),
    )
    check(p, 'Invalid invite / 邀请已失效', 404)
    if (req.uid !== p.owner) run('insert or ignore into members values(?,?)', p.id, req.uid)
    res.json({ id: p.id })
  })
  app.post(
    ['/api/posts/:id/submit', '/api/posts/:id/comment'],
    limit(30),
    multipart,
    async (req, res) => {
      const p = postFor(req),
        u = req.uid,
        kind = req.path.split('/').filter(Boolean).pop()
      const b = z
        .object({
          body: text,
          ...attachments,
          replyTo: id.optional(),
          pr: id.nullable().optional(),
          parent: id.optional(),
          stage: z.enum(['step', 'solution']).default('solution'),
          knowledge,
        })
        .parse(req.body)
      check(kind === 'comment' || u !== p.owner, 'Cannot submit to your own request', 403)
      check(p.state === 'open', 'Closed', 409)
      const links = linksJSON(b)
      const parsedLinks = JSON.parse(links)
      if (
        kind === 'submit' &&
        p.repo &&
        b.pr === undefined &&
        githubEnabled &&
        !JSON.parse(p.project)?.demo &&
        one('select github from users where id=?', u)?.github
      ) {
        const urls = [b.body, ...parsedLinks].join('\n')
        for (const m of urls.matchAll(
          /https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/pull\/(\d+)(?=$|[/?#\s)\],.])/gi,
        ))
          if (m[1].toLowerCase() === p.repo.toLowerCase()) {
            b.pr = id.parse(m[2])
            break
          }
      }
      const dest = kind === 'submit' && p.orderId && !p.accepted ? wallet(u) : null
      check(
        kind !== 'submit' || !p.orderId || p.accepted || (dest && p.payMode === env.PAY_MODE),
        'Verify payout wallet / 请验证收款钱包',
        409,
      )
      check(!b.pr || (kind === 'submit' && p.repo && p.project && !JSON.parse(p.project)?.demo))
      const pr = b.pr ? await pull(u, p, b.pr) : null
      const items = await uploads(req)
      const event = atomic(() => {
        const fresh = postFor(req)
        check(
          activeSession(req) &&
            fresh.state === 'open' &&
            fresh.orderId === p.orderId &&
            fresh.repo === p.repo &&
            fresh.project === p.project,
          'Request changed / 需求已更新，请重新提交',
          409,
        )
        if (pr)
          check(
            one('select 1 from users where id=? and github=?', u, pr.authorId),
            'GitHub account changed',
            409,
          )
        check(!dest || wallet(u) === dest, 'Wallet changed', 409)
        if (b.replyTo)
          check(
            kind === 'comment' &&
              one(
                "select 1 from events where id=? and post=? and kind in ('submit','comment') and redacted=0",
                b.replyTo,
                p.id,
              ),
            'Reply unavailable',
          )
        if (b.parent)
          check(
            kind === 'submit' &&
              one(
                "select 1 from events where id=? and post=? and kind='submit' and redacted=0",
                b.parent,
                p.id,
              ),
            'Source unavailable',
          )
        const eid = run(
          'insert into events(post,user,kind,body,link,links,pr,created,stage,knowledge,replyTo,dest) values(?,?,?,?,?,?,?,?,?,?,?,?)',
          p.id,
          u,
          kind,
          b.body,
          parsedLinks[0] || '',
          links,
          pr ? JSON.stringify(pr) : null,
          Date.now(),
          kind === 'submit' ? b.stage : null,
          kind === 'submit' && b.knowledge ? JSON.stringify(b.knowledge) : null,
          b.replyTo ?? null,
          dest,
        ).lastInsertRowid
        if (pr) run('insert into pr_history values(?,?,?,?,?)', eid, pr.sha, pr.state, pr.ci, pr.at)
        if (b.parent) run('insert into sources values(?,?)', eid, b.parent)
        if (u !== p.owner) run('insert or ignore into members values(?,?)', p.id, u)
        attach(p.id, eid, items)
        notify(p, u, eid, kind, null, b.body, b.replyTo)
        return eid
      })
      changed(p.id, kind)
      res.json({ id: event })
    },
  )
  app.post('/api/posts/:id/:action', limit(60), async (req, res) => {
    let p = postFor(req)
    const u = req.uid,
      b = req.body,
      a = req.params.action,
      owner = p.owner === u,
      now = Date.now()
    const requireOwner = () => check(owner, 'Owner only', 403)
    let verified = null
    if (a === 'edit' && !b.id && b.repo !== undefined && b.repo !== p.repo) {
      requireOwner()
      check(p.state === 'open', 'Closed', 409)
      check(!repoLocked(p), 'PR already bound / 已绑定 PR，不能换仓库', 409)
      const repo = create.shape.repo.parse(b.repo)
      if (repo) verified = await project(u, repo, p.private)
    }
    if (a === 'close' && p.orderId && !['paid', 'refunded', 'cancelled'].includes(p.settlement)) {
      requireOwner()
      await orderFor(p, u)
    }
    const result = atomic(() => {
      // GitHub and the ledger run outside SQLite. Recheck the author and locks after any external wait.
      if (verified || (a === 'close' && p.orderId)) {
        check(activeSession(req), 'Session expired', 401)
        const current = postFor(req)
        check(
          current.updated === p.updated && current.repo === p.repo && current.orderId === p.orderId,
          'Request changed',
          409,
        )
        p = current
      }
      if (a === 'report') {
        const event = b.id ? id.parse(b.id) : 0
        check(!event || one('select 1 from events where id=? and post=? and redacted=0', event, p.id))
        run(
          'insert or ignore into reports(post,event,reporter,reason,created) values(?,?,?,?,?)',
          p.id,
          event,
          u,
          text.max(500).parse(b.reason),
          now,
        )
      } else if (a === 'save') {
        if (!run('delete from saves where user=? and post=?', u, p.id).changes)
          run('insert into saves values(?,?)', p.id, u)
      } else if (a === 'join') {
        check(!owner && p.state === 'open')
        run('insert or ignore into members values(?,?)', p.id, u)
      } else if (['invite', 'invite-link', 'remove'].includes(a)) {
        requireOwner()
        check(p.private)
        if (a !== 'remove') check(p.state === 'open', 'Closed / 需求已结束', 409)
        if (a === 'invite-link') {
          const value = token()
          run('insert or replace into invites values(?,?)', p.id, hash(value))
          return { path: '/invite/' + value }
        }
        if (a === 'remove') {
          const user = id.parse(b.id)
          check(
            !one(
              "select 1 from events where post=? and user=? and kind='submit' and redacted=0",
              p.id,
              user,
            ),
            'Contributor protected',
            409,
          )
          run('delete from members where post=? and user=?', p.id, user)
        } else {
          const invited = one('select id from users where name=?', text.parse(b.name))
          check(invited && invited.id !== u, 'Unknown user', 404)
          if (run('insert or ignore into members values(?,?)', p.id, invited.id).changes)
            notify(p, u, null, 'invite', invited.id)
        }
      } else if (a === 'edit' && !b.id) {
        requireOwner()
        const data = create.parse({
          ...p,
          tags: p.tags.split(',').filter(Boolean),
          private: !!p.private,
          link: '',
          links: b.link === undefined ? linksOf(p) : [],
          ...b,
        })
        const repoChanged = data.repo !== p.repo
        const links = linksJSON(data)
        const termsChanged = ['price', 'currency', 'mode', 'terms'].some((k) => data[k] !== p[k])
        if (termsChanged || repoChanged || b.links !== undefined || b.link !== undefined)
          check(p.state === 'open', 'Closed / 需求已结束', 409)
        if (repoChanged) check(!repoLocked(p), 'PR already bound / 已绑定 PR，不能换仓库', 409)
        if (termsChanged) {
          check(!rewardLocked(p), 'Locked after escrow or acceptance / 托管或采纳后悬赏已锁定', 409)
          const { escrow, refund } = reward(data, u)
          run(
            'update posts set price=?,currency=?,mode=?,terms=?,orderId=?,payMode=?,refund=? where id=?',
            data.price,
            data.currency,
            escrow ? 'escrow' : data.price ? 'direct' : 'free',
            data.terms,
            escrow ? randomUUID() : null,
            escrow ? env.PAY_MODE : null,
            refund,
            p.id,
          )
          if (escrow) {
            for (const e of all(
              "select id,user from events where post=? and kind='submit' and redacted=0",
              p.id,
            ))
              run('update events set dest=? where id=?', wallet(e.user) ?? null, e.id)
          }
        }
        run(
          'update posts set title=?,body=?,tags=?,links=?,link=?,repo=?,project=?,updated=? where id=?',
          data.title,
          data.body,
          data.tags.join(','),
          links,
          JSON.parse(links)[0] || '',
          data.repo,
          repoChanged ? verified && JSON.stringify(verified) : p.project,
          now,
          p.id,
        )
        queueTags(p.id)
      } else if (a === 'close' || (a === 'delete' && !b.id)) {
        requireOwner()
        check(
          !p.orderId || (!p.decision && ['paid', 'cancelled', 'refunded'].includes(p.settlement)),
          'Settle or cancel escrow first',
          409,
        )
        if (a === 'delete') {
          check(
            !one("select 1 from events where post=? and kind='submit' and redacted!=2", p.id),
            'Close instead / 已有贡献，请结束需求',
            409,
          )
          run('update posts set hidden=2 where id=?', p.id)
        } else run("update posts set state='done' where id=?", p.id)
      } else {
        const e = one(
          "select * from events where id=? and post=? and redacted=0 and kind in ('comment','submit')",
          id.parse(b.id),
          p.id,
        )
        check(e, 'Not found', 404)
        if (a === 'edit' || a === 'delete') {
          check(e.user === u, 'Author only', 403)
          if (a === 'edit')
            run('update events set body=?,updated=? where id=?', text.parse(b.body), now, e.id)
          else {
            check(!one('select 1 from recognition where event=?', e.id), 'Accepted work', 409)
            run('update events set redacted=2 where id=?', e.id)
          }
        } else {
          check(e.kind === 'submit' && e.user !== p.owner)
          if (a === 'accept') {
            requireOwner()
            if (run('insert or ignore into recognition(event,at) values(?,?)', e.id, now).changes)
              notify(p, u, e.id, 'accept', e.user)
          } else if (a === 'thank') {
            requireOwner()
            check(!p.orderId, 'Escrow settlement only', 409)
            check(
              run('update recognition set thanked=? where event=? and thanked is null', now, e.id)
                .changes,
              'Already confirmed or not accepted',
              409,
            )
            notify(p, u, e.id, 'thank', e.user)
          } else if (a === 'receive') {
            check(u === e.user, 'Contributor only', 403)
            check(
              run(
                'update recognition set received=? where event=? and thanked is not null and received is null',
                now,
                e.id,
              ).changes,
              'Not awaiting confirmation',
              409,
            )
            notify(p, u, e.id, 'receive', p.owner)
          } else check(false, 'Not found', 404)
        }
      }
    })
    if (!['save', 'report'].includes(a)) changed(p.id)
    res.json(result || { ok: true })
  })
}
