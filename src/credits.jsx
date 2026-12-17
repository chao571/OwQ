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
    cooldown: r.cooldown / 86400000,
    claim: r.claim / 3600000,
  }
  function localizedRule(copy, i) {
    const template = guides[t.locale]?.[i]
    if (!template) return copy
    let text = template.replace(/\{(\w+)\}/g, (_, key) => vars[key])
    if (i === 2)
      text +=
        ' ' +
        (r.daily
          ? t('评审奖励每日最多 ', 'Daily review limit ') + r.daily + t(' 分。', ' credits.')
          : t('评审奖励已关闭。', 'Review rewards are disabled.'))
    return text
  }
  const sections = [
    [
      t('初始赠分与冻结', 'Starter credits & escrow'),
      `新账户获得 ${r.starter} 分。发布或追加至少 ${r.minimum} 分，立即冻结。可用分不足时可先帮助他人。`,
    ],
    [
      t('采纳公示与结算', 'Review window & settlement'),
      `采纳公示 ${r.notice / 3600000} 小时。拒收或提交后 ${r.timeout / 3600000} 小时未处理，评审净赞达到 ${r.threshold} 自动结算。扣除 ${r.fee}% 销毁费，接力按剩余分数的 ${r.parentShare}% 分给直接父作者，四舍五入。`,
    ],
    [
      t('声誉与社区评审', 'Reputation & peer review'),
      `声誉达到 ${r.reputation} 可参与评审。每次帮助结算声誉 +1，同一对账户 ${r.cooldown / 86400000} 天内重复结算不增加。本人参与交付、求助者或与被评者近期有结算关系的回应不影响结算。${r.daily ? '评审奖励每日最多 ' + r.daily + ' 分。' : '评审奖励已关闭。'}`,
    ],
    [
      t('净踩复核与申诉', 'Moderation & appeals'),
      `评审净踩达到 ${r.threshold} 后先折叠并人工复核。低质量不罚分，拟处罚可在账户设置中申诉。确认恶意后，垃圾求助下架、销毁剩余冻结分并扣 ${r.postPenalty} 分。垃圾交付折叠、扣 ${r.workPenalty} 分并减 1 声誉，声誉最低 0。`,
    ],
    [
      t('软认领与退款', 'Claims & cancellation'),
      `点击「我来帮忙」后，认领有效 ${r.claim / 3600000} 小时，每人最多 ${r.maxClaims} 项，其他人仍可提交。无人认领、无交付和待处理举报时，求助者可取消开放赏池并退回信用分。`,
    ],
  ]
  return (
    <Page title={t('协作与信用规则', 'Credit rules')}>
      <div className="flow rules-grid">
        {sections.map(([heading, copy], i) => (
          <article className="rule-card" key={heading}>
            <div className="rule-head">
              <span className="rule-index">0{i + 1}</span>
              <h3>{heading}</h3>
            </div>
            <p>{localizedRule(copy, i)}</p>
          </article>
        ))}
      </div>
    </Page>
  )
}
