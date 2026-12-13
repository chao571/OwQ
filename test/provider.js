const objects = new Map()
// No live credentials or upstream network calls in tests.
const original = global.fetch
const payouts = new Map()
let head = 0
global.fetch = async (input, opts = {}) => {
  const url = new URL(input.url || input)
  if (url.hostname === '127.0.0.1') return original(input, opts)
  const json = (data) => Response.json(data)
  const fn = url.pathname
  if (url.hostname === 'api.cloudflare.com') {
    const body = JSON.parse(opts.body)
    if (
      fn !== '/client/v4/accounts/' + 'a'.repeat(32) + '/ai/run/@cf/cloudflare/clef-flash' ||
      opts.headers.Authorization !== 'Bearer mock-clef' ||
      body.model !== 'clef-flash' ||
      body.messages ||
      body.state.title !== 'Classify me' ||
      opts.body.includes('Never transmit') ||
      body.questions.risk.type !== 'noul' ||
      !body.questions.topic.criteria.Development
    )
      throw Error('Invalid Clef request')
    return json({
      success: true,
      result: {
        usage: { input_tokens: 200, output_tokens: 0 },
        answers: {
          risk: { type: 'noul', noul: 0.04 },
          topic: { type: 'choice', choice: 'Development', confidence: 0.9 },
          related: { type: 'choice', choice: 'none', confidence: 0.9 },
          duplicate: { type: 'noul', noul: 0.2 },
        },
      },
    })
  }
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
    if (process.env.TEST_CORRUPT && input.method === 'GET') return new Response('changed')
    return new Response(objects.get(fn))
  }
  if (url.hostname === 'ai.test' && fn === '/v1/chat/completions')
    return json({
      choices: [{ message: { content: 'Plan' } }],
      usage: { prompt_tokens: 100, completion_tokens: 25 },
    })
  if (url.hostname === 'github.com' && fn === '/login/oauth/access_token')
    return json({ access_token: 'mock-user' })
  if (url.hostname === 'api.github.com' && opts.headers.Authorization === 'Bearer mock-user') {
    if (fn === '/user') return json({ login: 'hubtest', id: 567 })
    if (fn === '/user/repos')
      return json([
        {
          id: 33,
          full_name: 'test/project',
          private: false,
          language: 'JavaScript',
          default_branch: 'main',
          stargazers_count: 6,
        },
      ])
    if (fn === '/repos/test/project/issues/8')
      return json({ number: 8, title: 'Improve first paint', body: 'Defer non-critical styles.' })
    if (fn === '/search/issues')
      return json({
        items: [42, 41].map((number) => ({
          number,
          pull_request: {},
          state: 'open',
          user: { id: number === 42 ? 567 : 7 },
          repository_url: 'https://api.github.com/repos/test/project',
          title: 'Performance fix',
        })),
      })
    if (fn === '/repos/test/project')
      return json({
        id: 33,
        full_name: 'test/project',
        private: false,
        language: 'JavaScript',
        default_branch: 'main',
        stargazers_count: 6,
      })
    if (fn.endsWith('/forks') && opts.method === 'POST')
      return json({ html_url: 'https://github.com/hubtest/project' })
    if (fn.includes('/pulls/'))
      return json({
        base: { repo: { id: 33 } },
        user: { id: fn.endsWith('/42') ? 567 : 7 },
        title: 'Performance fix',
        additions: 10,
        deletions: 2,
        changed_files: 3,
        head: {
          ref: 'fix/paint',
          sha: (process.env.TEST_PR && fn.endsWith('/42') && head++ ? 'b' : 'a').repeat(40),
        },
        state: 'open',
      })
    if (fn.endsWith('/check-runs'))
      return json({
        total_count: 1,
        check_runs: [{ name: 'lint', status: 'completed', conclusion: 'success' }],
      })
  }
  if (url.hostname === 'shkeeper.test' && fn.startsWith('/api/v1/ETH-USDT/')) {
    if (
      fn.endsWith('/payout') &&
      opts.headers.Authorization === 'Basic ' + Buffer.from(process.env.SHK_BASIC).toString('base64')
    ) {
      const data = JSON.parse(opts.body)
      if (payouts.has(data.external_id)) throw Error('duplicate')
      payouts.set(data.external_id, data)
      if (process.env.TEST_DISCONNECT && payouts.size === 1)
        throw Error('Connection lost after gateway accepted payout')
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
          txid: process.env.TEST_SPLIT ? 'tx-' + url.searchParams.get('external_id') : 'payout-tx',
          crypto: 'ETH-USDT',
          status: 'SUCCESS',
        })
    }
  }
  throw Error('Unexpected request')
}
