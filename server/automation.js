import express from 'express'
import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { env, check, equal, hash } from './common.js'
import { one, run, all, atomic } from './store.js'
import { pull, assist } from './connect.js'

export function reserveBudget(low = false) {
  const key = (low ? 'decision-' : 'usage-') + new Date().toISOString().slice(0, 10)
  const used = Number(one('select value from meta where key=?', key)?.value || 0)
  check(
    used < Number(low ? env.DECISION_DAILY_LIMIT || 300 : env.AI_DAILY_LIMIT || 100),
    'Daily AI limit / 今日调用已达上限',
    429,
  )
  run('insert or replace into meta values(?,?)', key, String(used + 1))
}
export const normalized = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
export function queue(post, kind, delay = 600) {
  run('insert or replace into work(post,kind,due) values(?,?,?)', post, kind, Date.now() + delay)
}
export function evaluate(p, event, kind, user) {
  if (p.private || p.hidden) return
  const count = (k) =>
    one('select count(*) n from events where post=? and kind=? and redacted=0', p.id, k).n
  const flag = (reason) => run('insert or ignore into flags values(?,?,?)', p.id, event, reason)
  if (kind === 'post') {
    const match = one(
      'select id from posts where private=0 and id!=? and lower(title)=lower(?) order by created desc limit 1',
      p.id,
      p.title,
    )
    if (match) {
      flag('similar title')
      save(p.id, 'related', String(match.id))
    }
  }
  if (kind === 'submit') {
    if (
      one(
        'select 1 from events e join posts a on a.id=e.post where e.id!=? and a.private=0 and e.fingerprint=(select fingerprint from events where id=?)',
        event,
        event,
      )
    )
      flag('repeated work')
    if (
      one(
        "select 1 from events where user=? and kind='submit' and created>? group by user having count(*)>6",
        user,
        Date.now() - 60000,
      )
    )
      flag('burst')
  }
  if (
    kind === 'award' &&
    one(
      'select 1 from posts a join events e on a.accepted=e.id where a.private=0 and a.owner=? and e.user=? and a.price>0',
      user,
      p.owner,
    )
  )
    flag('reciprocal awards')
  if (env.DECISION_KEY && ['post', 'submit'].includes(kind)) queue(p.id, 'classify')
  if (!env.AI_KEY) return
  if (kind === 'hold') queue(p.id, 'dispute')
  if (kind === 'comment' && count('comment') % 5 === 0) queue(p.id, 'summary')
  if (kind === 'submit' && count('submit') % 3 === 0) queue(p.id, 'review')
}
function save(id, kind, value) {
  run('insert or replace into insights values(?,?,?)', id, kind, value)
}
export function webhook(app) {
  app.post('/hooks/github', express.raw({ type: 'application/json', limit: '2mb' }), (req, res) => {
    check(env.GH_WEBHOOK_SECRET && Buffer.isBuffer(req.body), 'Webhook disabled', 403)
    const signature =
      'sha256=' + createHmac('sha256', env.GH_WEBHOOK_SECRET).update(req.body).digest('hex')
    check(equal(req.get('x-hub-signature-256'), signature), 'Invalid signature', 401)
    const type = req.get('x-github-event'),
      key = hash(req.body)
    if (!['pull_request', 'check_run', 'check_suite', 'push'].includes(type)) return res.sendStatus(204)
    const payload = JSON.parse(req.body)
    const repo = z.number().int().positive().parse(payload.repository?.id)
    atomic(() => {
      if (!run('insert or ignore into deliveries values(?,?)', key, Date.now()).changes) return
      run('delete from deliveries where at<?', Date.now() - 7 * 86400000)
      for (const e of all(
        "select e.post,e.id,e.pr from events e join posts p on p.id=e.post where e.pr is not null and e.redacted=0 and json_extract(p.project,'$.id')=?",
        repo,
      )) {
        const pr = JSON.parse(e.pr),
          checkRun = payload.check_run || payload.check_suite
        if (
          payload.number === pr.number ||
          checkRun?.head_sha === pr.sha ||
          checkRun?.pull_requests?.some((r) => r.number === pr.number) ||
          type === 'push'
        )
          queue(e.post, 'github-' + e.id)
      }
    })
    res.sendStatus(202)
  })
}
const decision = z.object({
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(22)
        .regex(/^[\p{L}\p{N} +.#_-]+$/u),
    )
    .max(4),
  risk: z.enum(['low', 'review']),
  related: z.number().int().nullable(),
  duplicate: z.boolean(),
})
async function perform({ post: id, kind }) {
  const p = one('select * from posts where id=?', id)
  if (kind.startsWith('github-')) {
    const e = one(
      'select id,user,pr from events where id=? and post=? and redacted=0',
      Number(kind.slice(7)),
      id,
    )
    if (!e?.pr) return
    const info = await pull(e.user, p, JSON.parse(e.pr).number, false)
    run('update events set pr=? where id=? and redacted=0', JSON.stringify(info), e.id)
    return
  }
  if (p.private || p.hidden) return
  const low = kind === 'classify'
  const translation = ['en', 'zh'].includes(kind)
  const peers = low
    ? all('select id,title from posts where private=0 and id!=? order by created desc limit 12', id)
    : []
  const messages = all(
    "select id,kind,substr(body,1,400) body from events where post=? and redacted=0 and kind in ('submit','comment') order by id desc limit 10",
    id,
  )
  const data = translation
    ? { title: p.title, body: p.body.slice(0, 5500) }
    : { title: p.title, body: p.body.slice(0, 1000), peers, messages }
  const language = translation
    ? kind === 'en'
      ? 'English'
      : 'Chinese'
    : /[\u4e00-\u9fff]/.test(p.title)
      ? 'Chinese'
      : 'English'
  const key = hash(JSON.stringify([kind, data, language, low ? env.DECISION_MODEL : env.AI_MODEL]))
  let output = one('select value from meta where key=?', key)?.value
  if (!output) {
    reserveBudget(low)
    output = await assist(translation ? 'translate' : kind, data, language)
  }
  if (
    one('select hidden from posts where id=?', id).hidden ||
    messages.some((e) => one('select redacted from events where id=?', e.id).redacted)
  )
    return
  if (low) {
    const result = decision.parse(JSON.parse(output))
    if (result.risk === 'review' || result.duplicate)
      run('insert or ignore into flags values(?,0,?)', id, 'model review')
    if (peers.some((r) => r.id === result.related)) save(id, 'related', String(result.related))
    save(id, 'tags', result.tags.join(','))
    if (!p.tags) run("update posts set tags=? where id=? and tags=''", result.tags.join(','), id)
  } else save(id, kind, output)
  run('insert or replace into meta values(?,?)', key, output)
}
// Single-process consumer. A newer event replaces the pending row and survives an older completion.
let running = false
export async function drain() {
  if (running) return
  const job = one(
    "select * from work where due<=? order by (kind like 'github-%') desc,due limit 1",
    Date.now(),
  )
  if (!job) return
  running = true
  const match = [job.post, job.kind, job.due]
  try {
    await perform(job)
    run('delete from work where post=? and kind=? and due=?', ...match)
  } catch (e) {
    const later = e.codeHTTP === 429 ? 86400000 : 30000 * 2 ** job.attempts
    if (job.attempts < 3)
      run(
        'update work set attempts=attempts+1,due=? where post=? and kind=? and due=?',
        Date.now() + later,
        ...match,
      )
    else run('delete from work where post=? and kind=? and due=?', ...match)
    console.warn('Background task deferred', job.kind, job.attempts)
  } finally {
    running = false
  }
}
