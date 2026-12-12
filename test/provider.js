const objects = new Map()
// No live credentials or upstream network calls in tests.
const original = global.fetch
const payouts = new Map()
global.fetch = async (input, opts = {}) => {
  const url = new URL(input.url || input)
  if (url.hostname === '127.0.0.1') return original(input, opts)
  const json = (data) => Response.json(data)
  const fn = url.pathname
  if (url.hostname === 'decision.test')
    return json({
      choices: [
        {
          message: {
            content: JSON.stringify({ tags: ['Design'], risk: 'low', related: null, duplicate: false }),
          },
        },
      ],
    })
  if (
    url.hostname === 'bucket.test' &&
    input.headers.get('authorization')?.startsWith('AWS4-HMAC-SHA256')
  ) {
    if (input.method === 'PUT') objects.set(fn, await input.arrayBuffer())
    return new Response(objects.get(fn))
  }
  if (url.hostname === 'ai.test' && fn === '/v1/chat/completions')
    return json({ choices: [{ message: { content: 'Plan' } }] })
  if (url.hostname === 'github.com' && fn === '/login/oauth/access_token')
    return json({ access_token: 'mock-user' })
  if (url.hostname === 'api.github.com' && opts.headers.Authorization === 'Bearer mock-user') {
    if (fn === '/user') return json({ login: 'hubtest', id: 567 })
    if (fn === '/repos/test/project')
      return json({
        id: 33,
        full_name: 'test/project',
        private: false,
        language: 'JavaScript',
        stargazers_count: 6,
      })
    if (fn.endsWith('/forks') && opts.method === 'POST')
      return json({ html_url: 'https://github.com/hubtest/project' })
    if (fn.includes('/pulls/'))
      return json({
        base: { repo: { id: 33 } },
        user: { id: fn.endsWith('/42') ? 567 : 7 },
        head: { sha: 'a'.repeat(40) },
        state: 'open',
      })
    if (fn.endsWith('/check-runs'))
      return json({ total_count: 1, check_runs: [{ status: 'completed', conclusion: 'success' }] })
  }
  if (url.hostname === 'shkeeper.test' && fn.startsWith('/api/v1/ETH-USDT/')) {
    if (
      fn.endsWith('/payout') &&
      opts.headers.Authorization === 'Basic ' + Buffer.from(process.env.SHK_BASIC).toString('base64')
    ) {
      const data = JSON.parse(opts.body)
      if (payouts.has(data.external_id)) throw Error('duplicate')
      payouts.set(data.external_id, data)
      return json({ task_id: 'test-task' })
    }
    if (opts.headers['X-Shkeeper-Api-Key'] === process.env.SHK_KEY) {
      if (fn.endsWith('/payment_request'))
        return json({
          wallet: '0x' + '1'.repeat(40),
          status: 'success',
          amount: JSON.parse(opts.body).amount,
        })
      if (fn.endsWith('/payout/status'))
        return json({
          ...payouts.get(url.searchParams.get('external_id')),
          txid: 'payout-tx',
          crypto: 'ETH-USDT',
          status: 'SUCCESS',
        })
    }
  }
  throw Error('Unexpected request')
}
