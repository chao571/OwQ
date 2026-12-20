import test from 'node:test'
import assert from 'node:assert/strict'

test('hourly maintenance survives cold starts and stays off the POST path', async (t) => {
  const storage = new Map()
  storage.put = storage.set.bind(storage)
  globalThis.__owqPlatform = { storage }
  t.after(() => delete globalThis.__owqPlatform)
  t.mock.timers.enable({ apis: ['Date'], now: 100000000 })
  let runs = 0
  for (let i = 0; i <= 12; i++) {
    const { hourly, tick } = await import('../server/platform.js?cold=' + i)
    hourly(() => runs++)
    await tick()
    assert.equal(runs, i ? 1 : 0)
    await globalThis.__owqPlatform.maintain()
    assert.equal(runs, i === 12 ? 2 : 1)
    t.mock.timers.tick(300000)
  }
})
