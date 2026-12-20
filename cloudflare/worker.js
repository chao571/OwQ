// Cloudflare entry. Static files come from the assets binding before this code runs.
// Everything else goes to one Durable Object, which runs the same Express app as the Node
// server, keeps the SQLite database in its own storage and stores images in R2.
import { DurableObject } from 'cloudflare:workers'
import { httpServerHandler } from 'cloudflare:node'
import { matchShell } from './shell.js'
import { HEADER, stamp, isNewer } from './version.js'

const ALARM = 5 * 60 * 1000
const RESTART = 'owq: newer version deployed'

export class Site extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    for (const [k, v] of Object.entries(env)) if (typeof v === 'string') process.env[k] ??= v
    // The runtime can build a new Site object in an isolate that already loaded the app, for
    // example after a reset or a redeploy of the same code. Modules are cached then, so they keep
    // the object they saw first: update that object in place instead of replacing it, or tick()
    // and the database would point at things the new object does not have.
    const platform = (globalThis.__owqPlatform ??= {})
    Object.assign(platform, {
      deploy: stamp(env.CF_VERSION_METADATA),
      homeEpoch: crypto.randomUUID(),
      storage: ctx.storage,
      assets: env.ASSETS,
      bucket: env.BUCKET || null,
      ai: env.AI || null,
    })
    this.ready = ctx.blockConcurrencyWhile(async () => {
      await import('../server/web.js')
      // Secrets can change while an isolate stays loaded, so a lost-phone reset is read again here.
      if (typeof env.ADMIN_MFA_RESET === 'string') process.env.ADMIN_MFA_RESET = env.ADMIN_MFA_RESET
      platform.mfaReset?.()
      platform.pendingStreams = new Map()
      platform.restoreStreams(ctx.getWebSockets())
      this.handler = httpServerHandler({ port: 8080 })
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + ALARM)
    })
  }
  async fetch(request) {
    if (isNewer(request.headers.get(HEADER), stamp(this.env.CF_VERSION_METADATA))) {
      // Newer code is deployed. A read can be retried at once on a fresh object; a write is
      // answered here first, and the object restarts right after.
      if (request.method === 'GET' || request.method === 'HEAD') {
        this.ctx.abort(RESTART)
        return new Response('Restarting', { status: 503, headers: { 'retry-after': '1' } })
      }
      setTimeout(() => this.ctx.abort(RESTART), 1000)
    }
    await this.ready

    const platform = globalThis.__owqPlatform
    if (request.headers.get('Upgrade') === 'websocket') {
      const key = crypto.randomUUID()
      const headers = new Headers(request.headers)
      headers.delete('Upgrade')
      headers.set('x-owq-stream', key)
      let data
      platform.pendingStreams.set(key, (c) => {
        data = c
      })
      try {
        const auth = await this.handler.fetch(new Request(request.url, { headers }), this.env, this.ctx)
        if (!data || auth.status !== 204) return auth
        const [client, server] = Object.values(new WebSocketPair())
        this.ctx.acceptWebSocket(server)
        const snapshot = platform.joinStream(server, data)
        return new Response(null, {
          status: 101,
          webSocket: client,
          headers: {
            ...(snapshot ? { 'x-owq-snapshot': snapshot } : {}),
            'x-owq-expiry': String(data.expires || 0),
          },
        })
      } finally {
        platform.pendingStreams.delete(key)
      }
    }
    const response = await this.handler.fetch(request, this.env, this.ctx)
    if (!['GET', 'HEAD'].includes(request.method)) platform.publish()
    if (request.method === 'POST')
      this.ctx.waitUntil(
        Promise.all([platform.tick(), platform.translate?.()]).finally(() => platform.publish()),
      )
    // Reading a translation can queue one; start it now rather than at the next alarm.
    else if (
      new URL(request.url).pathname.startsWith('/api/translations') ||
      /^\/api\/posts\/\d+$/.test(new URL(request.url).pathname)
    )
      this.ctx.waitUntil(platform.translate?.() || Promise.resolve())
    return response
  }
  webSocketClose(ws) {
    globalThis.__owqPlatform.leaveStream(ws)
    try {
      ws.close(1000)
    } catch {}
  }
  webSocketError(ws) {
    this.webSocketClose(ws)
  }
  webSocketMessage(ws) {
    this.webSocketClose(ws)
  }
  // Settlements, webhook deliveries and cleanup also run when nobody visits.
  async alarm() {
    await this.ready
    await globalThis.__owqPlatform.tick?.()
    await globalThis.__owqPlatform.maintain()
    globalThis.__owqPlatform.publish()
    await globalThis.__owqPlatform.translate?.()
    await this.ctx.storage.setAlarm(Date.now() + ALARM)
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (env.ORIGIN && env.REDIRECT_HOST !== 'no') {
      // Send other hostnames (such as the workers.dev address) to the configured site address.
      const origin = new URL(env.ORIGIN)
      if (url.host !== origin.host && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')
        return Response.redirect(origin.origin + url.pathname + url.search, 301)
    }
    const headers = new Headers(request.headers)
    headers.set('x-forwarded-for', request.headers.get('cf-connecting-ip') || '127.0.0.1')
    headers.set('x-forwarded-proto', url.protocol.replace(':', ''))
    if ((request.headers.get('accept') || '').includes('text/html'))
      for (const name of ['if-none-match', 'if-modified-since']) headers.delete(name)
    const version = stamp(env.CF_VERSION_METADATA)
    if (version) headers.set(HEADER, version)
    headers.delete('x-owq-stream')
    headers.delete('Upgrade')
    const streaming =
      request.method === 'GET' && /^\/api\/(?:posts\/\d+\/)?stream\/?$/.test(url.pathname)
    if (streaming) headers.set('Upgrade', 'websocket')
    const site = () => env.SITE.get(env.SITE.idFromName('main'))
    let response
    try {
      response = await site().fetch(new Request(request, { headers }))
    } catch (e) {
      // An old object restarted itself for this deploy; reads go to the fresh one.
      if (!['GET', 'HEAD'].includes(request.method)) throw e
      response = await site().fetch(new Request(request, { headers }))
    }
    if (streaming && response.webSocket) return eventStream(response)
    if (!(response.headers.get('content-type') || '').includes('text/html') || !response.body)
      return response
    const shell = await env.ASSETS.fetch(new Request(url.origin + '/index.html'))
    if (!shell.ok) return response
    const html = await response.text()
    const matched = matchShell(html, await shell.text())
    const out = new Headers(response.headers)
    out.delete('content-length')
    // A cached copy could point at files from an earlier deploy, so pages are sent whole each time.
    out.delete('etag')
    out.delete('last-modified')
    return new Response(matched, {
      status: response.status,
      statusText: response.statusText,
      headers: out,
    })
  },
}

