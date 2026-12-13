// No live credentials or upstream network calls in tests.
const original = global.fetch
const payouts = new Map()
global.fetch = async (input, opts = {}) => {
  const url = new URL(input.url || input)
  if (url.hostname === '127.0.0.1') return original(input, opts)
  const json = (data) => Response.json(data)
  const fn = url.pathname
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
