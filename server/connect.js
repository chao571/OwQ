import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { env, check, token } from './common.js'
import { one, run, atomic, activeSession, visible } from './store.js'
export const githubEnabled = !!(
  env.GH_CLIENT &&
  env.GH_SECRET &&
  env.ORIGIN &&
  Buffer.from(env.GH_TOKEN_KEY || '', 'hex').length === 32
)
function encrypt(str) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', Buffer.from(env.GH_TOKEN_KEY, 'hex'), iv)
  const body = Buffer.concat([cipher.update(str), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
function decrypt(str) {
  const bytes = Buffer.from(str, 'base64')
  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(env.GH_TOKEN_KEY, 'hex'),
    bytes.subarray(0, 12),
  )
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
export function oauth(app) {
  const redirect = env.ORIGIN + '/api/github/callback'
  app.post('/api/github', (req, res) => {
    check(githubEnabled)
    const state = token()
    run('update sessions set oauth=?,deadline=? where id=?', state, Date.now() + 600000, req.sid)
    res.json({
      url:
        'https://github.com/login/oauth/authorize?' +
        new URLSearchParams({ client_id: env.GH_CLIENT, state, redirect_uri: redirect }),
    })
  })
  app.get('/api/github/callback', async (req, res) => {
    const { state, code } = req.query
    check(
      githubEnabled &&
        req.uid &&
        typeof state === 'string' &&
        typeof code === 'string' &&
        run(
          'update sessions set oauth=null where id=? and oauth=? and deadline>?',
          req.sid,
          state,
          Date.now(),
        ).changes,
      'Invalid OAuth state',
      403,
    )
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
    const me = await gh(null, '/user', 'GET', data.access_token)
    check(activeSession(req), 'Session expired', 401)
    check(
      !one('select id from users where github=? and id!=?', String(me.id), req.uid),
      'Already linked',
      409,
    )
    run(
      'update users set github=?,login=?,secret=? where id=?',
      String(me.id),
      me.login,
      encrypt(data.access_token),
      req.uid,
    )
    res.redirect('/#account')
  })
  app.post('/api/unlink', (req, res) => {
    run('update users set github=null,login=null,secret=null where id=?', req.uid)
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

export async function syncPull(e, p, req) {
  const old = JSON.parse(e.pr)
  const user = req?.uid || e.user
  check(visible(p.id, user), 'Not found', 404)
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