// Heartbeats and session deadlines run at the edge, never in the sleeping database object.
function eventStream(response) {
  const ws = response.webSocket
  const expires = Number(response.headers.get('x-owq-expiry'))
  const encoder = new TextEncoder()
  let stop
  const body = new ReadableStream({
    start(controller) {
      let closed = false,
        heartbeat,
        expiry
      stop = () => {
        if (closed) return
        closed = true
        clearInterval(heartbeat)
        clearTimeout(expiry)
        try {
          ws.close(1000)
        } catch {}
        try {
          controller.close()
        } catch {}
      }
      function write(text) {
        if (!closed) controller.enqueue(encoder.encode(text))
      }
      function deadline() {
        const left = expires - Date.now()
        if (left > 0) expiry = setTimeout(deadline, Math.min(left, 2147483647))
        else {
          write('event: expired\ndata: {}\n\nevent: revoked\ndata: {}\n\n')
          stop()
        }
      }
      ws.addEventListener('message', (e) => write(e.data))
      ws.addEventListener('close', stop)
      ws.addEventListener('error', stop)
      ws.accept()
      const snapshot = response.headers.get('x-owq-snapshot')
      write('event: ready\ndata: ' + JSON.stringify(snapshot ? { snapshot } : {}) + '\n\n')
      heartbeat = setInterval(() => write(': keepalive\n\n'), 25000)
      if (expires) deadline()
    },
    cancel() {
      stop()
    },
  })
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'private,no-store,no-transform' },
  })
}
