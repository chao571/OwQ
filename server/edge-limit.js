import { MemoryStore, rateLimit } from 'express-rate-limit'
import { platform } from './platform.js'
import { hash } from './common.js'
import { one, run } from './store.js'

// MemoryStore normally rotates maps on an interval per route. Rotate on access
// instead, so idle handlers never keep a Durable Object awake.
class LazyStore extends MemoryStore {
  init({ windowMs }) {
    this.windowMs = windowMs
    this.next = Date.now() + windowMs
  }
  increment(key) {
    if (Date.now() >= this.next) {
      this.clearExpired()
      this.next = Date.now() + this.windowMs
    }
    return super.increment(key)
  }
}

// Preserve strict limits (including auth and signup) across cold starts.
// The route ordinal is scoped to a deployed build, like the previous in-memory counters.
let index = 0
class PersistentLimit {
  constructor(windowMs) {
    this.windowMs = windowMs
    this.prefix = 'throttle:' + hash(platform.deploy || 'local').slice(0, 12) + ':' + index++ + ':'
  }
  increment(key) {
    const now = Date.now()
    const id = this.prefix + hash(key)
    const row = one('select value from meta where key=?', id)
    let [until, hits] = row ? JSON.parse(row.value) : [0, 0]
    if (now >= until) {
      until = now + this.windowMs
      hits = 0
    }
    run('insert or replace into meta(key,value) values(?,?)', id, JSON.stringify([until, hits + 1]))
    return { totalHits: hits + 1, resetTime: new Date(until) }
  }
  resetKey(key) {
    run('delete from meta where key=?', this.prefix + hash(key))
  }
  decrement(key) {
    run(
      "update meta set value=json_set(value,'$[1]',max(0,json_extract(value,'$[1]')-1)) where key=?",
      this.prefix + hash(key),
    )
  }
}
export function limiter(options) {
  if (!platform) return rateLimit(options)
  const store =
    options.limit <= 30 || options.windowMs > 60000
      ? new PersistentLimit(options.windowMs)
      : new LazyStore()
  return rateLimit({ ...options, store })
}
