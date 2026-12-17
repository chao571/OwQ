import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { env, check, token, hash } from './common.js'
import { one, run, atomic, activeSession, visible } from './store.js'
const key = Buffer.from(env.GH_TOKEN_KEY || hash(env.GH_SECRET || ''), 'hex')
export const githubEnabled = !!(env.GH_CLIENT && env.GH_SECRET && key.length === 32)
function encrypt(str) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([cipher.update(str), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
function decrypt(str) {
  const bytes = Buffer.from(str, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()
}
export async function gh(user, path, method = 'GET', auth) {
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
    default_branch: r.default_branch,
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
    head: { ref: r.head.ref },
    changed_files: r.changed_files,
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
    const signal =
      rows.find((c) => c.conclusion === result.ci) ||
      rows.find((c) => c.status !== 'completed') ||
      rows[0]
    if (signal)
      result.check = { name: signal.name, status: signal.status, conclusion: signal.conclusion }
  } catch {
    /* No Checks permission. Never infer a passing test. */
  }
  return result
}

export async function syncPull(e, p, req) {
  const old = JSON.parse(e.pr)
  const user = req?.uid || e.user
  check(!JSON.parse(p.project)?.demo && visible(p.id, user), 'Not found', 404)
  const info = await pull(user, p, old.number, false)
  check(!old.authorId || old.authorId === info.authorId, 'Author changed', 409)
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

const repoCache = new Map()
function identity(req) {
  check(req.uid && activeSession(req), 'Sign in', 401)
  const account = one('select github,login,secret from users where id=?', req.uid)
  check(githubEnabled && account?.secret, 'Connect GitHub / 请关联 GitHub', 403)
  return account
}
function unchanged(req, account) {
  check(identity(req).secret === account.secret, 'GitHub account changed', 409)
}
const returnPath =
  /^\/(?:(?:(?:en|zh)\/)?(?:post|work|user)\/\d+|invite\/[a-f0-9]{48}|explore|messages(?:\/\d+)?|about|notifications|settings|account|mine|saved|inbox|gallery|recent|help|transparency)?(?:\?[^#\s\\]*)?$/
export function oauth(app, signIn, options, limit) {
  const redirect = new URL(
    '/api/github/callback',
    env.ORIGIN || env.PUBLIC_URL || 'http://localhost:' + (env.PORT || 3000),
  ).href
  const flowCookie = options.secure ? '__Host-owq-flow' : 'owq-flow'
  app.post('/api/github', limit(20), (req, res) => {
    check(githubEnabled)
    const { returnTo = req.uid ? '/account' : '/', popup = false } = req.body
    check(
      typeof returnTo === 'string' &&
        returnTo.length <= 2048 &&
        returnPath.test(returnTo) &&
        typeof popup === 'boolean',
    )
    const state = token(),
      expires = Date.now() + 600000
    // Authenticated flows stay bound to the originating session. Guests need a separate nonce cookie.
    if (!req.uid) res.cookie(flowCookie, state, { ...options, httpOnly: true, maxAge: 600000 })
    run(
      'insert into github_flow values(?,?,?,?,?)',
      hash(state),
      req.uid ? req.sid : null,
      expires,
      returnTo,
      +popup,
    )
    res.json({
      completion: hash(state),
      url:
        'https://github.com/login/oauth/authorize?' +
        new URLSearchParams({ client_id: env.GH_CLIENT, state, redirect_uri: redirect }),
    })
  })
  app.get('/api/github/callback', async (req, res) => {
    const { state, code } = req.query
    check(
      githubEnabled && typeof state === 'string' && /^[a-f0-9]{48}$/.test(state),
      'Invalid OAuth state',
      403,
    )
    const digest = hash(state)
    const flow = one('select * from github_flow where digest=? and expires>?', digest, Date.now())
    check(
      flow &&
        (flow.session
          ? req.uid && req.sid === flow.session
          : !req.uid && req.headers.cookie?.split('; ').includes(flowCookie + '=' + state)),
      'Invalid OAuth state',
      403,
    )
    run('delete from github_flow where digest=?', digest)
    if (!flow.session) res.clearCookie(flowCookie, options)
    const finish = (success) =>
      res.redirect(
        (flow.popup ? '/' : flow.returnTo) + '#github-' + (success ? 'ok' : 'cancel') + '=' + digest,
      )
    if (req.query.error === 'access_denied') return finish(false)
    check(typeof code === 'string' && code.length > 0)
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
    check(r.ok && data.access_token, 'GitHub authorization failed')
    const me = await gh(null, '/user', 'GET', data.access_token)
    check(Number.isSafeInteger(me.id) && me.id > 0 && /^[\w-]+$/.test(me.login))
    atomic(() => {
      const id = String(me.id)
      const linked = one('select id from users where github=?', id)
      let uid = req.uid || linked?.id
      if (req.uid) {
        check(activeSession(req), 'Session expired', 401)
        check(!linked || linked.id === uid, 'Already linked', 409)
        const old = one('select github from users where id=?', uid)
        check(!old.github || old.github === id, 'Disconnect the existing account first', 409)
      } else if (!uid) {
        // Never sign into a password account by matching a mutable GitHub login.
        const stem = me.login.slice(0, 21)
        let name = stem
        if (name.length < 2 || one('select 1 from users where name=?', name))
          name = stem + '_' + token().slice(0, 8)
        uid = run('insert into users(name) values(?)', name).lastInsertRowid
      }
      run(
        'update users set github=?,login=?,secret=? where id=?',
        id,
        me.login,
        encrypt(data.access_token),
        uid,
      )
      repoCache.delete(uid)
      if (!req.uid) signIn(req, res, uid)
    })
    finish(true)
  })
  app.post('/api/unlink', (req, res) => {
    check(
      one('select password from users where id=?', req.uid).password ||
        (env.DEMO === '1' && one('select avatar from users where id=?', req.uid).avatar === 15),
      'Set a password first / 请先设置密码',
      409,
    )
    run('update users set github=null,login=null,secret=null where id=?', req.uid)
    repoCache.delete(req.uid)
    res.json({})
  })
  app.get('/api/github/repos', limit(45), async (req, res) => {
    const account = identity(req)
    const page = Number(req.query.page ?? 1)
    check(Number.isInteger(page) && page > 0 && page <= 100)
    const cache = repoCache.get(req.uid)
    if (cache?.page === page && cache.until > Date.now() && cache.key === hash(account.secret))
      return res.json(cache.result)
    const repos = await gh(req.uid, '/user/repos?sort=pushed&per_page=100&page=' + page)
    unchanged(req, account)
    const result = {
      items: repos.map((r) => ({
        id: r.id,
        name: r.full_name,
        private: r.private,
        default_branch: r.default_branch,
        language: r.language,
        stars: r.stargazers_count,
      })),
      more: repos.length === 100 && page < 100,
    }
    if (repoCache.size >= 200) repoCache.delete(repoCache.keys().next().value)
    repoCache.set(req.uid, { key: hash(account.secret), page, until: Date.now() + 45000, result })
    res.json(result)
  })
  const issueLimit = limit(20)
  app.get('/api/github/issue', issueLimit, importIssue)
  app.post('/api/github/issue', issueLimit, importIssue)
  async function importIssue(req, res) {
    const source = req.method === 'GET' ? req.query : req.body
    const account = identity(req)
    const match =
      typeof source.url === 'string' &&
      source.url.match(
        /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/issues\/([1-9]\d{0,9})\/?(?:[?#].*)?$/i,
      )
    check(match && !/\/\.{1,2}$/.test(match[1]) && match[1].length <= 140)
    const [, repo, number] = match
    const meta = await project(req.uid, repo, true)
    unchanged(req, account)
    const issue = await gh(req.uid, '/repos/' + repo + '/issues/' + number)
    check(
      !issue.pull_request && issue.number === Number(number),
      'Expected an issue / 请输入 Issue 链接',
    )
    unchanged(req, account)
    res.json({
      repo,
      private: meta.private,
      title: issue.title,
      body: issue.body || issue.title,
      link: 'https://github.com/' + repo + '/issues/' + number,
    })
  }
  app.get('/api/posts/:id/my-prs', limit(40), async (req, res) => {
    const account = identity(req),
      p = visible(req.params.id, req.uid)
    check(p?.repo && p.state === 'open', 'Not found', 404)
    const current = await project(req.uid, p.repo, p.private)
    check(current.id === JSON.parse(p.project).id, 'Repository changed', 409)
    unchanged(req, account)
    const query = 'repo:' + p.repo + ' is:pr is:open author:' + account.login
    const rows = await gh(req.uid, '/search/issues?per_page=100&q=' + encodeURIComponent(query))
    unchanged(req, account)
    check(visible(p.id, req.uid)?.project === p.project, 'Not found', 404)
    const items = rows.items
      .filter(
        (x) =>
          x.pull_request &&
          x.state === 'open' &&
          String(x.user?.id) === account.github &&
          x.repository_url?.toLowerCase() === 'https://api.github.com/repos/' + p.repo.toLowerCase(),
      )
      .map(({ number, title }) => ({ number, title }))
    res.json({ items })
  })
}
