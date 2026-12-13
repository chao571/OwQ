import React, { useState } from 'react'
import { useApp, Person } from './common'

export const dollars = (cents, currency) =>
  (currency === 'CNY' ? '¥' : '$') + (cents / 100).toFixed(cents % 100 ? 2 : 0)

export function AwardPlan({ p, act }) {
  const { t, run, busy } = useApp()
  const results = p.events.filter((e) => e.kind === 'submit' && !e.redacted && e.recognized)
  const [amounts, edit] = useState({})
  const [review, setReview] = useState(false)
  if (!results.length) return null
  const total = p.price * 100
  const parts = results
    .map(({ id, user }) => ({ id, user, cents: Math.round(Number(amounts[id] || 0) * 100) }))
    .filter((part) => part.cents > 0)
  const left = total - parts.reduce((sum, x) => sum + x.cents, 0)
  const remainder = p.mode === 'escrow' ? t('退回发布者', 'Refund') : t('未分配', 'Unassigned')
  const ready = p.mode === 'direct' || p.order?.state === 'funded'
  function confirmPlan(e) {
    e.preventDefault()
    const summary = parts
      .map((x) => '#' + x.id + ' ' + x.user.name + ' · ' + dollars(x.cents, p.currency))
      .join('\n')
    if (!review) {
      setReview(summary)
      return
    }
    setReview(false)
    run(() => act('award', { awards: parts.map(({ id, cents }) => ({ id, cents })) }))
  }
  function split() {
    setReview(false)
    const share = Math.floor(total / results.length)
    edit(
      Object.fromEntries(
        results.map(({ id }, i) => [id, (share + Number(i < total % results.length)) / 100]),
      ),
    )
  }
  return (
    <details className="hint">
      <summary>{t('分配给多人或部分奖励', 'Split or partially assign bounty')}</summary>
      <form className="flow compact" onSubmit={confirmPlan} onChange={() => setReview(false)}>
        <small>
          {t(
            '按成果分配金额，留空则不分配。仅能确认一次，最多 16 份。',
            'Enter an amount per result. Leave blank to skip. One final plan, up to 16 awards.',
          )}
        </small>
        {results.length > 1 && results.length <= 16 && (
          <button type="button" className="outline small" onClick={split}>
            {t('按成果均分', 'Split evenly')}
          </button>
        )}
        {results.map((e) => (
          <label key={e.id} className="row">
            <span>
              #{e.id} · {e.user.name}
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              max={p.price}
              value={amounts[e.id] ?? ''}
              placeholder="0.00"
              onChange={(evt) => edit({ ...amounts, [e.id]: evt.target.value })}
            />
          </label>
        ))}
        <span aria-live="polite">
          {left < 0 ? t('超出悬赏', 'Over budget') : remainder} · {dollars(Math.abs(left), p.currency)}
        </span>
        {review && (
          <p>
            {review}
            <br />
            {t('最终分配不可撤销。', 'Final allocation cannot be undone.')}{' '}
            <button type="button" onClick={() => setReview(false)}>
              {t('返回', 'Back')}
            </button>
          </p>
        )}
        <button
          className="primary small"
          disabled={busy || !ready || !parts.length || parts.length > 16 || left < 0}
        >
          {review ? t('确认分配', 'Confirm allocation') : t('核对分配', 'Review allocation')}
        </button>
      </form>
    </details>
  )
}

export function Assignments({ p }) {
  const { t } = useApp()
  return (
    <div className="flow compact">
      <b>{t('悬赏归属', 'Assigned to')}</b>
      {p.awards.map((x) => {
        const event = p.events.find((e) => e.id === x.id)
        return (
          event && (
            <div className="row" key={x.id}>
              <Person user={event.user} /> #{x.id} · {dollars(x.cents, p.currency)}
            </div>
          )
        )
      })}
    </div>
  )
}
