import React, { useState } from 'react'
import { api, useApp, useData, Page, Status } from './common'
import { CopyText } from './text'

export function ResourceEditor({ value, onChange }) {
  const { t } = useApp()
  return (
    <div className="flow compact">
      {value.map((row, i) => (
        <div key={i} className="flow compact">
          {['url', 'note', 'access_code'].map((k, j) => (
            <input
              key={k}
              type={j ? 'text' : 'url'}
              maxLength={[2048, 160, 80][j]}
              placeholder={
                ['https://…', t('资料说明', 'Description'), t('网盘提取码（选填）', 'Access code')][j]
              }
              value={row[k] || ''}
              onChange={(e) =>
                onChange(value.map((v, n) => (n === i ? { ...v, [k]: e.target.value } : v)))
              }
            />
          ))}
          <button
            className="link"
            type="button"
            onClick={() => onChange(value.filter((_, n) => n !== i))}
          >
            {t('移除外链', 'Remove link')}
          </button>
        </div>
      ))}
      {value.length < 8 && (
        <button className="link" type="button" onClick={() => onChange([...value, { url: '' }])}>
          ＋ {t('添加外部文件链接', 'Add file link')}
        </button>
      )}
      <small>
        {t(
          '代码与文档请用外链。提取码对所有可查看此帖的人可见。',
          'Use links for project files. Codes are visible to everyone with access.',
        )}
      </small>
    </div>
  )
}
export function Resources({ items }) {
  const { t } = useApp()
  return items.map((v, i) => (
    <div key={i} className="wrap">
      <a className="link" href={v.url} target="_blank" rel="noreferrer">
        {v.note || v.url} ↗
      </a>
      <small>
        {v.kind} ·{' '}
        {v.ai_readable
          ? t('公开时 AI 可直读', 'AI-readable if public')
          : t('手动下载或确认权限', 'Manual access')}
      </small>
      {v.access_code && (
        <CopyText text={v.access_code}>
          {t('提取码 ', 'Code ')}
          {v.access_code}
        </CopyText>
      )}
    </div>
  ))
}
const reasons = {
  legacy: '历史采纳',
  starter: '初始赠分',
  freeze: '发布求助',
  relay: '追加奖励',
  earned: '帮助结算',
  source: '原作者奖励',
  review: '评审奖励',
  release: '发放奖励',
  fee: '结算手续费',
  burn: '违规销毁',
  return: '失效追加退回',
  cancel: '取消退款',
  post_penalty: '求助处罚',
  work_penalty: '交付处罚',
}
export function Ledger() {
  const { home, t } = useApp(),
    [pages, set] = useState([])
  const { data, error } = useData('ledger' + (pages.length ? '?before=' + pages.at(-1) : ''))
  if (!data) return <Status error={error} />
  const signed = (n) => (n > 0 ? '+' + n : n)
  return (
    <section className="flow compact ledger">
      <div className="balances">
        {[
          [t('可用信用分', 'Balance'), data.balance],
          [t('冻结', 'Frozen'), data.frozen],
          [t('声誉', 'Reputation'), data.reputation],
        ].map(([label, n]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      <small>
        {data.reviewer
          ? t('社区评审者', 'Qualified reviewer')
          : t('参与评审所需声誉 ', 'Reviewer requirement ') + home.rules.reputation}
      </small>
      <details>
        <summary>{t('信用分流水', 'Credit history')}</summary>
        {data.items.map((v) => (
          <p key={v.id}>
            <span className="ledger-line">
              <strong>{t(reasons[v.reason] || v.reason, v.reason.replaceAll('_', ' '))}</strong>
              <span className="end">
                {[
                  [t('信用分', 'Credits'), v.delta],
                  [t('冻结', 'Held'), v.held],
                  [t('声誉', 'Reputation'), v.rep],
                ]
                  .filter(([, n]) => n)
                  .map(([label, n]) => label + ' ' + signed(n))
                  .join(' · ')}
              </span>
            </span>
            <small>
              {new Date(v.created).toLocaleString()}
              {!!v.post && (
                <a className="link" href={'/post/' + v.post + (v.event ? '?event=' + v.event : '')}>
                  {' '}
                  {t('求助', 'Request')} #{v.post}
                </a>
              )}
            </small>
          </p>
        ))}
        {!!pages.length && (
          <button className="link" onClick={() => set(pages.slice(0, -1))}>
            ←
          </button>
        )}
        {data.more && (
          <button className="link" onClick={() => set([...pages, data.items.at(-1).id])}>
            →
          </button>
        )}
      </details>
    </section>
  )
}
export function AI({ post }) {
  const { home, t } = useApp()
  const prompt = t(
    '请读取 ' +
      home.origin +
      '/agent.md ，接入 OwQ 并' +
      (post ? '查看任务 #' + post : '为我推荐适合的任务') +
      '。',
    'Read ' +
      home.origin +
      '/agent.md to connect to OwQ and ' +
      (post ? 'show task #' + post : 'recommend tasks for me') +
      '.',
  )
  return (
    <section className="flow compact" id="connect-ai">
      {!post && <h3>{t('用 AI 帮忙', 'Connect my AI')}</h3>}
      <div className="wrap">
        <a className="primary small row" href={'codex://new?prompt=' + encodeURIComponent(prompt)}>
          {t('在 Codex 中打开', 'Open in Codex')}
        </a>
        <CopyText text={prompt}>{t('复制通用接入指令', 'Copy connection instructions')}</CopyText>
      </div>
    </section>
  )
}
export function Advanced() {
  const { home, t, run, auth } = useApp()
  const [secret, set] = useState(null),
    [name, rename] = useState('Agent')
  const { data, error } = useData('tokens')
  const base = home.origin + '/api'
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) set(null)
      }}
    >
      <summary>{t('高级选项 · 设备与授权', 'Advanced · Devices and tokens')}</summary>
      <section className="flow compact">
        <a className="link" target="_blank" rel="noreferrer" href={home.origin + '/agent.md'}>
          /agent.md
        </a>
        <small>
          {t(
            '手动接入时用本机密钥管理器提供 OWQ_TOKEN。只允许读公开任务、本人状态、标记正在帮忙、讨论和草稿。',
            'Use a local secret store for OWQ_TOKEN. Limited to public tasks, your status, claims, discussions and drafts.',
          )}
        </small>
        <CopyText
          text={JSON.stringify({
            baseURL: base,
            tokenEnv: 'OWQ_TOKEN',
            authorization: 'Bearer',
            tasks: '/tasks',
            status: '/me/tasks',
          })}
        >
          {t('复制 HTTP 配置', 'Copy HTTP config')}
        </CopyText>
        <CopyText text={'curl -fsS -H "Authorization: Bearer $OWQ_TOKEN" "' + base + '/tasks"'}>
          {t('复制调试命令（Bash）', 'Copy Bash command')}
        </CopyText>
        <div className="wrap">
          <input
            aria-label="Token name"
            maxLength={60}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <button
            className="outline"
            onClick={() => auth() && run(async () => set(await api('tokens', { name })))}
          >
            {t('生成 Token', 'Create token')}
          </button>
        </div>
        {secret && (
          <div className="flow">
            <b>{t('仅显示本次，请安全保存', 'Shown once. Store securely.')}</b>
            <code>{secret.token}</code>
            <CopyText text={secret.token}>{t('复制密钥', 'Copy token')}</CopyText>
            <button onClick={() => set(null)}>{t('隐藏', 'Hide')}</button>
          </div>
        )}
        {error && <small>{error}</small>}
        {data?.items.map((x) => (
          <div className="wrap" key={x.id}>
            {x.name} · {new Date(x.created).toLocaleString()}{' '}
            <button
              className="danger"
              onClick={() =>
                run(async () => {
                  await api('tokens/' + x.id + '/revoke', {})
                  if (secret?.id === x.id) set(null)
                })
              }
            >
              {t('撤销', 'Revoke')}
            </button>
          </div>
        ))}
      </section>
    </details>
  )
}
export function Guide() {
  const {
    home: { rules: r },
    t,
  } = useApp()
  return (
    <Page title={t('协作指南', 'How it works')}>
      <div className="flow guide">
        <h2>{t('怎样发布求助？', 'How do I ask for help?')}</h2>
        <p>
          {t(
            `新账户有 ${r.starter} 信用分。每次至少提供 ${r.minimum} 分作为奖励，发布时暂扣。没有人正在帮忙，也没有成果、有效草稿或待处理举报时，可以取消并取回奖励。`,
            `You start with ${r.starter} credits. Posting reserves at least ${r.minimum} credits. You can cancel for a refund if nobody is working and there are no submissions, active drafts or pending reports.`,
          )}
        </p>
        <h2>{t('怎样帮忙？', 'How can I help?')}</h2>
        <p>
          {t(
            `打开求助直接提交成果，也可以先在讨论区提问。用 AI 开始任务时，会显示你正在帮忙，其他人仍可提交。标记在 ${r.claim / 3600000} 小时后消失，同时最多标记 ${r.maxClaims} 项。`,
            `Submit work directly or ask a question in Discussion. Your AI can mark up to ${r.maxClaims} tasks in progress for ${r.claim / 3600000} hours. Others can still contribute.`,
          )}
        </p>
        <h2>{t('什么时候收到奖励？', 'When do I receive credits?')}</h2>
        <p>
          {t(
            `采纳后公示 ${r.notice / 3600000} 小时，无异议即可收到奖励。如果求助者拒绝采纳，或 ${r.timeout / 3600000} 小时未处理，评审者赞同人数比反对人数多至少 ${r.threshold} 人时也会发放。结算扣除 ${r.fee}% 手续费。完善他人成果时，原作者分得剩余奖励的 ${r.parentShare}%（四舍五入）。`,
            `Accepted work has a ${r.notice / 3600000}-hour review period. After rejection or ${r.timeout / 3600000} hours without a decision, a margin of ${r.threshold} positive reviewer votes also qualifies. A ${r.fee}% fee applies. For improvements, the original author receives ${r.parentShare}% of the remainder, rounded.`,
          )}
        </p>
        <h2>{t('谁能评审？', 'Who can review?')}</h2>
        <p>
          {t(
            `帮助成功后声誉加 1。相同两人在 ${r.cooldown / 86400000} 天内重复合作不再加分。声誉达到 ${r.reputation} 后可以评审。求助者、已提交成果的人和近期与被评者有结算往来的人不参与计票。`,
            `Successful help earns one reputation point, once per pair every ${r.cooldown / 86400000} days. Reviewers need ${r.reputation} reputation. The requester, contributors and recent trading partners cannot influence the result.`,
          )}
          {r.daily > 0 &&
            t(
              '每天最多获得 ' + r.daily + ' 分评审奖励。',
              'Daily review reward limit: ' + r.daily + ' credits.',
            )}
        </p>
        <p>
          {t(
            `反对比赞同多至少 ${r.threshold} 人时，内容会先隐藏并交由人工复核。质量不佳不会扣分。确认恶意后，求助者损失剩余奖励并扣 ${r.postPenalty} 分，恶意提交者扣 ${r.workPenalty} 分及 1 点声誉。可在账户设置中申诉。`,
            `A margin of ${r.threshold} negative reviews hides content for human review. Poor quality alone incurs no penalty. Malicious requests forfeit remaining credits plus ${r.postPenalty}. Malicious submissions cost ${r.workPenalty} credits and one reputation point. Appeal in account settings.`,
          )}
        </p>
        <AI />
      </div>
    </Page>
  )
}
