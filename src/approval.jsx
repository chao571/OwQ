import React from 'react'
import { api, useApp, useData, Status } from './common'

export function Decisions() {
  const { t, run, home } = useApp()
  const { data, error } = useData('security/moderation')
  if (!data) return error ? <Status error={error} /> : null
  if (!data.decisions.length) return null
  const labels = {
    credit_review: '人工复核中',
    proposed: '拟处罚，可申诉',
    malicious: '已确认恶意',
    quality: '低质量，不扣罚',
    cleared: '已恢复',
    redact: '已隐藏',
    restore: '已恢复',
  }
  return (
    <section className="flow compact">
      <h3>{t('复核与申诉', 'Review and appeals')}</h3>
      {data.decisions.map((r) => (
        <div key={r.id}>
          <p>
            {t('求助', 'Task')} #{r.post} {r.event ? ' / #' + r.event : ''} ·{' '}
            {t(labels[r.status], r.status)}{' '}
            {r.appeal &&
              t({ open: '申诉中', restored: '申诉通过', upheld: '维持原判' }[r.appeal], r.appeal)}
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
