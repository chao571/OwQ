// Admin backend: content, people, reports about people and the full operator log.
// Every route needs an admin session that passed two-step sign-in (mfa.js).
import { z } from 'zod'
import { one, all, run, atomic, person, people } from './store.js'
import { check } from './common.js'
import { rules } from './rules.js'
import { account, clearWorkParticipation } from './credits.js'
import { adminOnly } from './mfa.js'
import {
  log,
  takedown,
  refundPost,
  restoreContent,
  deleteContent,
  adjustCredits,
  signOut,
  requireRename,
  reportUser,
  reviewUserReport,
} from './admin.js'

const id = z.coerce.number().int().positive()
const offset = z.coerce.number().int().min(0).max(100000).default(0)
const state = (hidden) => (hidden >= 2 ? 'deleted' : hidden ? 'hidden' : 'visible')
const original = (post, event) => {
  const saved = one('select value from meta where key=?', 'moderated-' + post + '-' + event)
  return saved ? JSON.parse(saved.value) : null
}

export function userReports(limit = 100) {
  const rows = all(
    `select r.id,r.user,r.reporter,r.reason,r.created,
 (select count(*) from user_reports o where o.user=r.user and o.status='open') open
 from user_reports r where r.status='open' order by r.id limit ?`,
    limit,
  )
  const map = people(rows.flatMap((r) => [r.user, r.reporter]))
  return rows.map((r) => ({ ...r, user: map.get(r.user), reporter: map.get(r.reporter) }))
}

