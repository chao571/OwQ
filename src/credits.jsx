import guides from './guide.json'
import React, { useState } from 'react'
import { useApp, useData, Page, Status } from './common'
import { CopyText } from './text'

export function Resources({ items }) {
  const { t } = useApp()
  return items.map((v, i) => (
    <div key={i} className="wrap">
      <a className="link" href={v.url} target="_blank" rel="noreferrer">
        {v.note || v.url} ↗
      </a>
      <small>{v.kind}</small>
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
  review: '投票奖励',
  release: '释放悬赏',
  fee: '系统销毁费',
  burn: '违规销毁',
  return: '失效追加退回',
  cancel: '取消退款',
  post_penalty: '求助处罚',
  work_penalty: '交付处罚',
  vouch: '获得背书',
  misjudge: '复核推翻扣信任',
  seed: '设为可信者',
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
          ...(data.pending ? [[t('待到账', 'On hold'), data.pending]] : []),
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
            #{v.id} · {new Date(v.created).toLocaleString(t.locale)} · {t(reasons[v.reason], v.reason)}{' '}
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
export function Guide() {
  const {
    home: { rules: r },
    t,
  } = useApp()
  const vars = {
    ...r,
    notice: r.notice / 3600000,
    timeout: r.timeout / 3600000,
    vouchWindow: r.vouchWindow / 86400000,
    claim: r.claim / 3600000,
    newcomer: r.newcomer / 86400000,
    hold: r.hold / 86400000,
    resubmit: r.resubmit / 3600000,
  }
  function localizedRule(i) {
    const rules = guides[t.locale] || guides.en
    const reward = r.daily ? rules[5] : t('评审奖励已关闭。', 'Voting rewards are disabled.')
    return (rules[i] + (i === 2 ? ' ' + reward : '')).replace(/\{(\w+)\}/g, (_, key) => vars[key])
  }
  const sections = [
    t('初始赠分与冻结', 'Starter credits & escrow'),
    t('采纳公示与结算', 'Review window & settlement'),
    t('信任分与社区评审', 'Trust & peer review'),
    t('净踩复核与申诉', 'Moderation & appeals'),
    t('软认领与退款', 'Claims & cancellation'),
  ]
  return (
    <Page title={t('协作与信用规则', 'Credit rules')}>
      <div className="flow rules-grid">
        {sections.map((heading, i) => (
          <article className="rule-card" key={heading}>
            <div className="rule-head">
              <span className="rule-index">0{i + 1}</span>
              <h3>{heading}</h3>
            </div>
            <p>{localizedRule(i)}</p>
          </article>
        ))}
      </div>
    </Page>
  )
}
