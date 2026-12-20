import { env, check, hash } from './common.js'
export const providers = {
  github: {
    name: 'GitHub',
    id: env.GITHUB_CLIENT_ID || env.GH_CLIENT,
    secret: env.GITHUB_CLIENT_SECRET || env.GH_SECRET,
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    profile: 'https://api.github.com/user',
  },
  google: {
    name: 'Google',
    id: env.GOOGLE_CLIENT_ID,
    secret: env.GOOGLE_CLIENT_SECRET,
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
  },
  linuxdo: {
    name: 'Linux DO',
    id: env.LINUXDO_CLIENT_ID,
    secret: env.LINUXDO_CLIENT_SECRET,
    authorize: 'https://connect.linux.do/oauth2/authorize',
    token: 'https://connect.linux.do/oauth2/token',
    profile: 'https://connect.linux.do/api/user',
  },
}
export const githubKey = Buffer.from(env.GH_TOKEN_KEY || hash(providers.github.secret || ''), 'hex')
export const enabled = Object.keys(providers).filter(
  (k) => providers[k].id && providers[k].secret && (k !== 'github' || githubKey.length === 32),
)
async function json(url, opts) {
  const res = await fetch(url, { ...opts, redirect: 'error', signal: AbortSignal.timeout(8000) })
  check(res.ok, 'Authorization failed / 授权服务拒绝请求', 502)
  return res.json()
}
function avatar(value, linux) {
  if (!value || typeof value !== 'string' || value.length > 2048) return null
  try {
    const url = new URL(value.replace('{size}', '96'), linux ? 'https://linux.do' : undefined)
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href
  } catch {}
  return null
}
export async function exchange(key, code, redirect, verifier) {
  const p = providers[key]
  const params = {
    code,
    redirect_uri: redirect,
    grant_type: 'authorization_code',
    code_verifier: verifier,
    client_id: p.id,
  }
  const headers = { Accept: 'application/json' }
  if (key === 'linuxdo')
    headers.Authorization = 'Basic ' + Buffer.from(p.id + ':' + p.secret).toString('base64')
  else params.client_secret = p.secret
  const { access_token: access } = await json(p.token, {
    method: 'POST',
    headers,
    body: new URLSearchParams(params),
  })
  check(typeof access === 'string' && access.length > 0, 'Invalid grant', 401)
  const u = await json(p.profile, {
    headers: { 'User-Agent': 'OwQ', Authorization: 'Bearer ' + access, Accept: 'application/json' },
  })
  const google = key === 'google',
    linux = key === 'linuxdo'
  const id = google ? u.sub : u.id
  check(
    google
      ? typeof id === 'string' &&
          /^[\w.-]{1,255}$/.test(id) &&
          u.email_verified === true &&
          typeof u.email === 'string' &&
          u.email.includes('@')
      : Number.isSafeInteger(id) && id > 0,
  )
  const login = google ? u.name || 'Google' : linux ? u.username : u.login
  check(typeof login === 'string' && login.trim() && login.length <= 255)
  if (key === 'github') check(/^[\w-]+$/.test(login))
  if (linux)
    check(
      Number.isInteger(u.trust_level) &&
        u.trust_level >= 0 &&
        u.trust_level <= 4 &&
        u.active !== false &&
        !u.silenced,
    )
  return {
    id: String(id),
    login: login.trim(),
    email: typeof u.email === 'string' ? u.email.slice(0, 320) : null,
    avatar: avatar(u.picture || u.avatar_url || u.avatar_template, linux),
    trust: linux ? u.trust_level : null,
    access,
  }
}
