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
  relay: '新回合冻结',
  earned: '被采纳',
  helpful: '也有帮助',
  split: '到期平分',
  like: '获赞',
  source: '溯源分成',
  review: '投票奖励',
  release: '释放悬赏',
  fee: '系统销毁费',
  burn: '违规销毁',
  return: '退回悬赏',
  cancel: '取消退款',
  post_penalty: '求助处罚',
  work_penalty: '交付处罚',
  vouch: '获得背书',
  misjudge: '复核推翻扣信任',
  seed: '设为可信者',
  admin: '管理员调整',
}
export function Ledger({ compact = false }) {
  const { home, t } = useApp(),
    [pages, set] = useState([])
  const { data, error } = useData('ledger' + (pages.length ? '?before=' + pages.at(-1) : ''))
  if (!data) return <Status error={error} />
  const signed = (n) => (n > 0 ? '+' + n : n)
  return (
    <section className="flow compact ledger">
      {!compact && (
        <>
          <div className="balances">
            {[
              [t('可用积分', 'Points'), data.balance],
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
              ? t(
                  '高声誉：独立评审时踩才算数，赞值 +1',
                  'High reputation: only independent downvotes count, your likes give +1',
                )
              : t('声誉到 ', 'Reach ') +
                home.rules.reputation +
                t(' 算高声誉', ' reputation to count as high')}
          </small>
        </>
      )}
      <details>
        <summary>
          {t('积分流水', 'Points history')}
          {compact && (
            <small>
              {' · ' + t('冻结 ', 'Frozen ') + data.frozen + t('，只有你看得到', ' · only you see this')}
            </small>
          )}
        </summary>
        {data.items.map((v) => (
          <p key={v.id}>
            {new Date(v.created).toLocaleString(t.locale)} · {t(reasons[v.reason], v.reason)}
            {v.post ? (
              <>
                {' · '}
                <a href={'/post/' + v.post}>{t('求助', 'Request')}</a>
              </>
            ) : null}
            <br />
            {t('可用', 'Balance')} {signed(v.delta)} · {t('冻结', 'Frozen')} {signed(v.held)} ·{' '}
            {t('声誉', 'Reputation')} {signed(v.rep / 10)}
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
  const guide = guides[t.locale] || guides.en
  const vars = {
    ...r,
    round: r.round / 86400000,
    accepted: r.accepted / 10,
    likeHigh: r.likeHigh / 10,
    likeLow: r.likeLow / 10,
    repPenalty: r.repPenalty / 10,
  }
  const fill = (text) => text.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '')
  return (
    <Page title={guide.title}>
      <section className="rule-intro">
        <p>{guide.lead}</p>
        <ol className="rule-steps">
          {guide.steps.map((step, i) => (
            <li key={i}>
              <span className="rule-index">{i + 1}</span>
              <span>{fill(step)}</span>
            </li>
          ))}
        </ol>
      </section>
      <div className="flow rules-grid">
        {guide.sections.map(([heading, points], i) => (
          <article className="rule-card" key={heading} id={'rule-' + (i + 1)}>
            <div className="rule-head">
              <span className="rule-index">{String(i + 1).padStart(2, '0')}</span>
              <h3>{heading}</h3>
            </div>
            <ul>
              {points.map((point, j) => (
                <li key={j}>{fill(point)}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </Page>
  )
}
