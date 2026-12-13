import { env, check, payEnabled } from './common.js'
check(payEnabled, 'Configure PAY_MODE before running the ledger')
// Only signal an invalidation. The site fetches the authoritative order itself.
export async function signalLedger(id) {
  if (!env.PAY_NOTIFY_URL) return
  try {
    const r = await fetch(env.PAY_NOTIFY_URL + '/internal/payment-changed', {
      method: 'POST',
      redirect: 'error',
      headers: { authorization: 'Bearer ' + env.PAY_SECRET, 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(5000),
    })
    if (!r.ok) throw Error()
  } catch {
    console.warn('Ledger notification deferred until next read')
  }
}
