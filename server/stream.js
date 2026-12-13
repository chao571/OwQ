import { check } from './common.js'
import { activeSession, visible, one } from './store.js'
import { z } from 'zod'

// Invalidation only. Never put a body, user name or private object in a stream.
const clients = new Set()
function send(c, event) {
  const { req, res, post } = c
  if (req.uid && !activeSession(req)) return res.end('event: expired\ndata: {}\n\n')
  if (post && !visible(post, req.uid)) return res.end('event: revoked\ndata: {}\n\n')
  if (!res.write(event ? 'data: ' + JSON.stringify(event) + '\n\n' : ': keepalive\n\n')) res.end()
}
export function changed(post, kind = 'post') {
  for (const c of clients) if (c.post === post) send(c, { kind, post })
}
export function personal(user, kind = 'notice') {
  for (const c of clients) if (c.req.uid === user) send(c, { kind })
}
setInterval(() => {
  for (const c of clients) send(c)
}, 15000).unref()
export function stream(app, limit) {
  app.get('/api/stream', limit(100), (req, res) => {
    const id = z.coerce.number().int().positive()
    const post = req.query.post === undefined ? null : id.parse(req.query.post)
    check(req.uid || post, 'Sign in or select a request', 401)
    check(!post || visible(post, req.uid), 'Not found', 404)
    const group = [...clients].filter((c) => (req.uid ? c.req.uid === req.uid : c.req.ip === req.ip))
    check(group.length < 16 && clients.size < 2000, 'Too many streams', 429)
    res.set({
      'Content-Type': 'text/event-stream',
      'X-Accel-Buffering': 'no',
      'Cache-Control': 'private, no-store, no-transform',
    })
    const c = { req, res, post }
    clients.add(c)
    const expires = req.uid && one('select expires from sessions where id=?', req.sid).expires
    const timer = expires && setTimeout(() => send(c), Math.max(1, expires - Date.now() + 1))
    res.on('close', () => {
      clients.delete(c)
      clearTimeout(timer)
    })
    res.write('retry: 4000\n: ready\n\n')
  })
}
