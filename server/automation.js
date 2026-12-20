import express from 'express'
import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { env, check, equal, hash } from './common.js'
import { one, run, all, atomic } from './store.js'
import { syncPull } from './connect.js'

export function queue(post, kind, delay = 600) {
  run('delete from failed_work where post=? and kind=?', post, kind)
  run(
    'insert into work(post,kind,due) values(?,?,?) on conflict(post,kind) do update set due=min(work.due,excluded.due),generation=generation+1',
    post,
    kind,
    Date.now() + delay,
  )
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
async function perform({ post: id, kind }) {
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
}
// Single-process consumer. A newer event replaces the pending row and survives an older completion.
let running = false
export async function drain() {
  if (running) return
  const job = one(
    "select * from work where kind like 'github-%' and due<=? order by due limit 1",
    Date.now(),
  )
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
