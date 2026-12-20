import { allowSignup, rememberIP } from './signup-ip.js'
import { externalOnly, env, check, hash, token } from './common.js'
import { activeSession, one, run, atomic } from './store.js'
import { providers, enabled, exchange } from './oauth-providers.js'
const returnPath =
  /^\/(?:(?:(?:en|zh)\/)?(?:post|work|user)\/\d+|invite\/[a-f0-9]{48}|explore|messages(?:\/\d+)?|about|notifications|settings|account|mine|saved|inbox|gallery|recent|help|transparency)?\/?(?:\?[^#\s\\]*)?$/
export function registerOAuth(app, signIn, options, limit, saveGithub) {
  const cookie = options.secure ? '__Host-owq-flow' : 'owq-flow'
  const begin = limit(20),
    callbackLimit = limit(45),
    unlinkLimit = limit(12)
  for (const k of Object.keys(providers)) {
    const p = providers[k],
      base = '/api/oauth/' + k
    const callback = k === 'github' ? '/api/github/callback' : base + '/callback'
    const redirect = new URL(
      callback,
      env.ORIGIN || env.PUBLIC_URL || 'http://localhost:' + (env.PORT || 3000),
    ).href
    app.post(k === 'github' ? [base, '/api/github'] : base, begin, (req, res) => {
      check(enabled.includes(k), 'Provider disabled', 404)
      const { returnTo = req.uid ? '/account' : '/', popup = false } = req.body
      check(
        typeof returnTo === 'string' &&
          returnTo.length <= 2048 &&
          returnPath.test(returnTo) &&
          !returnTo.startsWith('//') &&
          typeof popup === 'boolean',
      )
      const state = token(),
        verifier = token(),
        digest = hash(state)
      if (!req.uid) res.cookie(cookie, state, { ...options, httpOnly: true, maxAge: 600000 })
      run(
        'insert into oauth_flows values(?,?,?,?,?,?,?)',
        digest,
        k,
        req.uid ? req.sid : null,
        verifier,
        Date.now() + 600000,
        returnTo,
        +popup,
      )
      const params = new URLSearchParams({
        client_id: p.id,
        state,
        redirect_uri: redirect,
        response_type: 'code',
        code_challenge_method: 'S256',
        code_challenge: Buffer.from(hash(verifier), 'hex').toString('base64url'),
      })
      if (p.scope) params.set('scope', p.scope)
      res.json({ completion: digest, url: p.authorize + '?' + params })
    })
    app.get(callback, callbackLimit, async (req, res) => {
      const { state, code } = req.query
      check(
        enabled.includes(k) && typeof state === 'string' && /^[a-f0-9]{48}$/.test(state),
        'Invalid OAuth state / 授权请求无效',
        403,
      )
      const digest = hash(state)
      const flow = one(
        'select * from oauth_flows where digest=? and provider=? and expires>?',
        digest,
        k,
        Date.now(),
      )
      check(
        flow &&
          (flow.session
            ? req.uid && req.sid === flow.session
            : !req.uid && req.headers.cookie?.split(/;\s*/).includes(cookie + '=' + state)),
        'Invalid OAuth state / 授权已过期或会话不匹配',
        403,
      )
      check(run('delete from oauth_flows where digest=?', digest).changes, 'State already used', 403)
      if (!flow.session) res.clearCookie(cookie, options)
      const finish = (status) =>
        res.redirect((flow.popup ? '/' : flow.return_to) + '#' + k + '-' + status + '=' + digest)
      if (req.query.error || typeof code !== 'string' || !code || code.length > 4096)
        return finish(req.query.error === 'access_denied' ? 'cancel' : 'error')
      try {
        const profile = await exchange(k, code, redirect, flow.verifier)
        const blocked = atomic(() => {
          const { id, login, email, avatar, trust } = profile
          const linked = one(
            'select a.user_id,u.banned from oauth_accounts a join users u on u.id=a.user_id where a.provider=? and a.provider_id=?',
            k,
            id,
          )
          if (!req.uid && linked?.banned) {
            rememberIP(req, linked.user_id, true)
            return true
          }
          let uid = req.uid || linked?.user_id
          if (req.uid) {
            check(activeSession(req), 'Session expired', 401)
            check(!linked || linked.user_id === uid, 'Already linked / 此身份已绑定其他账号', 409)
            check(
              !one(
                'select 1 from oauth_accounts where provider=? and user_id=? and provider_id<>?',
                k,
                uid,
                id,
              ),
              'Disconnect first / 请先解绑原身份',
              409,
            )
          } else if (!uid) {
            allowSignup(req)
            const stem =
              Array.from(login.replace(/[^\p{L}\p{N}_-]/gu, ''))
                .slice(0, 30)
                .join('') || k
            let name = stem
            if (name.length < 2 || one('select 1 from users where name=?', name))
              name = Array.from(stem).slice(0, 21).join('') + '_' + token().slice(0, 8)
            uid = run('insert into users(name,needs_name) values(?,1)', name).lastInsertRowid
          }
          run(
            'insert into oauth_accounts values(?,?,?,?,?,?,?,?) on conflict(provider,provider_id) do update set login=excluded.login,email=excluded.email,avatar=excluded.avatar,trust_level=excluded.trust_level',
            k,
            id,
            uid,
            login,
            email,
            avatar,
            trust,
            Date.now(),
          )
          if (k === 'github') saveGithub(uid, profile)
          if (!req.uid) signIn(req, res, uid, k)
        })
        if (blocked) return finish('error')
      } catch (e) {
        if (!flow.popup && e.codeHTTP === 409 && !req.get('accept')?.includes('text/html')) throw e
        return finish(e.codeHTTP === 409 ? 'conflict' : 'error')
      }
      finish('ok')
    })
    app.post(
      k === 'github' ? [base + '/unlink', '/api/unlink'] : base + '/unlink',
      unlinkLimit,
      (req, res) => {
        atomic(() => {
          check(
            one('select password from users where id=? and (?=0 or admin=1)', req.uid, +externalOnly)
              ?.password ||
              enabled.some(
                (other) =>
                  other !== k &&
                  one('select 1 from oauth_accounts where user_id=? and provider=?', req.uid, other),
              ),
            'Bind another account first / 请先绑定其他账号',
            409,
          )
          run('delete from oauth_accounts where provider=? and user_id=?', k, req.uid)
          if (k === 'github') saveGithub(req.uid, null)
        })
        res.json({})
      },
    )
  }
}
