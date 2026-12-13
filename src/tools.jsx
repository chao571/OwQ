import React, { useEffect, useState } from 'react'
import { GitPullRequest } from 'lucide-react'
import { useApp, api, Confirm, External, CopyButton } from './common'

function ConnectHint() {
  const { t } = useApp()
  return (
    <small>
      {t('使用仓库或 PR 前，请先', 'To use repositories or PRs, ')}
      <a className="link" href="/settings">
        {t('关联 GitHub', 'connect GitHub')}
      </a>
    </small>
  )
}
export function RepoPicker({ field }) {
  const { me, t, toast, home } = useApp()
  const [list, set] = useState([])
  const [page, next] = useState(1)
  const [loading, load] = useState(false)
  if (home.github && !me?.login) return <ConnectHint />
  async function more() {
    if (loading || !page || !me?.login) return
    load(true)
    try {
      const data = await api('github/repos?page=' + page)
      set([...list, ...data.items])
      next(data.more ? page + 1 : null)
    } catch (e) {
      toast(e.message)
    } finally {
      load(false)
    }
  }
  return (
    <>
      <input
        placeholder="GitHub · owner/repo"
        list="repos"
        {...field}
        onFocus={() => !list.length && more()}
      />
      <datalist id="repos">
        {list.map((r) => (
          <option key={r.name} value={r.name}>
            {r.private ? 'Private' : 'GitHub'}
          </option>
        ))}
      </datalist>
      {list.length > 0 && page && (
        <button disabled={loading} type="button" onClick={more}>
          {t('更多仓库', 'More repositories')}
        </button>
      )}
    </>
  )
}
export function RepoTools({ p }) {
  const { me, act, home } = useApp()
  const [url, set] = useState('')
  const meta = [p.repo, p.project?.language, p.project?.stars != null && '★ ' + p.project.stars]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="soft row wrap">
      <External url={'https://github.com/' + p.repo}>{meta}</External>
      {home.github &&
        me?.login &&
        !p.project?.demo &&
        (url ? (
          <External url={url}>Fork</External>
        ) : (
          <button
            className="push"
            onClick={() => act(async () => set((await api('posts/' + p.id + '/fork', {})).url))}
          >
            Fork
          </button>
        ))}
    </div>
  )
}
export function PRPicker({ p, value, onChange }) {
  const { me, t, toast, home } = useApp()
  const [list, set] = useState([])
  useEffect(() => {
    if (!home.github || !me?.login || p.project?.demo) return
    api('posts/' + p.id + '/my-prs')
      .then((d) => set(d.items))
      .catch((e) => toast(e.message))
  }, [p.id, me?.login, home.github])
  if (!home.github || p.project?.demo) return null
  if (!me?.login) return <ConnectHint />
  return (
    <div className="row wrap">
      {value && (
        <button className="chip" type="button" onClick={() => onChange(null)}>
          PR #{value} ×
        </button>
      )}
      {!!list.length && (
        <select
          aria-label={t('我的 PR', 'My PRs')}
          value={value || ''}
          onChange={(e) => onChange(Number(e.target.value) || null)}
        >
          <option value="">{t('我的开放 PR', 'My open PRs')}</option>
          {list.map((r) => (
            <option value={r.number} key={r.number}>
              #{r.number} {r.title}
            </option>
          ))}
        </select>
      )}
      {!value && !list.length && (
        <small>{t('粘贴本人 GitHub PR 链接即可绑定', 'Paste your GitHub PR URL to attach')}</small>
      )}
    </div>
  )
}
export function PRCard({ p, e }) {
  const { t, en, act, me } = useApp(),
    r = e.pr
  const url = 'https://github.com/' + p.repo + '/pull/' + r.number
  const stats =
    r.files != null ? (
      <>
        {r.files}
        {t(' 个文件', ' files')} · <span className="diff-add">+{r.additions}</span>{' '}
        <span className="diff-del">−{r.deletions}</span>
      </>
    ) : (
      'Files'
    )
  return (
    <div className="soft pr-meta">
      <div className="row wrap">
        <GitPullRequest size={17} />
        {r.demo ? (
          <span>
            {t('演示 PR', 'Demo PR')} #{r.number} · {r.title}
          </span>
        ) : (
          <External url={url}>
            #{r.number} {r.title}
          </External>
        )}
        <span className="row pr-badges">
          <span className={'pr-badge pr-' + r.state}>{r.state}</span>
          <span className={'pr-badge ci-' + r.ci}>CI {r.ci}</span>
        </span>
      </div>
      <div className="row wrap">
        <small>
          {r.branch} · {r.sha?.slice(0, 7)}
        </small>
        {r.demo ? (
          <span className="diff-stats">{stats}</span>
        ) : (
          <External url={url + '/files'}>{stats}</External>
        )}
        {me?.login && !r.demo && (
          <button onClick={() => act(() => api('posts/' + p.id + '/sync', { id: e.id }))}>
            {t('同步', 'Sync')}
          </button>
        )}
      </div>
      {e.versions.length > 0 && (
        <details>
          <summary>
            {t('历史', 'History')} · {e.versions.length}
          </summary>
          {e.versions.map((v) => (
            <p key={v.at}>
              {new Date(v.at).toLocaleString(en ? 'en' : 'zh-CN')} · {v.sha.slice(0, 7)} · {v.state} · CI{' '}
              {v.ci}
            </p>
          ))}
        </details>
      )}
    </div>
  )
}
export function Wallet() {
  const { home, me, t, act, toast } = useApp()
  if (!me || home.escrow !== 'shkeeper-test') return null
  return (
    <div className="fields">
      {home.wallet && <small>{home.wallet}</small>}
      <button
        type="button"
        onClick={() =>
          act(async () => {
            if (!window.ethereum)
              return toast(t('请使用支持以太坊签名的钱包浏览器', 'Use a wallet-enabled browser'))
            const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' })
            const { message } = await api('challenge', {})
            const hex =
              '0x' +
              Array.from(new TextEncoder().encode(message), (n) => n.toString(16).padStart(2, '0')).join(
                '',
              )
            const signature = await window.ethereum.request({
              method: 'personal_sign',
              params: [hex, address],
            })
            await api('wallet', { address, signature })
          })
        }
      >
        {t('签名验证测试网钱包', 'Verify testnet wallet')}
      </button>
    </div>
  )
}
const states = {
  new: '待创建',
  creating: '创建中',
  waiting: '待注资',
  partial: '部分到账',
  funded: '已注资',
  held: '争议或异常，已暂停',
  sending: '转账中',
  paid: '已支付',
  cancelled: '已取消',
  refunded: '已退款',
  offline: '账本暂不可用',
  review: '待复核',
}
export function Escrow({ p, works }) {
  const { t, me, act } = useApp()
  const [split, allocate] = useState({})
  const o = p.order,
    owner = p.owner.id === me?.id
  const run = (action, body = {}) => act(() => api('posts/' + p.id + '/' + action, body))
  const accepted = works.filter((e) => e.accepted)
  const valid = Object.values(split).every((value) => !value || /^\d+(\.\d{1,2})?$/.test(value))
  const parts = accepted
    .filter((e) => +split[e.id] > 0)
    .map((e) => ({ id: e.id, cents: Math.round(+split[e.id] * 100) }))
  const balance = p.price * 100 - parts.reduce((n, r) => n + r.cents, 0)
  const stage = ['paid', 'sending'].includes(o.state)
    ? 3
    : o.state === 'funded'
      ? accepted.length
        ? 3
        : 2
      : 1
  const label = (s) => t(states[s] || s, s)
  return (
    <section className="stack escrow">
      <div className="row wrap">
        <strong>
          {t('测试托管', 'Test escrow')} · {o.mode} · {label(o.state)}
        </strong>
        <small>{t('请勿转入真实资金', 'No real funds')}</small>
      </div>
      <ol className="steps">
        {[t('注资托管', 'Fund'), t('采纳成果', 'Accept'), t('分配并释放', 'Release')].map((s, i) => (
          <li key={s} className={i < stage ? 'active' : ''}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>
      {!owner && <Wallet />}
      {owner && !o.pending && (
        <>
          {['new', 'creating'].includes(o.state) && (
            <button className="primary" onClick={() => run('invoice')}>
              {t('创建测试账单', 'Create test invoice')}
            </button>
          )}
          {['waiting', 'partial'].includes(o.state) &&
            (o.mode === 'sandbox' ? (
              <button className="primary" onClick={() => run('simulate')}>
                {t('模拟注资', 'Simulate funding')}
              </button>
            ) : (
              <div className="fields">
                <code>
                  {o.amount} ETH-USDT · {o.address}
                </code>
                <CopyButton value={o.address} />
              </div>
            ))}
          {o.state === 'funded' &&
            accepted.map((e) => (
              <Confirm key={e.id} run={() => run('award', { id: e.id })}>
                {t('全额发给', 'Award all to')} {e.user.name} · #{e.id}
              </Confirm>
            ))}
        </>
      )}
      {o.pending && owner && (
        <Confirm run={() => run('retry')}>{t('重试原决定', 'Retry original decision')}</Confirm>
      )}
      <details>
        <summary>{t('账本与结算选项', 'Ledger & settlement')}</summary>
        <div className="stack">
          {owner && (
            <small>
              {o.id} · {t('退款', 'Refund')} {o.refund}
            </small>
          )}
          {o.entries.map((r, i) => (
            <small key={i}>
              {new Date(r.at).toLocaleString()} · {label(r.state)}
            </small>
          ))}
          {o.payouts.map((r) => (
            <small key={r.event || 'refund'}>
              {r.event ? '#' + r.event : t('退回余额', 'Refund')} · USD {(r.cents / 100).toFixed(2)} ·{' '}
              {r.confirmed ? '✓' : '…'} {r.tx}
            </small>
          ))}
          {owner && o.state === 'sending' && (
            <button onClick={() => run('reconcile')}>{t('对账', 'Reconcile')}</button>
          )}
          {owner && o.state === 'funded' && !o.pending && accepted.length > 0 && (
            <>
              <strong>{t('按成果分账，余款退回', 'Split by work, refund remainder')}</strong>
              {accepted.map((e) => (
                <label key={e.id}>
                  #{e.id} {e.user.name} · USD
                  <input
                    type="number"
                    step=".01"
                    min="0"
                    max={p.price}
                    value={split[e.id] || ''}
                    onChange={(ev) => allocate({ ...split, [e.id]: ev.target.value })}
                  />
                </label>
              ))}
              <small>
                {t('退款', 'Refund')} · USD {(balance / 100).toFixed(2)}
              </small>
              {valid && balance >= 0 && parts.length > 0 && (
                <Confirm key={JSON.stringify(parts)} run={() => run('award', { awards: parts })}>
                  {t('释放分账', 'Release split')}
                </Confirm>
              )}
            </>
          )}
          {!o.pending && o.state === 'funded' && (owner || works.some((e) => e.user.id === me?.id)) && (
            <Confirm run={() => run('hold')}>{t('发起争议并暂停', 'Dispute & pause')}</Confirm>
          )}
          {owner && !o.pending && ['new', 'creating', 'waiting', 'funded'].includes(o.state) && (
            <Confirm run={() => run('cancel')}>
              {t('取消托管并结束需求', 'Cancel escrow and close')}
            </Confirm>
          )}
        </div>
      </details>
    </section>
  )
}