export function adminPanel(app, limit) {
  // Someone signed in reports a person. Posts and replies have no report button.
  app.post('/api/users/:id/report', limit(10, 600000), (req, res) => {
    check(req.uid, 'Sign in', 401)
    const user = id.parse(req.params.id)
    const { reason } = z.object({ reason: z.string().trim().min(2).max(500) }).parse(req.body)
    res.json(atomic(() => reportUser(user, req.uid, reason)))
  })

  app.get('/api/admin/posts', adminOnly, (req, res) => {
    const q = z
      .string()
      .trim()
      .max(60)
      .default('')
      .parse(req.query.q ?? '')
    const filter = z
      .enum(['all', 'visible', 'hidden', 'deleted'])
      .default('all')
      .parse(req.query.filter ?? 'all')
    const skip = offset.parse(req.query.offset)
    const where = []
    const args = []
    if (/^\d+$/.test(q)) (where.push('p.id=?'), args.push(+q))
    else if (q)
      (where.push("p.title like ? escape '\\'"), args.push('%' + q.replace(/[\\%_]/g, '\\$&') + '%'))
    if (filter !== 'all')
      (where.push('p.hidden=?'), args.push({ visible: 0, hidden: 1, deleted: 2 }[filter]))
    const rows = all(
      `select p.id,p.owner,p.title,p.created,p.hidden,p.private,p.state,
 (select count(*) from events e where e.post=p.id and e.kind='submit') works,
 (select count(*) from events e where e.post=p.id and e.kind='comment') comments,
 (select coalesce(sum(amount),0) from pools b where b.post=p.id and b.state in ('open','notice')) bounty
 from posts p ${where.length ? 'where ' + where.join(' and ') : ''} order by p.id desc limit 21 offset ?`,
      ...args,
      skip,
    )
    const owners = people(rows.map((r) => r.owner))
    res.json({
      items: rows.slice(0, 20).map((r) => {
        const saved = r.hidden === 1 ? original(r.id, 0) : null
        return {
          ...r,
          title: saved?.title || r.title,
          owner: owners.get(r.owner),
          state: state(r.hidden),
          progress: r.state,
          private: !!r.private,
        }
      }),
      more: rows.length > 20,
    })
  })

  // A post with all its replies, including hidden ones as they were before hiding.
  app.get('/api/admin/posts/:id', adminOnly, (req, res) => {
    const p = one('select * from posts where id=?', id.parse(req.params.id))
    check(p, '找不到这个帖子', 404)
    const saved = p.hidden === 1 ? original(p.id, 0) : null
    const events = all(
      "select id,user,kind,body,created,redacted from events where post=? and kind in ('submit','comment') order by id",
      p.id,
    )
    const users = people([p.owner, ...events.map((e) => e.user)])
    res.json({
      id: p.id,
      title: saved?.title ?? p.title,
      body: (saved?.body ?? p.body ?? '').slice(0, 4000),
      owner: users.get(p.owner),
      created: p.created,
      state: state(p.hidden),
      progress: p.state,
      private: !!p.private,
      bounty: one(
        "select coalesce(sum(amount),0) n from pools where post=? and state in ('open','notice')",
        p.id,
      ).n,
      reports: all(
        'select id,event,reason,status,created from reports where post=? order by id desc limit 50',
        p.id,
      ),
      events: events.map((e) => ({
        id: e.id,
        kind: e.kind,
        user: users.get(e.user),
        created: e.created,
        state: state(e.redacted),
        omit: e.redacted === 3,
        body: ((e.redacted === 1 ? original(p.id, e.id)?.body : e.body) || '').slice(0, 1200),
      })),
    })
  })

  app.post('/api/admin/content/:id', limit(60), adminOnly, (req, res) => {
    const post = id.parse(req.params.id)
    const { action, event, omit } = z
      .object({
        action: z.enum(['hide', 'restore', 'delete', 'refund', 'placeholder']),
        omit: z.boolean().optional(),
        event: z.number().int().min(0).default(0),
      })
      .parse(req.body)
    res.json(
      atomic(() => {
        if (action === 'hide') return takedown(post, event, req.uid)
        if (action === 'restore') return restoreContent(post, event, req.uid)
        if (action === 'delete') return deleteContent(post, event, req.uid, omit)
        if (action === 'placeholder') {
          check(typeof omit === 'boolean', '请选择是否隐藏删除提示')
          const work = one(
            "select user,redacted from events where id=? and post=? and kind='submit' and redacted in (2,3)",
            event,
            post,
          )
          check(work, '仅可修改已删除成果的提示', 409)
          if (omit && work.redacted === 2) clearWorkParticipation(post, work.user)
          run(
            "update events set redacted=? where id=? and post=? and kind='submit' and redacted in (2,3)",
            omit ? 3 : 2,
            event,
            post,
          )
          log(req.uid, 'placeholder', post + '/' + event, { omit })
          return { post, event, omit }
        }
        return refundPost(post, req.uid)
      }),
    )
  })

  // One person: account, recent activity, credit history and reports about them.
  app.get('/api/admin/users/:id', adminOnly, (req, res) => {
    const u = one('select * from users where id=?', id.parse(req.params.id))
    check(u, '找不到这个用户', 404)
    res.json({
      user: {
        ...person(u.id),
        ...account(u.id),
        banned: !!u.banned,
        admin: !!u.admin,
        trusted: u.reputation >= rules.reputation * 10,
        needsName: !!u.needs_name,
        mfa: !!u.totp_on,
        hasPassword: !!u.password,
      },
      accounts: all('select provider,login from oauth_accounts where user_id=? order by provider', u.id),
      sessions: one('select count(*) n from sessions where user=? and expires>?', u.id, Date.now()).n,
      posts: all(
        'select id,title,created,hidden from posts where owner=? order by id desc limit 20',
        u.id,
      ).map((p) => ({ ...p, state: state(p.hidden) })),
      events: all(
        `select e.id,e.post,e.kind,substr(e.body,1,160) body,e.created,e.redacted,p.title from events e join posts p on p.id=e.post
 where e.user=? and e.kind in ('submit','comment') order by e.id desc limit 20`,
        u.id,
      ).map((e) => ({ ...e, state: state(e.redacted) })),
      journal: all(
        'select id,reason,delta,held,rep,post,created from journal where user=? order by id desc limit 30',
        u.id,
      ),
      reports: all(
        'select id,reporter,reason,status,created from user_reports where user=? order by id desc limit 30',
        u.id,
      ).map((r) => ({ ...r, reporter: person(r.reporter) })),
    })
  })

  app.post('/api/admin/people/:id', limit(60), adminOnly, (req, res) => {
    const user = id.parse(req.params.id)
    const body = z
      .object({
        action: z.enum(['credits', 'signout', 'rename']),
        amount: z.number().int().optional(),
        reason: z.string().trim().max(200).optional(),
      })
      .parse(req.body)
    res.json(
      atomic(() => {
        if (body.action === 'credits')
          return adjustCredits(user, body.amount ?? 0, body.reason || '', req.uid)
        if (body.action === 'signout') return signOut(user, req.uid)
        return requireRename(user, req.uid)
      }),
    )
  })

  app.post('/api/admin/user-reports/:id', limit(60), adminOnly, (req, res) => {
    const report = id.parse(req.params.id)
    const { action } = z.object({ action: z.enum(['dismiss', 'ban']) }).parse(req.body)
    res.json(atomic(() => reviewUserReport(report, action, req.uid)))
  })

  app.get('/api/admin/log', adminOnly, (req, res) => {
    const q = z
      .string()
      .trim()
      .max(60)
      .default('')
      .parse(req.query.q ?? '')
    const size = z.coerce.number().int().min(1).max(50).default(50).parse(req.query.size)
    const anchor = z.coerce
      .number()
      .int()
      .positive()
      .default(Number.MAX_SAFE_INTEGER)
      .parse(req.query.anchor)
    const skip = offset.parse(req.query.offset)
    const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'
    const rows = all(
      `select * from admin_log where id<=? ${q ? "and (action like ? escape '\\' or target like ? escape '\\')" : ''} order by id desc limit ? offset ?`,
      anchor,
      ...(q ? [like, like] : []),
      size + 1,
      skip,
    )
    const admins = people(rows.map((l) => l.admin))
    res.json({
      items: rows.slice(0, size).map((l) => ({
        ...l,
        admin: l.admin ? admins.get(l.admin) : null,
        detail: l.detail ? JSON.parse(l.detail) : null,
      })),
      more: rows.length > size,
    })
  })
}
