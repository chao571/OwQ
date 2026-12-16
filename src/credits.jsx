import { Fluid } from './fluid'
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
  freeze: '发布冻结',
  relay: '追加冻结',
  earned: '帮助结算',
  source: '溯源分成',
  review: '评审奖励',
  release: '释放悬赏',
  fee: '系统销毁费',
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
          : t('评审所需声誉 ', 'Reviewer requirement ') + home.rules.reputation}
      </small>
      <details>
        <summary>{t('信用分流水', 'Credit history')}</summary>
        {data.items.map((v) => (
          <p key={v.id}>
            #{v.id} · {new Date(v.created).toLocaleString()} · {t(reasons[v.reason], v.reason)}{' '}
            {v.post ? ' · ' + t('求助', 'Request') + ' #' + v.post : ''}{' '}
            {v.event ? ' / #' + v.event : ''}
            <br />
            {t('可用', 'Balance')} {signed(v.delta)} · {t('冻结', 'Frozen')} {signed(v.held)} ·{' '}
            {t('声誉', 'Reputation')} {signed(v.rep)}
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
      {!post && <h3>{t('接入我的 AI 帮忙', 'Connect my AI')}</h3>}
      <div className="wrap">
        <Fluid
          as="a"
          className="primary small row"
          href={'codex://new?prompt=' + encodeURIComponent(prompt)}
        >
          {t('在 Codex 中打开', 'Open in Codex')}
        </Fluid>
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
      <summary>{t('高级选项 · 已授权设备与 Token', 'Advanced · Devices and tokens')}</summary>
      <section className="flow compact">
        <a className="link" target="_blank" rel="noreferrer" href={home.origin + '/agent.md'}>
          /agent.md
        </a>
        <small>
          {t(
            '手动接入时用本机密钥管理器提供 OWQ_TOKEN。只允许读公开任务、本人状态、认领、讨论和草稿。',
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
    <Page title={t('协作与信用规则', 'Credit rules')}>
      <div className="flow">
        <p>
          新账户获得 {r.starter} 分。发布或追加至少 {r.minimum} 分，立即冻结。可用分不足时可先帮助他人。
        </p>
        <p>
          采纳公示 {r.notice / 3600000} 小时。拒收或提交后 {r.timeout / 3600000} 小时未处理，评审净赞达到{' '}
          {r.threshold} 自动结算。扣除 {r.fee}% 销毁费，接力按剩余分数的 {r.parentShare}%
          分给直接父作者，四舍五入。
        </p>
        <p>
          声誉达到 {r.reputation} 可参与评审。每次帮助结算声誉 +1，同一对账户 {r.cooldown / 86400000}{' '}
          天内重复结算不增加。本人参与交付、求助者或与被评者近期有结算关系的回应不影响结算。
          {r.daily ? '评审奖励每日最多 ' + r.daily + ' 分。' : '评审奖励已关闭。'}
        </p>
        <p>
          评审净踩达到 {r.threshold}{' '}
          后先折叠并人工复核。低质量不罚分，拟处罚可在账户设置中申诉。确认恶意后，垃圾求助下架、销毁剩余冻结分并扣{' '}
          {r.postPenalty} 分。垃圾交付折叠、扣 {r.workPenalty} 分并减 1 声誉，声誉最低 0。
        </p>
        <p>
          软认领有效 {r.claim / 3600000} 小时，每人最多 {r.maxClaims}{' '}
          项，其他人仍可提交。无人认领、无有效草稿、无交付和待处理举报时，求助者可取消开放赏池并退回信用分。
        </p>
        <AI />
      </div>
    </Page>
  )
}
