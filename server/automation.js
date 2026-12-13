import { inspect, peers } from './discovery.js'
import express from 'express'
import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { env, check, equal, hash } from './common.js'
import { one, run, all, atomic } from './store.js'
import { syncPull } from './connect.js'
import { assist } from './models.js'

export function queue(post, kind, delay = 600) {
  run('delete from failed_work where post=? and kind=?', post, kind)
  run(
    'insert into work(post,kind,due) values(?,?,?) on conflict(post,kind) do update set due=min(work.due,excluded.due),generation=generation+1',
    post,
    kind,
    Date.now() + delay,
  )
}
export function evaluate(p, event, kind, user) {
  if (p.private || p.hidden) return
  const count = (k) =>
    one('select count(*) n from events where post=? and kind=? and redacted=0', p.id, k).n
  const flag = (reason) => run('insert or ignore into flags values(?,?,?)', p.id, event, reason)
  inspect(p, event, kind, user)
  if (kind === 'submit') {
    if (
      one(
        'select 1 from events e join posts a on a.id=e.post where e.id!=? and a.private=0 and a.hidden=0 and e.redacted=0 and e.fingerprint=(select fingerprint from events where id=?)',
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
      'select 1 from posts a join awards b on b.post=a.id join events e on b.event=e.id where a.private=0 and a.hidden=0 and e.redacted=0 and a.owner=? and e.user=? and a.price>0',
      user,
      p.owner,
    )
  )
    flag('reciprocal awards')
  if (
    env.DECISION_KEY &&
    ((kind === 'post' && !p.tags) ||
      (kind === 'submit' && (count('submit') === 1 || count('submit') % 5 === 0)))
  )
    queue(p.id, 'classify')
  if (!env.AI_KEY) return
  if (!env.DECISION_KEY && kind === 'post' && !p.tags) queue(p.id, 'tags')
  if (kind === 'hold') queue(p.id, 'dispute')
  if (kind === 'comment' && count('comment') % 5 === 0) queue(p.id, 'summary')
  if (kind === 'submit' && count('submit') % 3 === 0) queue(p.id, 'review')
}
function save(id, kind, value) {
  run('insert or replace into insights values(?,?,?)', id, kind, value)
}
export function webhook(app) {
  app.post(
    '/hooks/github',
    express.raw({ type: 'application/json', limit: '2mb', inflate: false }),
    (req, res) => {
      check(env.GH_WEBHOOK_SECRET && Buffer.isBuffer(req.body), 'Webhook disabled', 403)
      const signature =
        'sha256=' + createHmac('sha256', env.GH_WEBHOOK_SECRET).update(req.body).digest('hex')
      check(equal(req.get('x-hub-signature-256'), signature), 'Invalid signature', 401)
      const type = req.get('x-github-event'),
        key = hash(req.body)
      if (!['pull_request', 'check_run', 'check_suite', 'push'].includes(type))
        return res.sendStatus(204)
      const payload = z
        .looseObject({ repository: z.object({ id: z.number() }) })
        .parse(JSON.parse(req.body))
      const repo = z.number().int().positive().parse(payload.repository?.id)
      atomic(() => {
        if (!run('insert or ignore into deliveries values(?,?)', key, Date.now()).changes) return
        run('delete from deliveries where at<?', Date.now() - 7 * 86400000)
        for (const e of all(
          "select e.post,e.id,e.pr from events e join posts p on p.id=e.post where e.pr is not null and p.hidden=0 and e.redacted=0 and json_extract(p.project,'$.id')=?",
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
    },
  )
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
async function perform({ post: id, kind, generation }) {
  const p = one('select * from posts where id=?', id)
  if (kind.startsWith('github-')) {
    const e = one(
      'select id,user,pr from events where id=? and post=? and redacted=0',
      Number(kind.slice(7)),
      id,
    )
    if (!e?.pr) return
    if (!p.hidden) await syncPull(e, p)
    return
  }
  if (p.private || p.hidden) return
  if (kind === 'tags') {
    if (p.tags) return
    const valid = () =>
      one(
        "select 1 from posts where id=? and hidden=0 and private=0 and tags='' and title=? and body=?",
        id,
        p.title,
        p.body,
      )
    const result = await assist(
      id,
      'tags',
      { title: p.title, body: p.body.slice(0, 1200) },
      'the original language',
      { valid },
    )
    const tags = [
      ...new Set(
        result
          .split(/[,，\n]/)
          .map((x) => x.trim())
          .filter((x) => /^[\p{L}\p{N} .+#_-]{1,22}$/u.test(x)),
      ),
    ].slice(0, 3)
    if (tags.length && valid()) run('update posts set tags=? where id=?', tags.join(','), id)
    return
  }
  const low = kind === 'classify'
  const translation = ['en', 'zh'].includes(kind)
  const candidates = low ? peers(p).map(({ id, title }) => ({ id, title })) : []
  const messages = translation
    ? []
    : all(
        "select id,kind,substr(body,1,400) body from events where post=? and redacted=0 and kind in ('submit','comment') order by id desc limit 10",
        id,
      )
  const data = translation
    ? { title: p.title, body: p.body.slice(0, 5500) }
    : { title: p.title, body: p.body.slice(0, 1000), peers: candidates, messages }
  const language = translation
    ? kind === 'en'
      ? 'English'
      : 'Chinese'
    : /[\u4e00-\u9fff]/.test(p.title)
      ? 'Chinese'
      : 'English'
  const valid = () =>
    one(
      'select 1 from work w join posts p on p.id=w.post where p.private=0 and p.hidden=0 and w.post=? and w.kind=? and w.generation=?',
      id,
      kind,
      generation,
    ) &&
    !messages.some((e) => one('select redacted from events where id=?', e.id).redacted) &&
    candidates.every((e) => one('select 1 from posts where id=? and private=0 and hidden=0', e.id))
  const output = await assist(id, translation ? 'translate' : kind, data, language, {
    valid,
    validate: low ? (v) => decision.parse(JSON.parse(v)) : null,
  })
  if (!valid()) return
  if (low) {
    const result = decision.parse(JSON.parse(output))
    if (result.risk === 'review' || result.duplicate)
      run('insert or ignore into flags values(?,0,?)', id, 'model review')
    if (candidates.some((r) => r.id === result.related)) save(id, 'related', String(result.related))
    save(id, 'tags', result.tags.join(','))
    if (!p.tags) run("update posts set tags=? where id=? and tags=''", result.tags.join(','), id)
  } else save(id, kind, output)
}
// Single-process consumer. A newer event replaces the pending row and survives an older completion.
let running = false
export async function drain() {
  if (running) return
  const job = one('select * from work where due<=? order by due limit 1', Date.now())
  if (!job) return
  running = true
  const match = [job.post, job.kind, job.generation]
  try {
    await perform(job)
    run('delete from work where post=? and kind=? and generation=?', ...match)
  } catch (e) {
    if (e.codeHTTP === 429) {
      run(
        'update work set due=? where post=? and kind=? and generation=?',
        (Math.floor(Date.now() / 86400000) + 1) * 86400000 + 1000,
        ...match,
      )
      return
    }
    const later = 30000 * 2 ** job.attempts
    if (job.attempts < 3)
      run(
        'update work set attempts=attempts+1,due=? where post=? and kind=? and generation=?',
        Date.now() + later,
        ...match,
      )
    else
      atomic(() => {
        if (run('delete from work where post=? and kind=? and generation=?', ...match).changes)
          run('insert or replace into failed_work values(?,?,?)', job.post, job.kind, Date.now())
      })
    console.warn('Background task deferred', job.kind, job.attempts)
  } finally {
    running = false
  }
}
