import { existsSync } from 'node:fs'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { check, errors, env } from './common.js'
import { run, one, activeSession, close } from './store.js'
import { auth, session } from './auth.js'
import { oauth } from './connect.js'
import { media } from './storage.js'
import { ai } from './models.js'
import { publicPages } from './public.js'
import { messages } from './messages.js'
import { stream, closeStreams } from './stream.js'
import { escrow } from './escrow.js'
import { community } from './community.js'
const app = express()
app.enable('case sensitive routing')
const demo = env.DEMO === '1',
  secure = env.ORIGIN?.startsWith('https://') || false,
  preview = demo && env.CLOUD_PREVIEW === '1'
if (
  !demo &&
  (existsSync((env.DATA_DIR || 'data') + '/owq.sqlite') || one('pragma user_version').user_version === 2)
)
  check(
    one('pragma user_version').user_version === 3,
    'Existing owq.sqlite detected. Back up DATA_DIR and run npm run migrate before starting.',
  )
if (demo) await (await import('./seed.js')).seed()
setInterval(() => {
  for (const t of ['sessions', 'oauth', 'translations'])
    run('delete from ' + t + ' where expires<=?', Date.now())
  run('delete from post_requests where created<?', Date.now() - 86400000)
}, 3600000).unref()
if (env.PROXY_HOPS) app.set('trust proxy', Number(env.PROXY_HOPS))
app.use(
  helmet({
    xFrameOptions: preview ? false : undefined,
    contentSecurityPolicy: {
      directives: {
        'upgrade-insecure-requests': secure ? [] : null,
        'default-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'frame-src': ["'none'"],
        'base-uri': ["'none'"],
        'form-action': ["'self'"],
        'object-src': ["'none'"],
        'frame-ancestors': preview
          ? [
              "'self'",
              'https://chatgpt.com',
              'https://*.chatgpt.com',
              'https://*.chatgpt.site',
              'https://chat.openai.com',
              'app://-',
            ]
          : ["'none'"],
      },
    },
    strictTransportSecurity: secure ? undefined : false,
  }),
)
const limit = (max, windowMs = 60000) =>
  rateLimit({
    limit: max,
    windowMs,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests / 请求过于频繁' },
  })
app.use(
  '/api',
  limit(360),
  session,
  (req, res, next) => {
    res.set('Cache-Control', 'private,no-store')
    if (!['GET', 'HEAD'].includes(req.method)) {
      check(
        req.get('X-OWQ') === '1' &&
          (req.is('application/json') ||
            (req.is('multipart/form-data') &&
              /^\/(?:messages\/\d+|posts(?:\/\d+\/(?:submit|comment))?)\/?$/.test(req.path))) &&
          (!env.ORIGIN || !req.get('origin') || req.get('origin') === env.ORIGIN),
        'Invalid request',
        403,
      )
      if (!req.path.startsWith('/auth/') && req.path !== '/github')
        check(req.uid, 'Sign in / 请先登录', 401)
    }
    next()
  },
  express.json({ limit: '128kb', inflate: false }),
  (req, res, next) => {
    if (req.uid) check(activeSession(req), 'Session expired', 401)
    if (req.method === 'POST' && !req.is('multipart/form-data'))
      check(req.body && !Array.isArray(req.body))
    next()
  },
)
auth(app, limit)
oauth(app, limit)
media(app)
ai(app, limit)
stream(app, limit)
messages(app, limit)
escrow(app, limit)
community(app, limit)
app.use('/api', (_, res) => res.status(404).json({ error: 'Not found' }))
app.get('/health', (_, res) => res.json({ ok: true }))
app.use('/sitemap.xml', limit(90))
app.use(/^\/(?:zh\/|en\/)?(post|work|user)\/\d+\.png$/, limit(50))
publicPages(app)
app.use('/assets', express.static('dist/assets', { immutable: true, maxAge: '1y' }))
app.use(express.static('dist', { maxAge: 0 }))
app.get(
  /^\/(?:messages(?:\/\d+)?|explore|saved|mine|settings|about|notifications|gallery|invite\/[a-f0-9]{48}|(?:post|work|user)\/\d+)\/?$/,
  (_, res) =>
    res
      .set({ 'Cache-Control': 'private,no-store', 'Referrer-Policy': 'no-referrer' })
      .sendFile('index.html', { root: 'dist' }),
)
app.use(errors)
const server = app.listen(Number(env.PORT || 3000), env.HOST || '127.0.0.1', () =>
  console.log('OwQ listening on', env.PORT || 3000),
)
server.keepAliveTimeout = 65000
server.headersTimeout = 66000
let stopping = false
function shutdown() {
  if (stopping) return
  stopping = true
  closeStreams()
  server.closeIdleConnections?.()
  const force = setTimeout(() => {
    try {
      close()
    } catch {}
    process.exit(0)
  }, 4000)
  force.unref()
  server.close(() => {
    try {
      close()
    } catch {}
    process.exit(0)
  })
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, shutdown)
