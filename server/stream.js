import { check } from './common.js'
import { activeSession, visible, one } from './store.js'
import { z } from 'zod'

// Invalidation only. Never put a body, user name or private object in a stream.
const clients = new Set()
function drop(c, payload) {
  clients.delete(c)
  clearTimeout(c.timer)
  if (!c.res.writableEnded) {
    try {
      if (payload) c.res.end(payload)
      else c.res.end()
    } catch {}
  }
}
function send(c, event) {
  const { req, res, post } = c
  if (res.writableEnded || res.destroyed) return drop(c)
  if (req.uid && !activeSession(req)) return drop(c, 'event: expired\ndata: {}\n\n')
  if (post && !visible(post, req.uid)) return drop(c, 'event: revoked\ndata: {}\n\n')
  try {
    if (!res.write(event ? 'data: ' + JSON.stringify(event) + '\n\n' : ': keepalive\n\n')) drop(c)
  } catch {
    drop(c)
  }
}
export function changed(post, kind = 'post') {
  for (const c of clients) if (c.post === post) send(c, { kind, post })
}
export function personal(user, kind = 'notice') {
  for (const c of clients) if (c.req.uid === user) send(c, { kind })
}
export function closeStreams() {
  for (const c of [...clients]) drop(c)
}
setInterval(() => {
  for (const c of [...clients]) send(c)
}, 15000).unref()
const MAX_TIMEOUT = 2147483647
export function stream(app, limit) {
  app.get('/api/stream', limit(100), (req, res) => {
    const id = z.coerce.number().int().positive()
    const post = req.query.post === undefined ? null : id.parse(req.query.post)
    check(req.uid || post, 'Sign in or select a request', 401)
    check(!post || visible(post, req.uid), 'Not found', 404)
    const expires = req.uid ? one('select expires from sessions where id=?', req.sid)?.expires : null
    if (req.uid) check(expires && expires > Date.now(), 'Session expired', 401)
    let count = 0
    for (const item of clients) if (req.uid ? item.req.uid === req.uid : item.req.ip === req.ip) count++
    check(count < 16 && clients.size < 2000, 'Too many streams', 429)
    res.set({
      'Content-Type': 'text/event-stream',
      'X-Accel-Buffering': 'no',
      'Cache-Control': 'private, no-store, no-transform',
    })
    const c = { req, res, post, timer: null }
    clients.add(c)
    function schedule() {
      if (!expires || !clients.has(c)) return
      const wait = expires - Date.now() + 1
      if (wait <= 0) return send(c)
      c.timer = setTimeout(wait > MAX_TIMEOUT ? schedule : () => send(c), Math.min(MAX_TIMEOUT, wait))
      c.timer.unref?.()
    }
    schedule()
    res.on('close', () => {
      clients.delete(c)
      clearTimeout(c.timer)
    })
    res.write('retry: 4000\n: ready\n\n')
  })
}
