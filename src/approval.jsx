import React from 'react'
import { api, useApp, useData, Status } from './common'

export function Decisions() {
  const { t, run, home } = useApp()
  const { data, error } = useData('security/moderation')
  if (!data) return error ? <Status error={error} /> : null
  if (!data.decisions.length) return null
  const labels = {
    credit_review: ['人工复核中', 'Under review'],
    proposed: ['拟处罚，可申诉', 'Penalty proposed, can appeal'],
    malicious: ['已确认恶意', 'Confirmed malicious'],
    quality: ['低质量，不扣罚', 'Low quality, no penalty'],
    cleared: ['已恢复', 'Restored'],
    redact: ['已隐藏', 'Hidden'],
    restore: ['已恢复', 'Restored'],
  }
  const appeals = {
    open: ['申诉中', 'Appeal open'],
    restored: ['申诉通过', 'Appeal upheld'],
    upheld: ['维持原判', 'Decision kept'],
  }
  return (
    <section className="flow compact">
      <h3>{t('复核与申诉', 'Review and appeals')}</h3>
      {data.decisions.map((r) => (
        <div key={r.id}>
          <p>
            <a href={'/post/' + r.post}>{t('求助', 'Task')}</a> ·{' '}
            {labels[r.status] ? t(...labels[r.status]) : r.status}{' '}
            {r.appeal &&
              (appeals[r.appeal] ? t(...appeals[r.appeal]) : r.appeal)}
          </p>
          {r.status === 'proposed' && (
            <small>
              {r.event
                ? t('拟扣交付分及声誉', 'Work and reputation penalty')
                : t('拟销毁剩余冻结分并扣分', 'Forfeit frozen credits and apply penalty')}{' '}
              · {t('请在此时间前申诉 ', 'Appeal before ')}
              {new Date(r.reviewed + home.rules.appeal).toLocaleString(t.locale)}
            </small>
          )}
          {['redact', 'proposed'].includes(r.status) && !r.appeal && (
            <form
              className="wrap"
              onSubmit={(e) => {
                e.preventDefault()
                const reason = e.currentTarget.elements.reason.value
                run(() => api('security/appeal', { report: r.id, reason }))
              }}
            >
              <input
                required
                name="reason"
                minLength={2}
                maxLength={500}
                placeholder={t('申诉理由', 'Reason')}
              />
              <button className="outline">{t('提交申诉', 'Appeal')}</button>
            </form>
          )}
        </div>
      ))}
    </section>
  )
}
