import express from 'express'
import { z } from 'zod'
import { equal } from './common.js'
import { changed } from './stream.js'
import { createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { signIn } from './auth.js'
import { env, check, token, hash } from './common.js'
import { one, all, visible, atomic, run, activeSession } from './store.js'
export const githubEnabled = !!(env.GH_CLIENT && env.GH_SECRET)
const key = Buffer.from(hash(env.GH_TOKEN_KEY || env.GH_SECRET || ''), 'hex')
const encryptionKey = env.GH_TOKEN_KEY ? Buffer.from(env.GH_TOKEN_KEY, 'hex') : key
check(encryptionKey.length === 32, 'Invalid GH_TOKEN_KEY')
function encrypt(str) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
  const body = Buffer.concat([cipher.update(str), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
function decrypt(str) {
  const bytes = Buffer.from(str, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12))
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()
}
async function gh(user, path, auth, method = 'GET') {
  if (!auth) {
    const row = one('select secret from users where id=?', user)
    check(githubEnabled && row?.secret, 'Connect GitHub / 请先关联 GitHub', 403)
    auth = decrypt(row.secret)
  }
  const r = await fetch('https://api.github.com' + path, {
    method,
    headers: { Authorization: 'Bearer ' + auth, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  })
  check(r.ok, 'Check GitHub authorization and resource / 请检查 GitHub 授权与资源地址', 422)
  return r.json()
}
export function oauth(app, limit) {
  githubRoutes(app, limit)
  const origin = env.ORIGIN || 'http://localhost:' + (env.PORT || 3000)
  const redirect = origin + '/api/github/callback'
  const opts = {
    httpOnly: true,
    secure: origin.startsWith('https:'),
    sameSite: 'lax',
    path: '/api/github/callback',
  }
  app.post('/api/github', limit(20), (req, res) => {
    check(githubEnabled, 'GitHub disabled', 404)
    const state = token()
    const { returnTo = null } = req.body
    if (returnTo !== null) {
      check(typeof returnTo === 'string' && returnTo.length <= 2048 && /^\/(?![/\\])/.test(returnTo))
      const dest = new URL(returnTo, origin)
      check(
        dest.origin === origin &&
          !dest.hash &&
          /^\/(?:messages(?:\/\d+)?|explore|gallery|settings|notifications|mine|saved|about|invite\/[a-f0-9]{48}|(?:(?:en|zh)\/)?(?:post|work|user)\/\d+)?\/?$/.test(
            dest.pathname,
          ) &&
          dest.pathname + dest.search === returnTo,
        'Invalid return path',
      )
    }
    run(
      'insert into oauth(state,session,expires,returnTo) values(?,?,?,?)',
      hash(state),
      req.uid ? req.sid : null,
      Date.now() + 600000,
      returnTo,
    )
    res.cookie('owq_state', state, { ...opts, maxAge: 600000 })
    res.json({
      completion: hash(state),
      url:
        'https://github.com/login/oauth/authorize?' +
        new URLSearchParams({ client_id: env.GH_CLIENT, state, redirect_uri: redirect }),
    })
  })
  app.get('/api/github/callback', limit(20), async (req, res) => {
    const { state, code } = req.query
    check(
      githubEnabled &&
        typeof state === 'string' &&
        (typeof code === 'string' || req.query.error === 'access_denied') &&
        req.headers.cookie?.split('; ').includes('owq_state=' + state),
      'Invalid OAuth state',
      403,
    )
    const flow = one(
      'delete from oauth where state=? and expires>? returning session,returnTo',
      hash(state),
      Date.now(),
    )
    check(flow && flow.session === (req.uid ? req.sid : null), 'Invalid session', 403)
    res.clearCookie('owq_state', opts)
    if (req.query.error === 'access_denied')
      return res.redirect((flow.returnTo || '/') + '#owq-cancel=' + hash(state))
    const r = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: env.GH_CLIENT,
        client_secret: env.GH_SECRET,
        redirect_uri: redirect,
        code,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    const data = await r.json()
    check(data.access_token, 'GitHub authorization failed')
    const me = await gh(null, '/user', data.access_token)
    check(Number.isSafeInteger(me.id) && /^[a-z0-9-]+$/i.test(me.login))
    const gid = String(me.id)
    const encrypted = encrypt(data.access_token)
    const uid = atomic(() => {
      let id = one('select id from users where github=?', gid)?.id
      if (flow.session) {
        check(activeSession(req) && (!id || id === req.uid), 'Already linked or expired', 409)
        id = req.uid
      } else if (!id) {
        let name = me.login.slice(0, 30)
        if (name.length < 2 || one('select 1 from users where name=?', name))
          name = name.slice(0, 20) + '_' + token().slice(0, 8)
        id = run('insert into users(name) values(?)', name).lastInsertRowid
      }
      run('update users set github=?,login=?,secret=? where id=?', gid, me.login, encrypted, id)
      return id
    })
    signIn(req, res, uid)
    res.redirect(flow.returnTo ? flow.returnTo + '#owq-auth=' + hash(state) : '/?github=' + hash(state))
  })
  app.post('/api/unlink', (req, res) => {
    check(
      run(
        'update users set github=null,login=null,secret=null where id=? and password is not null',
        req.uid,
      ).changes,
      'Password required',
      403,
    )
    res.json({})
  })
}
export async function project(user, repo, privatePost) {
  const r = await gh(user, '/repos/' + repo)
  check(!r.private || privatePost, 'Private repo requires a private post / 私有仓库仅限私有需求')
  check(r.full_name.toLowerCase() === repo.toLowerCase())
  return {
    id: r.id,
    name: r.full_name,
    language: r.language,
    stars: r.stargazers_count,
    private: r.private,
  }
}
export async function pull(user, post, number, author = true) {
  const r = await gh(user, '/repos/' + post.repo + '/pulls/' + number)
  const owner = one('select github from users where id=?', user)
  check(
    r.base?.repo &&
      r.head &&
      r.user &&
      (!r.base.repo.private || post.private) &&
      /^[a-f0-9]{40}$/i.test(r.head.sha) &&
      r.base.repo.id === JSON.parse(post.project).id &&
      (!author || String(r.user.id) === owner.github),
    'Check PR author and repository / 请提交本人在该仓库的 PR',
  )
  const result = {
    number,
    title: r.title,
    branch: r.head.ref,
    files: r.changed_files,
    additions: r.additions,
    deletions: r.deletions,
    authorId: String(r.user.id),
    sha: r.head.sha,
    state: r.merged ? 'merged' : r.state,
    ci: 'unknown',
    at: Date.now(),
  }
  try {
    const checks = await gh(
      user,
      '/repos/' + post.repo + '/commits/' + r.head.sha + '/check-runs?per_page=100',
    )
    const rows = checks.check_runs
    if (rows.length)
      result.ci = rows.some((c) =>
        ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(
          c.conclusion,
        ),
      )
        ? 'failure'
        : rows.some((c) => c.status !== 'completed')
          ? 'pending'
          : checks.total_count === rows.length &&
              rows.every((c) => ['success', 'neutral', 'skipped'].includes(c.conclusion))
            ? 'success'
            : 'unknown'
  } catch {
    /* No Checks permission. Never infer a passing test. */
  }
  return result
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
            run('insert or replace into pr_queue(event,at) values(?,?)', e.id, Date.now())
        }
      })
      res.sendStatus(202)
    },
  )
}
export async function syncPull(e, p, req) {
  const old = JSON.parse(e.pr)
  const user = req?.uid || e.user
  check(visible(p.id, user), 'Not found', 404)
  const info = await pull(user, p, old.number, false)
  const author = old.authorId || one('select github from users where id=?', e.user)?.github
  check(author && author === info.authorId, 'Author changed', 409)
  atomic(() => {
    check(visible(p.id, user) && (!req || activeSession(req)), 'Not found', 404)
    if (
      !run('update events set pr=? where id=? and redacted=0 and pr=?', JSON.stringify(info), e.id, e.pr)
        .changes
    )
      return
    if (old.sha !== info.sha || old.ci !== info.ci || old.state !== info.state)
      run(
        'insert or ignore into pr_history values(?,?,?,?,?)',
        e.id,
        info.sha,
        info.state,
        info.ci,
        info.at,
      )
  })
}
function visiblePost(req) {
  const p = visible(z.coerce.number().int().positive().parse(req.params.id), req.uid)
  check(req.uid && p?.repo && p.project && !JSON.parse(p.project)?.demo, 'Unavailable', 404)
  return p
}
function githubRoutes(app, limit) {
  app.use('/hooks/github', limit(120))
  webhook(app)
  app.get('/api/github/repos', limit(30), async (req, res) => {
    check(req.uid, 'Sign in', 401)
    const page = z.coerce.number().int().positive().max(1000).default(1).parse(req.query.page)
    const list = await gh(req.uid, '/user/repos?sort=updated&per_page=100&page=' + page)
    check(activeSession(req), 'Session expired', 401)
    res.json({
      items: list.map((r) => ({ name: r.full_name, private: r.private })),
      more: list.length === 100,
    })
  })
  app.get('/api/github/issue', limit(30), async (req, res) => {
    check(req.uid, 'Sign in', 401)
    const match = String(req.query.url).match(
      /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/issues\/(\d+)\/?$/i,
    )
    check(match && !/\/\.{1,2}$/.test(match[1]), 'Invalid issue')
    const r = await project(req.uid, match[1], true)
    const issue = await gh(req.uid, '/repos/' + r.name + '/issues/' + match[2])
    check(activeSession(req) && !issue.pull_request, 'Invalid issue')
    res.json({
      repo: r.name,
      private: r.private,
      title: issue.title.slice(0, 120),
      body: (issue.body || issue.title).slice(0, 12000),
    })
  })
  app.get('/api/posts/:id/my-prs', limit(40), async (req, res) => {
    const p = visiblePost(req),
      u = one('select github,login from users where id=?', req.uid)
    check(u.github, 'Connect GitHub', 403)
    const repo = await project(req.uid, p.repo, p.private)
    check(repo.id === JSON.parse(p.project).id)
    const search = 'repo:' + p.repo + ' is:pr is:open author:' + u.login
    const result = await gh(req.uid, '/search/issues?per_page=100&q=' + encodeURIComponent(search))
    check(activeSession(req) && visiblePost(req).project === p.project, 'Expired', 401)
    res.json({
      items: result.items
        .filter((r) => String(r.user.id) === u.github)
        .map((r) => ({ number: r.number, title: r.title })),
    })
  })
  app.post('/api/posts/:id/fork', limit(10), async (req, res) => {
    const p = visiblePost(req),
      repo = await project(req.uid, p.repo, p.private)
    check(
      repo.id === JSON.parse(p.project).id &&
        activeSession(req) &&
        visiblePost(req).project === p.project,
    )
    const fork = await gh(req.uid, '/repos/' + p.repo + '/forks', null, 'POST')
    check(/^https:\/\/github\.com\//.test(fork.html_url))
    res.json({ url: fork.html_url })
  })
  app.post('/api/posts/:id/sync', limit(30), async (req, res) => {
    const p = visiblePost(req),
      id = z.coerce.number().int().positive().parse(req.body.id)
    const e = one(
      'select * from events where id=? and post=? and redacted=0 and pr is not null',
      id,
      p.id,
    )
    check(e, 'Unknown PR', 404)
    await syncPull(e, p, req)
    changed(p.id, 'github')
    res.json({ ok: true })
  })
}
let draining = false
async function refreshPR() {
  if (draining) return
  const item = one('select * from pr_queue where at<=? order by at limit 1', Date.now())
  if (!item) return
  draining = true
  try {
    const e = one('select * from events where id=? and pr is not null and redacted=0', item.event)
    const p = e && visible(e.post, e.user)
    if (p) {
      await syncPull(e, p)
      changed(p.id, 'github')
    }
    run('delete from pr_queue where event=? and at=?', item.event, item.at)
  } catch {
    if (item.attempt >= 5) run('delete from pr_queue where event=? and at=?', item.event, item.at)
    else
      run(
        'update pr_queue set at=?,attempt=attempt+1 where event=? and at=?',
        Date.now() + 2000 * 2 ** item.attempt,
        item.event,
        item.at,
      )
  } finally {
    draining = false
  }
}
if (githubEnabled && env.GH_WEBHOOK_SECRET) setInterval(refreshPR, 700).unref()
