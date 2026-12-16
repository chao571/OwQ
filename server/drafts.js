import { z } from 'zod'
import { one, run, activeSession } from './store.js'
import { check, hash, token } from './common.js'
import { download } from './storage.js'
import { origin } from './dispatch.js'

export const draftId = z.string().regex(/^[a-f0-9]{48}$/)
export function saveDraft(req, pool, input, pics) {
  check(req.agent, '请使用 Agent 凭据', 403)
  const now = Date.now(),
    expires = now + 1800000,
    id = token()
  check(
    one('select count(*) n from drafts where user=? and expires>?', req.uid, now).n < 10,
    '待确认草稿过多',
    409,
  )
  // Store validated image references only (inline WebP in local demo mode).
  const pictures = pics.map((f) => ({ ...f, data: f.data?.toString('base64') ?? null }))
  const { body, method, parent, stage, links } = input
  run(
    'insert into drafts(id,user,post,pool,agent,content,pictures,expires) values(?,?,?,?,?,?,?,?)',
    id,
    req.uid,
    req.post.id,
    pool,
    req.agent,
    JSON.stringify({ body, method, parent, stage, links }),
    JSON.stringify(pictures),
    expires,
  )
  return { id, expires, pool, confirm: origin + '/account?draft=' + id }
}
export function readDraft(req, id) {
  check(req.uid && !req.agent, '请登录网页确认', 403)
  const row = one(
    `select d.*,p.title,b.amount,t.name from drafts d join posts p on p.id=d.post
    join pools b on b.id=d.pool join agent_tokens t on t.digest=d.agent and t.user=d.user
    where d.id=? and d.user=? and d.expires>? and p.private=0 and p.hidden=0 and b.state='open'`,
    draftId.parse(id),
    req.uid,
    Date.now(),
  )
  check(row, '草稿已处理、过期或悬赏已关闭', 404)
  return {
    ...row,
    content: JSON.parse(row.content),
    pictures: JSON.parse(row.pictures).map((f) => ({
      ...f,
      data: f.data ? Buffer.from(f.data, 'base64') : null,
    })),
  }
}
export function draftRoutes(app, limit) {
  app.get('/api/drafts/:id', (req, res) => {
    const { id, title, post, amount, pool, name, content, pictures, expires } = readDraft(
      req,
      req.params.id,
    )
    res.json({
      id,
      title,
      post,
      amount,
      pool,
      name,
      content,
      expires,
      images: pictures.map((f) => f.name),
    })
  })
  app.get('/api/drafts/:id/image/:index', limit(60), async (req, res) => {
    const { id, index } = req.params
    const f = readDraft(req, id).pictures[z.coerce.number().int().min(0).max(3).parse(index)]
    check(f, 'Not found', 404)
    const data = f.key ? await download(f.key) : f.data
    check(activeSession(req) && readDraft(req, id) && hash(data) === f.digest, '图片已失效', 403)
    res.set('Content-Security-Policy', "default-src 'none'; sandbox").type('webp').end(data)
  })
  app.post('/api/drafts/:id/discard', (req, res) => {
    check(
      run('delete from drafts where id=? and user=?', draftId.parse(req.params.id), req.uid).changes,
      '草稿已失效',
      404,
    )
    res.json({ ok: true })
  })
}
