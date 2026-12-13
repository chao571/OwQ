import React from 'react'
import { ShieldCheck, Flag, ExternalLink } from 'lucide-react'
import { useApp, useData, Page, Status, Person, When } from './common'
export function Gallery({ initial = '' }) {
  const { t } = useApp()
  const [tag, setTag] = React.useState(() => new URLSearchParams(location.search).get('tag') || '')
  const [offset, page] = React.useState(0)
  const [q, search] = React.useState(initial)
  const [term, apply] = React.useState(initial)
  React.useEffect(() => {
    const id = setTimeout(() => {
      apply(q)
      page(0)
    }, 220)
    return () => clearTimeout(id)
  }, [q])
  const { data, error } = useData(
    'gallery?offset=' + offset + '&q=' + encodeURIComponent(term) + '&tag=' + encodeURIComponent(tag),
  )
  return (
    <section className="collection">
      {tag && (
        <button
          onClick={() => {
            setTag('')
            page(0)
          }}
        >
          #{tag} ×
        </button>
      )}
      <input
        type="search"
        placeholder={t('搜索成果、方法或提示词', 'Search work, methods and prompts')}
        maxLength={120}
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {!data ? (
        <Status error={error} />
      ) : (
        <>
          <div className="portfolio">
            {data.items.map((e) => (
              <a className="piece" key={e.id} href={'/work/' + e.id}>
                {e.preview ? (
                  <img src={'/api/preview/' + e.preview} alt="" />
                ) : e.art ? (
                  <img src={'/' + e.art + '.svg'} alt="" />
                ) : (
                  <div className={'initial c' + (e.user.id % 5)}>{e.user.name[0]}</div>
                )}
                <div>
                  <strong>{e.body.split('\n')[0]}</strong>
                  <p>{e.title}</p>
                  <small>
                    {e.user.name} {e.recognized ? ' · ' + t('已采纳', 'Accepted') : ''}
                  </small>
                </div>
              </a>
            ))}
          </div>
          {!data.items.length && (
            <div className="empty">
              {term
                ? t('没有匹配的成果', 'No results')
                : t('这里将展示公开贡献', 'Public work will appear here.')}
            </div>
          )}
          {(data.more || offset > 0) && (
            <div className="paging row">
              <button disabled={!offset} onClick={() => page(offset - 12)}>
                {t('上一页', 'Previous')}
              </button>
              <button disabled={!data.more} onClick={() => page(offset + 12)}>
                {t('下一页', 'Next')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
export function Work({ id, Detail }) {
  const { data, error } = useData('work/' + encodeURIComponent(id))
  return data ? (
    <Detail id={data.post} selected={data.id} derived={data.derived} />
  ) : (
    <Page title="OwQ">
      <Status error={error} />
    </Page>
  )
}
export function Report({ act, id }) {
  const { t, auth, run } = useApp()
  const [open, set] = React.useState(false)
  return open ? (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        const reason = e.currentTarget.reason.value
        run(
          async () => {
            await act('report', { id, reason })
            set(false)
          },
          t('已收到举报', 'Report received'),
        )
      }}
    >
      <input
        name="reason"
        required
        minLength={2}
        maxLength={500}
        placeholder={t('举报理由，仅供复核', 'Reason for review')}
      />
      <button>{t('举报', 'Report')}</button>
      <button type="button" onClick={() => set(false)}>
        ×
      </button>
    </form>
  ) : (
    <button className="ico" title={t('举报', 'Report')} onClick={() => auth() && set(true)}>
      <Flag size={15} />
    </button>
  )
}
export function Trust({ d }) {
  const { t } = useApp(),
    x = d.trust
  return (
    <>
      <details>
        <summary>
          {t('信用分明细', 'Credit breakdown')} · {x.total}
        </summary>
        <dl className="stats">
          {[
            ['base', '基础分', 'Base'],
            ['github', '关联 GitHub', 'GitHub linked'],
            ['accepted', '成果获采纳', 'Accepted work'],
            ['completed', '完成协作', 'Completed'],
            ['merged', 'PR 合并', 'Merged PRs'],
            ['paid', '测试托管付款', 'Test payouts'],
            ['received', '测试托管收款', 'Test receipts'],
            ['moderation', '违规处理', 'Moderation'],
            ['breach', '人工复核违约', 'Reviewed breaches'],
          ].map(([key, zh, en]) => (
            <div key={key}>
              <dt>{t(zh, en)}</dt>
              <dd>{x.parts[key]}</dd>
            </div>
          ))}
        </dl>
        <small>
          {t(
            '分值范围 0–1000。按公开协作的不同伙伴与已合并的 PR 计分，重复成果、互刷和直接致谢不加分。',
            'Range 0–1000. Based on distinct public collaborators and merged PRs. Repeated work, reciprocal accepts and direct thanks earn no credit.',
          )}
        </small>
      </details>
      {!!d.history.length && (
        <details>
          <summary>
            {t('公开协作履历', 'Public collaborations')} · {d.history.length}
          </summary>
          {d.history.map((e) => (
            <div className="wrap entry" key={e.id}>
              <Person user={e.owner} />
              <span>→</span>
              <Person user={e.user} />
              <a className="link" href={'/work/' + e.id}>
                {e.title}
              </a>
              <When at={e.at} />
            </div>
          ))}
        </details>
      )}
      <small>
        {t(
          '以下为公开记录。采纳与悬赏分开统计，直接交易不计入付款。',
          'Public records. Acceptance and awards are separate. Direct payments are unverified.',
        )}
      </small>
      <dl className="stats">
        {[
          [x.issued, '发布需求', 'Requests'],
          [x.adopted, '采纳过成果的需求', 'With accepted work'],
          [x.peers, '不同认可者', 'Distinct endorsers'],
          [x.merged, '已合并 PR', 'Merged PRs'],
          [x.sent, '测试付款', 'Test payouts sent'],
          [x.received, '测试收款', 'Test payouts received'],
          [x.resolved, '已复核争议（发布方）', 'Disputes reviewed as host'],
        ].map(([value, z, e]) => (
          <div key={z}>
            <dt>{t(z, e)}</dt>
            <dd>{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>
          {t('近期发布', 'Recent requests')} · {d.published.length}
        </summary>
        {d.published.map((p) => (
          <p key={p.id}>
            <a href={'/post/' + p.id}>{p.title}</a>
          </p>
        ))}
      </details>
    </>
  )
}
export function Transparency() {
  const { data: d, error } = useData('transparency'),
    { t, home } = useApp()
  return (
    <Page wide title={t('透明度中心', 'Transparency')}>
      {!d ? (
        <Status error={error} />
      ) : (
        <div className="flow rules">
          <h2>{t('社区如何运作', 'How OwQ works')}</h2>
          <small>
            {t('仅统计公开内容。', 'Public activity only. ')}
            {home.demo && t('当前包含演示数据。', 'Includes demo activity.')}
          </small>
          <dl className="stats">
            {[
              [d.posts, '需求', 'Requests'],
              [d.people, '协作成员', 'Members'],
              [d.results, '贡献', 'Contributions'],
              [d.accepted, '采纳', 'Accepted'],
              [d.reviewed, '已处理举报', 'Reports reviewed'],
            ].map(([v, z, e]) => (
              <div key={z}>
                <dt>{t(z, e)}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <h3>
            {t('收费与资金', 'Fees and funds')} ·{' '}
            {d.sandbox ? t('模拟', 'Sandbox') : t('测试网', 'Testnet')}
          </h3>
          <p>
            {t(
              '平台费率 0%。自主交易由双方结算。每笔担保可奖励多份已采纳成果，未分配余额退回。争议暂停结算，人工复核后才可恢复。',
              '0% platform fee. Direct payments are independent. Escrow may fund multiple accepted results and refunds any remainder. A dispute freezes settlement until human review.',
            )}
          </p>
          <small>
            {t(
              '公开担保订单按约定美元面额汇总，非钱包余额。最多延迟 15 秒。',
              'Public escrow face values in USD, not wallet balances. Up to 15 seconds behind.',
            )}
          </small>
          {d.funds ? (
            <dl className="stats">
              {[
                ['funded', '托管中', 'Funded'],
                ['held', '冻结', 'Held'],
                ['sending', '核对中', 'Pending'],
                ['paid', '已付', 'Paid'],
                ['refunded', '已退', 'Refunded'],
                ['disputes', '争议订单', 'Disputed'],
                ['resolved', '已复核', 'Reviewed'],
              ].map(([k, z, e], i) => (
                <div key={k}>
                  <dt>{t(z, e)}</dt>
                  <dd>
                    {i < 5 ? '$' : ''}
                    {d.funds[k]}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>{t('账本暂不可用', 'Ledger offline')}</p>
          )}
          <h3>{t('发现与信任', 'Discovery and trust')}</h3>
          <p>
            {t(
              '默认按发布时间排序。热度只数不同讨论者和贡献者，排除发布者。匹配按最近参与的标签重合数排序。成果展示优先收录已采纳内容，再按提交时间排序。无付费排名。',
              'Newest first. Activity counts distinct commenters and contributors excluding the author. Matching counts overlapping recent tags. Accepted results appear first, then newest. No paid ranking.',
            )}
          </p>
          <p>
            {t(
              '重复提交、异常频率和互相授奖会触发复核标记。不同认可者按发布者去重，排除带风险标记的成果。信誉不限制参与。',
              'Duplicate work, bursts and reciprocal awards can flag a result. Distinct endorsers exclude flagged results. No reputation threshold applies.',
            )}
          </p>
          <h3>{t('自动化与隐私', 'Automation and privacy')}</h3>
          <p>
            {t(
              '仅处理公开文本。分类模型建议标签与关联内容，通用模型按讨论量、成果数量或争议生成参考意见。AI 无权付款或处罚。',
              'Public text only. Classification suggests tags and related requests. Discussion, results and disputes can trigger summaries. AI cannot move funds or impose penalties.',
            )}
          </p>
          <small>
            {t('每日调用上限 · 分类 ', 'Daily limits · classification ')}
            {d.decision ? d.lowLimit : 0} · {t('通用 ', 'general ')}
            {d.ai ? d.limit : 0}
          </small>
          <h3>{t('规则变更', 'Changes')}</h3>
          <p>
            {t(
              'v2 · 允许持续协作与多份采纳，悬赏单独指定。新增公开贡献页与双向记录。\nv1 · 单份采纳后关闭需求，历史记录保留。',
              'v2 · Ongoing contributions, multiple acceptances and separate awards. Public work and two-sided records.\nv1 · Single result closed the request. Historical records preserved.',
            )}
          </p>
        </div>
      )}
    </Page>
  )
}
