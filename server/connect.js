import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { signIn } from './auth.js'
import { env, check, token, hash } from './common.js'
import { one, run, activeSession } from './store.js'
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
async function gh(user, path, auth) {
  if (!auth) {
    const row = one('select secret from users where id=?', user)
    check(githubEnabled && row?.secret, 'Connect GitHub / 请先关联 GitHub', 403)
    auth = decrypt(row.secret)
  }
  const r = await fetch('https://api.github.com' + path, {
    headers: { Authorization: 'Bearer ' + auth, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  })
  check(r.ok, 'Check GitHub authorization and resource / 请检查 GitHub 授权与资源地址', 422)
  return r.json()
}
export function oauth(app, limit) {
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
          /^\/(?:explore|gallery|settings|notifications|mine|saved|about|invite\/[a-f0-9]{48}|(?:(?:en|zh)\/)?(?:post|work|user)\/\d+)?\/?$/.test(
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
    let uid = one('select id from users where github=?', gid)?.id
    if (flow.session) {
      check(activeSession(req) && (!uid || uid === req.uid), 'Already linked or expired', 409)
      uid = req.uid
    } else if (!uid) {
      let name = me.login.slice(0, 30)
      if (name.length < 2 || one('select 1 from users where name=?', name))
        name = name.slice(0, 20) + '_' + token().slice(0, 8)
      uid = run('insert into users(name) values(?)', name).lastInsertRowid
    }
    run(
      'update users set github=?,login=?,secret=? where id=?',
      gid,
      me.login,
      encrypt(data.access_token),
      uid,
    )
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
export async function pull(user, post, number) {
  const r = await gh(user, '/repos/' + post.repo + '/pulls/' + number)
  const owner = one('select github from users where id=?', user)
  check(
    r.base?.repo &&
      r.head &&
      r.user &&
      (!r.base.repo.private || post.private) &&
      /^[a-f0-9]{40}$/i.test(r.head.sha) &&
      r.base.repo.id === JSON.parse(post.project).id &&
      String(r.user.id) === owner.github,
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
