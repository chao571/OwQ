import test from 'node:test'
import assert from 'node:assert/strict'
import { stamp, isNewer } from '../cloudflare/version.js'

test('Durable Object restarts only for a newer Worker version', () => {
  const old = stamp({ id: 'a', timestamp: '2026-12-18T14:41:48Z' })
  const now = stamp({ id: 'b', timestamp: '2026-12-18T14:57:20Z' })
  assert.equal(isNewer(now, old), true)
  assert.equal(isNewer(old, now), false)
  assert.equal(isNewer(now, now), false)
  assert.equal(isNewer('', old), false)
  assert.equal(isNewer(now, ''), false)
  assert.equal(stamp(undefined), '')
})
