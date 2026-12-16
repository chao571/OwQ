import React from 'react'
import { api, useApp, useData, Status } from './common'

export function Pair({ code }) {
  const { run, t, go, home } = useApp()
  const { data, error } = useData('device/' + encodeURIComponent(code))
  if (!data) return <Status error={error} />
  const decide = (approve) =>
    run(
      async () => {
        await api('device/decision', { code, approve })
        go('account')
      },
      approve ? t('已允许，请回到 Agent', 'Approved. Return to your agent.') : t('已拒绝', 'Denied'),
    )
  return (
    <section className="panel flow">
      <h2>
        {t('核对配对码', 'Compare pairing codes')} · {code}
      </h2>
      <p>
        {home.me.name} → {data.name} · {new Date(data.expires).toLocaleString()} {t('到期', 'expires')}
      </p>
      <p>
        {t(
          '仅当你刚刚发起连接且两边配对码一致时允许。设备名由对方提供。',
          'Approve only if you started pairing and both codes match. Device names are self-reported.',
        )}
      </p>
      <p>
        {t(
          '允许查看公开求助和你的参与记录、标记正在帮忙、公开发言和起草成果。无法代你提交成果、投票或使用信用分。可在高级选项撤销。',
          'Allow public task access, participation status, claims, public comments and drafts. No final submissions, votes or spending. Revoke in Advanced.',
        )}
      </p>
      <div className="wrap">
        <button className="primary" onClick={() => decide(true)}>
          {t('允许配对', 'Approve pairing')}
        </button>
        <button onClick={() => decide(false)}>{t('拒绝', 'Deny')}</button>
      </div>
    </section>
  )
}
export function Draft({ id }) {
  const { run, t, go, home } = useApp()
  const { data: d, error } = useData('drafts/' + encodeURIComponent(id))
  if (!d) return <Status error={error} />
  const c = d.content
  return (
    <section className="panel flow">
      <h2>
        {t('确认成果草稿', 'Review draft')} · {d.name}
      </h2>
      <a className="link" href={'/post/' + d.post}>
        #{d.post} {d.title}
      </a>
      <b>
        {home.me.name} · {d.amount} {t('信用分', 'credits')} ·{' '}
        {c.stage === 'step' ? t('阶段成果', 'Step') : t('完整方案', 'Solution')}
      </b>
      {c.parent && (
        <a href={'/post/' + d.post + '?event=' + c.parent}>
          {t('基于成果', 'Based on')} #{c.parent}
        </a>
      )}
      <pre>{c.body}</pre>
      {c.method && <pre>{c.method}</pre>}
      {c.links.map((l, i) => (
        <p key={i}>
          {l.note}{' '}
          <a className="link" href={l.url} rel="noreferrer" target="_blank">
            {l.url}
          </a>{' '}
          {l.access_code}
        </p>
      ))}
      {d.images.map((name, i) => (
        <figure key={i}>
          <img width="240" src={'/api/drafts/' + id + '/image/' + i} alt={name} />
          <figcaption>{name}</figcaption>
        </figure>
      ))}
      <small>
        {t('确认后以上内容将公开。草稿有效至 ', 'All content above will be public. Expires ')}
        {new Date(d.expires).toLocaleString()}
      </small>
      <div className="wrap">
        <button
          className="primary"
          onClick={() =>
            run(async () => {
              const result = await api(
                'posts/' + d.post + '/confirm',
                { draft: id },
                [],
                'confirm-' + id,
              )
              go('post/' + d.post + '?event=' + result.id)
            })
          }
        >
          {t('确认公开提交', 'Confirm publication')}
        </button>
        <button
          onClick={() =>
            run(async () => {
              await api('drafts/' + id + '/discard', {})
              go('account')
            })
          }
        >
          {t('丢弃草稿', 'Discard draft')}
        </button>
      </div>
    </section>
  )
}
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
                ? t('拟扣除信用分和声誉', 'Work and reputation penalty')
                : t('剩余奖励将不退还，并会额外扣分', 'Forfeit frozen credits and apply penalty')}{' '}
              · {t('请在此时间前申诉 ', 'Appeal before ')}
              {new Date(r.reviewed + home.rules.appeal).toLocaleString()}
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
