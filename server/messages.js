import { z } from 'zod'
import {
  one,
  run,
  all,
  atomic,
  activeSession,
  person,
  people,
  visible,
  linksOf,
  filesByDMs,
} from './store.js'
import { screenshots } from './storage.js'
import { notifyDM } from './updates.js'
import { personal } from './updates.js'
import { check } from './common.js'
import { describe } from './resources.js'
export const url = z
  .string()
  .trim()
  .max(800)
  .refine((s) => {
    if (!s) return true
    try {
      describe(s)
      return true
    } catch {
      return false
    }
  })
  .default('')
export const attachments = { link: url, links: z.array(url).max(8).default([]) }
export function linksJSON(b) {
  const list = [...new Set([b.link, ...b.links].filter(Boolean))]
  check(list.length <= 8, 'Maximum 8 links / 最多 8 条链接')
  return JSON.stringify(list)
}
const id = z.coerce.number().int().positive()
const blocked = (a, b) => !!one('select 1 from blocks where blocker=? and blocked=?', a, b)
export const unread = (u) =>
  u
    ? one('select count(*) n from direct_messages where recipient=? and read_at is null and hidden=0', u)
        .n
    : 0
function peer(req) {
  check(req.uid, 'Sign in', 401)
  const v = id.parse(req.params.peer)
  check(v !== req.uid && one('select 1 from users where id=?', v), 'Invalid recipient', 404)
  return v
}
function context(post, u, v, cache) {
  if (!post) return null
  if (cache?.has(post)) return cache.get(post)
  const p = visible(post, u)
  const value = p && visible(post, v) ? { id: p.id, title: p.title } : null
  cache?.set(post, value)
  return value
}
export function messages(app, limit, attach) {
  app.get('/api/messages', (req, res) => {
    const u = req.uid
    check(u, 'Sign in', 401)
    const rows = all(
      `with chat as (select id,case when sender=? then recipient else sender end peer,
 recipient=? and read_at is null unread from direct_messages where hidden=0 and (recipient=? or sender=?)),
 summary as (select peer,max(id) last,sum(unread) unread from chat group by peer)
 select s.peer,s.unread,substr(m.body,1,90) body,m.created from summary s join direct_messages m on m.id=s.last order by s.last desc`,
      u,
      u,
      u,
      u,
    )
    const users = people(rows.map((r) => r.peer))
    res.json({
      unread: rows.reduce((n, r) => n + r.unread, 0),
      items: rows.map((r) => ({
        user: users.get(r.peer),
        unread: r.unread,
        body: r.body,
        created: r.created,
      })),
    })
  })
  app.get('/api/messages/:peer', (req, res) => {
    const v = peer(req),
      u = req.uid
    const before = id.optional().parse(req.query.before)
    const rows = all(
      'select * from direct_messages where hidden=0 and ((sender=? and recipient=?) or (sender=? and recipient=?)) and id<? order by id desc limit 61',
      u,
      v,
      v,
      u,
      before || Number.MAX_SAFE_INTEGER,
    )
    const slice = rows.slice(0, 60).reverse()
    const fileMap = filesByDMs(slice.map((m) => m.id))
    const ctxCache = new Map()
    res.json({
      user: person(v),
      blocked: blocked(u, v),
      unavailable: blocked(v, u),
      more: rows.length > 60,
      context: context(id.optional().parse(req.query.post), u, v, ctxCache),
      items: slice.map(({ post, ...m }) => ({
        ...m,
        links: linksOf(m),
        post: context(post, u, v, ctxCache),
        files: fileMap.get(m.id) || [],
      })),
    })
  })
  app.post('/api/messages/:peer', limit(40), async (req, res) => {
    const v = peer(req),
      u = req.uid
    check(!req.body.file && !req.body.files, '私信图片请使用 multipart')
    const b = z
      .object({ body: z.string().trim().max(12000).default(''), post: id.optional(), ...attachments })
      .parse(req.body)
    const links = linksJSON(b)
    check(b.body || links !== '[]' || req.files?.length, 'Empty message')
    function allow() {
      check(activeSession(req), 'Session expired', 401)
      check(!blocked(u, v) && !blocked(v, u), 'Conversation unavailable / 无法发送私聊', 403)
      check(!b.post || context(b.post, u, v), 'Request unavailable', 404)
    }
    allow()
    const files = await screenshots(req, 4)
    const mid = atomic(() => {
      allow()
      const key = run(
        'insert into direct_messages(sender,recipient,post,body,links,created) values(?,?,?,?,?,?)',
        u,
        v,
        b.post ?? null,
        b.body,
        links,
        Date.now(),
      ).lastInsertRowid
      attach(u, null, null, files, key)
      return key
    })
    personal(u, 'dm')
    personal(v, 'dm')
    notifyDM(mid)
    res.json({ id: mid })
  })
  app.post('/api/messages/:peer/:action', limit(100), (req, res) => {
    const v = peer(req),
      u = req.uid,
      a = req.params.action
    if (a === 'read') {
      const last = id.parse(req.body.id)
      if (
        run(
          'update direct_messages set read_at=? where sender=? and recipient=? and id<=? and read_at is null',
          Date.now(),
          v,
          u,
          last,
        ).changes
      )
        personal(u, 'read')
    } else if (['block', 'unblock'].includes(a)) {
      if (a === 'block') run('insert or ignore into blocks values(?,?,?)', u, v, Date.now())
      else run('delete from blocks where blocker=? and blocked=?', u, v)
      personal(u, 'dm')
      personal(v, 'dm')
    } else if (a === 'delete') {
      // Senders can take back their own messages.
      check(
        run('update direct_messages set hidden=1 where id=? and sender=? and recipient=?', id.parse(req.body.id), u, v)
          .changes,
        'Not found',
        404,
      )
      personal(u, 'dm')
      personal(v, 'dm')
    } else if (a === 'report') {
      const m = id.parse(req.body.id)
      check(
        one('select 1 from direct_messages where sender=? and recipient=? and id=?', v, u, m),
        'Not found',
        404,
      )
      run(
        'insert or ignore into dm_reports(dm,reason,created) values(?,?,?)',
        m,
        z.string().trim().min(1).max(500).parse(req.body.reason),
        Date.now(),
      )
    } else check(false, 'Not found', 404)
    res.json({ ok: true })
  })
}
