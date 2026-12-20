import test from 'node:test'
import assert from 'node:assert/strict'
import { recentModels, fetchModels } from '../server/model-feed.js'
test('only approved provider families, newest first, with routing variants and duplicates removed', () => {
  const row = { id: 'openai/gpt-6.3-astra', name: 'OpenAI: GPT-6.3 Astra', created: 2 }
  assert.deepEqual(
    recentModels([
      row,
      row,
      { ...row, id: row.id + ':batch', name: 'GPT-6.3 Batch' },
      { ...row, id: 'fake/gpt-6.4', name: 'GPT-6.4 Fake' },
      { ...row, id: 'bytedance/doubao', name: 'ByteDance: Doubao' },
      { ...row, id: 'bytedance/seedance-2.5', name: 'ByteDance: Seedance 2.5' },
      { ...row, id: 'openai/gpt-6.2-astra', name: 'OpenAI: GPT-6.2 Astra', created: 1 },
    ]),
    { ChatGPT: ['GPT-6.3 Astra', 'GPT-6.2 Astra'], Seedance: ['Seedance 2.5'] },
  )
})
test('incomplete or unavailable catalogs cannot replace the cache', async () => {
  await assert.rejects(
    fetchModels(async () => ({ ok: false, status: 503 })),
    /503/,
  )
  await assert.rejects(
    fetchModels(async () => ({ ok: true, json: () => ({ data: [] }) })),
    /Empty/,
  )
})
test('daily refresh persists additions, validates new submissions and survives a failed update', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'owq-models-'))
  process.env.DATA_DIR = dir
  const { refreshModels, modelVariants, knowledge } = await import('../server/discovery.js')
  const { close } = await import('../server/store.js')
  t.after(() => {
    close()
    rmSync(dir, { recursive: true, force: true })
  })
  let calls = 0
  const mock = async () => {
    calls++
    return {
      ok: true,
      json: () => ({
        data: [
          { id: 'openai/gpt-7-test', name: 'OpenAI: GPT-7 Test', created: 3 },
          { id: 'anthropic/claude', name: 'Claude Sonnet 4', created: 2 },
          { id: 'google/gemini', name: 'Gemini 3 Pro', created: 1 },
        ],
      }),
    }
  }
  await refreshModels(mock, 100)
  await refreshModels(mock, 200)
  assert.equal(calls, 3)
  assert.equal(modelVariants.ChatGPT[0], 'GPT-7 Test')
  assert.ok(knowledge.safeParse({ models: ['GPT-7 Test', 'GPT-5.4'] }).success)
  await assert.rejects(
    refreshModels(async () => ({ ok: false, status: 503 }), 86400101),
    /503/,
  )
  assert.equal((await import('../server/discovery.js?reload')).modelVariants.ChatGPT[0], 'GPT-7 Test')
})
