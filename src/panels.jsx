import { MessageLink } from './common'
import { Links } from './links'
import { AwardPlan, Assignments, dollars } from './awards'
import { Picture } from './files'
import { Compose, CopyAI, Pull, Edit, threadDraft } from './delivery'
import { Markdown, CopyText } from './text'
import { GithubLogin, Preferences } from './session'
import { Report, Trust } from './community'
import { useEffect } from 'react'
function useAddress(path, title) {
  const { en } = useApp()
  useEffect(() => {
    if (path && title) {
      document.title = title + ' · OwQ'
      return () => {
        document.title = 'OwQ'
      }
    }
  }, [path, title, en])
}
import React, { useState } from 'react'
import {
  ExternalLink,
  Paperclip,
  GitFork,
  GitPullRequest,
  RefreshCw,
  Check,
  Share2,
  Send,
  Plus,
  Sparkles,
  Wallet,
  ShieldCheck,
} from 'lucide-react'
import {
  api,
  useApp,
  useData,
  Dialog,
  Person,
  Avatar,
  When,
  Reward,
  State,
  Save,
  Git,
  Status,
  eventsText,
  Confirm,
  Page,
  RequestBody,
} from './common'
function values(e) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
export function Login({ dismiss, done, action }) {
  const { t, run, close, home } = useApp(),
    [signup, set] = useState(false),
    [recover, reset] = useState(false)
  if (recover)
    return (
      <Dialog onClose={dismiss} title={t('找回账户', 'Recover account')}>
        <form
          className="flow"
          onSubmit={(e) => {
            const data = values(e)
            run(
              async () => {
                await api('auth/recover', data)
                reset(false)
              },
              t('已重设密码，请重新登录', 'Password reset. Please sign in.'),
            )
          }}
        >
          <small>
            {t(
              '需要此前保存的恢复码。重设后所有设备将退出，GitHub 需重新授权。',
              'Use a previously saved recovery code. All sessions will end and GitHub will need reconnecting.',
            )}
          </small>
          <label>
            {t('用户名', 'Username')}
            <input name="name" required autoComplete="username" maxLength={30} />
          </label>
          <label>
            {t('恢复码', 'Recovery code')}
            <input name="code" type="password" required autoComplete="off" />
          </label>
          <label>
            {t('新密码（至少 10 个字符）', 'New password (10+ characters)')}
            <input
              name="next"
              type="password"
              required
              minLength={10}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
          <button type="submit" className="primary">
            {t('重设密码', 'Reset password')}
          </button>
          <button type="button" onClick={() => reset(false)}>
            {t('返回登录', 'Back to sign in')}
          </button>
        </form>
      </Dialog>
    )
  function login(action, data) {
    run(async () => {
      await api('auth/' + action, data)
      if (done) done()
      else close()
    })
  }
  return (
    <Dialog
      onClose={dismiss}
      title={signup ? t('创建账户', 'Create account') : t('登录 OwQ', 'Sign in to OwQ')}
    >
      <form className="flow" onSubmit={(e) => login(signup ? 'register' : 'login', values(e))}>
        {!signup && <GithubLogin action={action} done={done || close} />}
        <label>
          {t('用户名', 'Username')}
          <input
            name="name"
            required
            minLength={2}
            maxLength={30}
            autoComplete="username"
            placeholder={t('字母、数字、中文、下划线或短横线', 'Letters, numbers, _ or -')}
          />
        </label>
        <label>
          {t('密码', 'Password')}
          <input
            type="password"
            name="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            minLength={signup ? 10 : 8}
            maxLength={128}
            required
            placeholder={signup ? t('至少 10 个字符', 'At least 10 characters') : ''}
          />
        </label>
        <button className="primary" type="submit">
          {signup ? t('注册', 'Register') : t('登录', 'Sign in')}
        </button>
        <button type="button" className="link" onClick={() => set(!signup)}>
          {signup
            ? t('已有账户？登录', 'Already registered? Sign in')
            : t('没有账户？注册', 'Create an account')}
        </button>
        {!signup && (
          <button type="button" onClick={() => reset(true)}>
            {t('使用恢复码找回账户', 'Use a recovery code')}
          </button>
        )}
        {home.demo && (
          <button type="button" onClick={() => login('demo', {})}>
            {t('使用临时体验账户', 'Use a temporary demo account')}
          </button>
        )}
      </form>
    </Dialog>
  )
}
function Recovery() {
  const { t, run } = useApp()
  const [code, setCode] = useState('')
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) setCode('')
      }}
    >
      <summary>{t('账户恢复码', 'Recovery code')}</summary>
      <small>
        {t(
          '仅显示一次，请离线保存。重新生成或改密会使旧码失效。',
          'Shown once. Store offline. Regenerating or changing your password invalidates the previous code.',
        )}
      </small>
      {code ? (
        <p className="code">{code}</p>
      ) : (
        <form
          className="flow compact"
          onSubmit={(e) => {
            const form = e.currentTarget
            const data = values(e)
            run(async () => {
              const r = await api('security/recovery', data)
              form.reset()
              setCode(r.code)
            })
          }}
        >
          <label>
            {t('当前密码', 'Current password')}
            <input type="password" name="password" autoComplete="current-password" required />
          </label>
          <button type="submit" className="outline">
            {t('生成新的恢复码', 'Generate a new code')}
          </button>
        </form>
      )}
    </details>
  )
}
export function Account() {
  const { t, run, home } = useApp(),
    { me, sandbox, githubEnabled, install } = home
  async function verify() {
    if (!window.ethereum)
      throw Error(t('请安装支持以太坊的钱包', 'An Ethereum wallet extension is required'))
    const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' })
    const { message } = await api('challenge', {})
    const hex = Array.from(new TextEncoder().encode(message), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    const signature = await window.ethereum.request({
      method: 'personal_sign',
      params: ['0x' + hex, address],
    })
    await api('wallet', { signature, address })
  }
  return (
    <Page title={t('账户设置', 'Account settings')}>
      <div className="flow">
        <Person user={me} size={42} />
        {me.registered && <Recovery />}
        {me.registered && (
          <details>
            <summary>{t('修改密码', 'Change password')}</summary>
            <form
              className="flow"
              onSubmit={(e) => {
                const form = e.currentTarget,
                  f = values(e)
                run(
                  async () => {
                    await api('security/password', f)
                    form.reset()
                  },
                  t('密码已更新，其他设备已退出', 'Password updated. Other sessions ended.'),
                )
              }}
            >
              <label>
                {t('原密码', 'Current password')}
                <input type="password" name="old" autoComplete="current-password" required />
              </label>
              <label>
                {t('新密码（至少 10 个字符）', 'New password (10+ characters)')}
                <input
                  type="password"
                  name="next"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={128}
                />
              </label>
              <button className="primary" type="submit">
                {t('保存', 'Save')}
              </button>
            </form>
          </details>
        )}
        <button
          className="outline"
          onClick={() =>
            run(() => api('security/sessions', {}), t('其他设备已退出', 'Other sessions signed out'))
          }
        >
          {t('退出其他设备', 'Sign out other sessions')}
        </button>
        {home.demo && me.name.startsWith('Mika_') && (
          <div className="hint">
            {t(
              '这是临时体验账户。退出后无法找回，退出后可注册独立账号。',
              'Temporary session. Sign out to register. You cannot return to this account.',
            )}
          </div>
        )}
        <Preferences />
        <hr />
        {!me.registered && me.login && (
          <form
            className="row"
            onSubmit={(e) => {
              const data = values(e)
              run(() => api('security/set-password', data))
            }}
          >
            <input
              type="password"
              name="next"
              placeholder={t('设置密码后可解绑 GitHub', 'Set a password to disconnect GitHub')}
              required
              minLength={10}
            />
            <button>{t('保存密码', 'Set password')}</button>
          </form>
        )}
        <h3 className="row">
          <Git />
          GitHub {me.login && ' · @' + me.login}
        </h3>
        {githubEnabled ? (
          <>
            <small>
              {t(
                '通过 GitHub App 选择授权仓库。令牌过期后请重新关联。',
                'Choose repositories in the GitHub App. Reconnect when access expires.',
              )}
            </small>
            <div className="wrap">
              {install && <External url={install}>{t('选择仓库', 'Select repositories')}</External>}
              <GithubLogin>
                {me.login ? t('重新授权', 'Reconnect') : t('关联 GitHub', 'Connect GitHub')}
              </GithubLogin>
              {me.login && me.registered && (
                <button className="danger" onClick={() => run(() => api('unlink', {}))}>
                  {t('解除关联', 'Disconnect')}
                </button>
              )}
            </div>
          </>
        ) : (
          <small>
            {t(
              '此环境未配置 GitHub App，可使用普通项目链接。',
              'GitHub App is not configured. Project links are available.',
            )}
          </small>
        )}
        {home.escrow && (
          <>
            <hr />
            <h3 className="row">
              <Wallet size={18} />
              {t('收款与退款钱包', 'Payout and refund wallet')}
            </h3>
            {sandbox ? (
              <small>
                {t(
                  '当前环境仅模拟收付款。账户使用独立的模拟钱包。',
                  'This sandbox uses simulated funds and wallets.',
                )}
              </small>
            ) : (
              <>
                <small>
                  {t(
                    '仅限 ETH-USDT 测试网。发布或提交后，修改钱包不会影响已有记录。',
                    'Test ETH-USDT only. Changes apply to future requests and submissions.',
                  )}
                </small>
                <button className="outline" onClick={() => run(verify)}>
                  {t('签名验证钱包', 'Verify with signature')}
                </button>
              </>
            )}
            <span className="code">{me.wallet}</span>
          </>
        )}
      </div>
    </Page>
  )
}
export function Profile({ id }) {
  const { t } = useApp(),
    { data: d, error } = useData('users/' + encodeURIComponent(id))
  useAddress('user/' + id, d?.user.name)
  return (
    <Page title={t('贡献记录', 'Contributions')}>
      {d ? (
        <div className="flow">
          <div className="row">
            <Avatar user={d.user} size={48} />
            <h2>{d.user.name}</h2>
            <MessageLink user={d.user} />
            {d.user.login && (
              <External url={'https://github.com/' + d.user.login}>
                <Git />
                {d.user.login}
              </External>
            )}
          </div>
          <p>{d.bio}</p>
          {d.tools && <small>{d.tools}</small>}
          <Links items={d.links} />
          <div className="numbers">
            <span>
              <b>{d.credit}</b>
              {t('信用分', 'Credit')}
            </span>
            <span>
              <b>{d.count}</b>
              {t('份成果', 'submitted')}
            </span>
            <span>
              <b>{d.accepted}</b>
              {t('次采纳', 'accepted')}
            </span>
          </div>
          <Trust d={d} />
          {d.results.map((r, i) => (
            <a key={i} className="entry" href={r.private ? '/post/' + r.id : '/work/' + r.result}>
              <b>{r.title}</b>
              <p>{r.excerpt}</p>
              <div className="row">
                <When at={r.created} />
                {!!r.accepted && <span className="ok">{t('已采纳', 'Accepted')}</span>}
                {!!r.awarded && <Reward p={r} />}
              </div>
            </a>
          ))}
        </div>
      ) : (
        <Status error={error} />
      )}
    </Page>
  )
}
export function Help() {
  const { t, home } = useApp()
  return (
    <Page title={t('如何运作', 'How it works')}>
      <div className="flow">
        <h2>{t('人人都可以发起和参与协作', 'Anyone can post or contribute')}</h2>
        <ol className="guide">
          <li>
            {t(
              '发帖说明问题和想要的成果。选择公开发布，或创建私有需求并邀请成员。',
              'Describe the problem and desired outcome. Publish openly or invite members to a private request.',
            )}
          </li>
          <li>
            {t(
              '点击参与协作，或直接提交。使用自己的 AI 工具，自由讨论和分工。一个需求可以有多种方案。',
              'Join or submit directly. Use your own tools, coordinate in the thread and explore different solutions.',
            )}
          </li>
          <li>
            {t(
              '采纳多份成果后仍可继续协作。可为多份已采纳成果分别指定奖励，采纳不自动合并 PR。',
              'Accept multiple results and keep collaborating. Assign a bounty separately to accepted results. Pull requests are never auto-merged.',
            )}
          </li>
        </ol>
        <div className="hint">
          {t(
            '免费协作没有金钱奖励。自主交易由双方自行结算。平台担保仅供测试，争议会暂停结算，等待人工核对。',
            'Volunteer work is unpaid. Direct payments are arranged independently. Escrow is test-only. Disputes pause settlement for review.',
          )}
        </div>
        {home.demo && (
          <small>
            {t(
              '当前为演示环境，包含示例用户和需求。可在两个浏览器会话中分别发布和提交。',
              'Demo includes sample members and requests. Use two browser sessions to try both roles.',
            )}
          </small>
        )}
      </div>
    </Page>
  )
}
function External({ url, children }) {
  if (!/^https:\/\//i.test(url || '')) return null
  return (
    <a className="link" href={url} target="_blank" rel="noreferrer">
      {children || new URL(url).hostname}
      <ExternalLink size={14} />
    </a>
  )
}
function TranslateWork({ p, e }) {
  const { home, t, en, auth, run } = useApp()
  const [translated, set] = useState()
  if (!home.ai || p.private || e.redacted) return null
  const lang = en ? 'en' : 'zh'
  if (translated?.body === e.body && translated.lang === lang)
    return (
      <div className="hint">
        <p>{translated.text}</p>
        <button onClick={() => set(null)}>{t('收起译文', 'Hide translation')}</button>
      </div>
    )
  return (
    <button
      className="link"
      onClick={() =>
        auth() &&
        run(async () => {
          const result = await api('posts/' + p.id + '/translate', { event: e.id, lang })
          set({ ...result, body: e.body, lang })
        })
      }
    >
      {t('翻译成果', 'Translate work')}
    </button>
  )
}
function Resources({ p, e }) {
  const item = e || p
  return (
    <>
      {(item.links || [item.link]).filter(Boolean).map((url) => (
        <External key={url} url={url} />
      ))}
      {p.files
        .filter((f) => f.event === (e?.id ?? null))
        .map((f) => (
          <React.Fragment key={f.id}>
            {!!f.preview && (
              <Picture
                file={f}
                original={
                  e?.kind === 'submit'
                    ? p.files.find((source) => source.event === null && source.preview)
                    : null
                }
              />
            )}
            <a className="link" href={'/api/files/' + f.id}>
              <Paperclip size={15} />
              {f.name}
            </a>
          </React.Fragment>
        ))}
    </>
  )
}
const ledgerStates = {
  creating: ['创建中', 'Creating'],
  waiting: ['等待入金', 'Awaiting funds'],
  partial: ['部分到账', 'Partial'],
  held: ['暂停结算', 'On hold'],
  funded: ['已托管', 'Funded'],
  paid: ['已支付', 'Paid'],
  refunded: ['已退款', 'Refunded'],
  cancelled: ['已取消', 'Cancelled'],
  sending: ['结算中，待核对', 'Settlement pending'],
  review: ['需人工核对', 'Needs review'],
  offline: ['支付服务不可用', 'Payment offline'],
}
function Ledger({ p, act, owner }) {
  const { t, home, run } = useApp(),
    o = p.order
  const canHold =
    o?.state === 'funded' &&
    (owner || p.events.some((e) => e.kind === 'submit' && e.user.id === home.me?.id))
  return (
    <div className="hint flow compact">
      <ol className="steps">
        {[
          ['注资', 'Fund'],
          ['采纳成果', 'Accept'],
          ['分配释放', 'Release'],
        ].map(([zh, en], i) => (
          <li
            key={zh}
            className={
              [
                o && ['funded', 'sending', 'paid', 'held'].includes(o.state),
                p.recognized > 0,
                o?.state === 'paid',
              ][i]
                ? 'complete'
                : ''
            }
          >
            {i + 1} · {t(zh, en)}
          </li>
        ))}
      </ol>
      <b className="row">
        {o?.state === 'funded' && <ShieldCheck size={17} />}
        {home.sandbox
          ? t('模拟担保 · 无真实资金', 'Sandbox escrow · simulated')
          : t('SHKeeper 测试网', 'SHKeeper testnet')}{' '}
        · {o ? t(...ledgerStates[o.state]) : t('未注资', 'Unfunded')}
      </b>
      {owner && (!o || o.state === 'creating') && (
        <button className="outline small" onClick={() => run(() => act('invoice'))}>
          {t('创建测试订单', 'Create test invoice')}
        </button>
      )}
      {owner &&
        o?.state === 'waiting' &&
        (home.sandbox ? (
          <button className="subtle small" onClick={() => run(() => act('simulate'))}>
            {t('模拟入金', 'Simulate deposit')}
          </button>
        ) : (
          <div className="code">
            {o.amount} ETH-USDT · {o.address}
          </div>
        ))}
      {canHold && (
        <Confirm
          className="danger"
          question={t('暂停后需人工核对，确认发起争议？', 'Pause settlement for manual review?')}
          onConfirm={() => run(() => act('hold'))}
        >
          {t('发起争议并暂停结算', 'Dispute and pause')}
        </Confirm>
      )}
      {owner && !home.sandbox && o?.state === 'sending' && (
        <button onClick={() => run(() => act('reconcile'))}>{t('核对付款状态', 'Reconcile')}</button>
      )}
      {o && (
        <details>
          <summary>{t('订单账本', 'Order ledger')}</summary>
          {o.id && (
            <p>
              #{o.id}
              <br />
              {t('退款地址', 'Refund')} · {o.refund}
            </p>
          )}
          {o.entries.map((e, i) => (
            <p key={i}>
              {new Date(e.at).toLocaleString()} · {t(...ledgerStates[e.state])}
            </p>
          ))}
          {o.payouts?.map((x) => (
            <p key={x.event || 'refund'}>
              {x.event ? '#' + x.event : t('退款', 'Refund')} · {dollars(x.cents)} ·{' '}
              {x.confirmed ? t('已确认', 'Confirmed') : t('待确认', 'Pending')}
              {x.tx && <span> · TX {x.tx}</span>}
            </p>
          ))}
          {!o.payouts?.length && o.tx && <p>TX · {o.tx}</p>}
        </details>
      )}
      {owner && p.pending && (
        <button className="outline" onClick={() => run(() => act('retry'))}>
          {t('恢复原结算请求', 'Resume original decision')}
        </button>
      )}
    </div>
  )
}
function AI({ act }) {
  const { home, t, en, run, auth } = useApp(),
    [result, set] = useState('')
  return home.ai ? (
    <details>
      <summary>
        <Sparkles size={14} /> {t('AI 协作助手', 'AI assistant')}
      </summary>
      <div className="flow compact">
        <small>
          {t(
            '按需发送公开文本至模型服务，结果仅供参考。',
            'Sends public text on request. Suggestions only.',
          )}
        </small>
        <div className="wrap">
          {[
            ['translate', '翻译', 'Translate'],
            ['plan', '拆解与分工', 'Plan'],
            ['review', '审查成果', 'Review'],
          ].map(([action, zh, eng]) => (
            <button
              className="outline small"
              key={action}
              onClick={() => auth() && run(async () => set((await act('assist', { action, en })).value))}
            >
              {t(zh, eng)}
            </button>
          ))}
        </div>
        <p>{result}</p>
      </div>
    </details>
  ) : null
}
export function Detail({ id, selected, derived }) {
  const { t, home, refresh, notice } = useApp()
  const [live, update] = useState(0)
  const { data: p, error } = useData('posts/' + encodeURIComponent(id), live)
  useEffect(() => {
    if (!p) return
    const events = new EventSource('/api/posts/' + id + '/stream')
    let timer
    const changed = () => {
      clearTimeout(timer)
      timer = setTimeout(() => update((n) => n + 1), 90)
    }
    events.addEventListener('notice', notice)
    events.addEventListener('dm', notice)
    events.addEventListener('read', notice)
    events.addEventListener('ready', changed)
    events.addEventListener('change', changed)
    events.addEventListener('revoked', () => {
      events.close()
      refresh()
    })
    events.onerror = () => {
      if (events.readyState === EventSource.CLOSED) refresh()
    }
    return () => {
      events.close()
      clearTimeout(timer)
    }
  }, [id, !!p, home.me?.id])
  useAddress(p && !p.private ? (selected ? 'work/' + selected : 'post/' + id) : null, p?.title)
  return (
    <Page
      title={
        (selected ? t('贡献成果', 'Contribution') : t('需求详情', 'Request')) + ' #' + (selected || id)
      }
      wide
    >
      {p ? <Thread p={p} selected={selected} derived={derived} /> : <Status error={error} />}
    </Page>
  )
}
function Thread({ p, selected, derived }) {
  const { t, en, auth, home, run, resume } = useApp()
  const lang = en ? 'en' : 'zh'
  const translation = p.insights[lang]
  useEffect(() => {
    if (
      home.me &&
      home.ai &&
      !p.private &&
      !selected &&
      !translation &&
      en === /[\u4e00-\u9fff]/.test(p.title)
    )
      api('posts/' + p.id + '/translate', { en }).catch(() => {})
  }, [lang, p.id])
  const act = (a, data = {}) => api('posts/' + p.id + '/' + a, data)
  const owner = p.owner.id === home.me?.id,
    joined = p.people.some((u) => u.id === home.me?.id)
  const active = p.state === 'open' && !p.pending
  const [fork, setFork] = useState('')
  const [drafts] = useState(() => ({
    submit: threadDraft(home.me?.id, p.id, selected, 'submit'),
    comment: threadDraft(home.me?.id, p.id, selected, 'comment'),
  }))
  function initialTarget(kind) {
    const target = resume?.kind === kind ? resume.target : drafts[kind].target
    return p.events.some((e) => e.id === target && !e.redacted) ? target : null
  }
  const [base, setBase] = useState(() => initialTarget('submit'))
  const [reply, setReply] = useState(() => initialTarget('comment'))
  const [writing, write] = useState(resume?.kind === 'submit')
  const [invitation, link] = useState('')
  const byId = new Map(p.events.map((e) => [e.id, e]))
  const comments = p.events.filter((e) => e.kind === 'comment' && !e.redacted)
  const results = p.events.filter((e) => e.kind === 'submit' && !e.redacted)
  const references = new Map()
  const works = new Set(results.map((x) => x.id))
  for (const e of comments)
    references.set(e.id, works.has(e.replyTo) ? e.replyTo : references.get(e.replyTo))
  function jump(id) {
    const node = document.getElementById('event-' + id)
    if (!node) return
    node.scrollIntoView({ block: 'center' })
    node.focus({ preventScroll: true })
  }
  useEffect(() => {
    const event = Number(new URLSearchParams(location.search).get('event'))
    if (event) jump(event)
  }, [p.id])
  function respond(e) {
    setReply(e.id)
    document.querySelector('.delivery.comment textarea')?.focus()
  }
  function invite(e) {
    const form = e.currentTarget,
      v = values(e)
    run(async () => {
      await act('invite', v)
      form.reset()
    })
  }
  const messages = results.toReversed()
  const multiple = messages.filter((e) => e.recognized && !e.redacted).length > 1
  const payouts = new Map(p.awards.map((x) => [x.id, x.cents]))
  if (selected) messages.sort((a, b) => Number(b.id === selected) - Number(a.id === selected))
  return (
    <div className="flow">
      <div className="row meta">
        <Person user={p.owner} />
        <MessageLink user={p.owner} post={p.id} />
        <When at={p.created} />
        <State p={p} />
        <Reward p={p} />
        <span className="end">
          <CopyText
            text={
              p.private
                ? location.origin + '/post/' + p.id
                : location.origin + '/' + lang + '/' + (selected ? 'work/' + selected : 'post/' + p.id)
            }
          >
            {t('复制链接', 'Copy URL')}
          </CopyText>
        </span>
        <Save p={p} label={selected ? t('收藏原需求', 'Save request') : undefined} />
        <Report act={act} />
      </div>
      {selected ? (
        <a className="link" href={'/post/' + p.id}>
          ↗ {p.title}
        </a>
      ) : (
        <>
          <h2>{p.title}</h2>
          {p.updated && <small>{t('已编辑', 'Edited')}</small>}
          {p.body !== p.title && (
            <Markdown
              body={p.body.startsWith(p.title + '\n') ? p.body.slice(p.title.length + 1) : p.body}
            />
          )}
          <div className="wrap">
            <CopyAI p={p} />
            <Edit p={p} act={act} />
          </div>
        </>
      )}
      {translation && !selected && (
        <details open className="hint">
          <summary>{t('AI 译文', 'AI translation')}</summary>
          <p>{translation}</p>
        </details>
      )}
      {!selected && (
        <div className="wrap tags">
          {p.tags.map((s) => (
            <a href={'/explore?tag=' + encodeURIComponent(s)} className="tag" key={s}>
              #{s}
            </a>
          ))}
          <Resources p={p} />
        </div>
      )}
      {!selected && p.project && (
        <div className="wrap github-bar">
          <Git />
          <External url={'https://github.com/' + p.repo}>{p.repo}</External>
          <small>
            {[p.project.language, '★ ' + p.project.stars, p.project.default_branch, p.prs + ' PR']
              .filter(Boolean)
              .join(' · ')}
          </small>
          {p.project.demo ? (
            <small>{t('模拟仓库', 'Simulated repository')}</small>
          ) : fork ? (
            <External url={fork}>Fork</External>
          ) : (
            <button
              className="outline small"
              onClick={() => auth() && run(async () => setFork((await act('fork')).url))}
            >
              <GitFork size={16} />
              Fork
            </button>
          )}
          <CopyAI p={p} />
        </div>
      )}
      {!selected && p.price > 0 && (
        <div className="hint flow compact">
          <b>
            {t('悬赏条件', 'Reward criteria')} · {p.currency === 'CNY' ? '¥' : '$'}
            {p.price}
          </b>
          <p>{p.terms}</p>
          {p.accepted ? (
            <Assignments p={p} />
          ) : (
            <span>
              {p.state === 'cancelled'
                ? t('已取消', 'Cancelled')
                : t(
                    '采纳不转账。发布者可一次性奖励一份或多份已采纳成果。',
                    'Acceptance does not pay. The owner assigns the full bounty to accepted results.',
                  )}
            </span>
          )}
          {p.mode === 'escrow' && !p.accepted && !home.sandbox && !home.me?.wallet && (
            <a href="/account">
              {t(
                '请先验证收款钱包再提交，否则该份成果不能获奖。',
                'Verify a wallet before submitting to be eligible.',
              )}
            </a>
          )}
        </div>
      )}
      {owner && !selected && active && !!p.price && !p.accepted && <AwardPlan p={p} act={act} />}
      {!selected && p.mode === 'direct' && (
        <small>
          {t(
            '自主交易 · 双方自行结算，平台不托管资金。',
            'Direct payment · arrange settlement independently.',
          )}
        </small>
      )}
      {!selected && p.mode === 'escrow' && <Ledger p={p} owner={owner} act={act} />}
      {!!p.private && (
        <div className="flow compact hint">
          <b>{t('私有成员', 'Private members')}</b>
          <div className="wrap">
            {p.members.map((u) => (
              <span className="row" key={u.id}>
                <Person user={u} size={24} />
                {owner && (
                  <Confirm className="danger" onConfirm={() => run(() => act('remove', { id: u.id }))}>
                    {t('移除', 'Remove')}
                  </Confirm>
                )}
              </span>
            ))}
          </div>
          {owner && active && (
            <>
              <Confirm
                onConfirm={() =>
                  run(async () => link(location.origin + (await act('invite-link')).path))
                }
              >
                {t('生成或重置邀请链接', 'Create or rotate invitation')}
              </Confirm>
              {invitation && (
                <div className="wrap">
                  <code>{invitation}</code>
                  <CopyText text={invitation}>{t('复制邀请', 'Copy invite')}</CopyText>
                </div>
              )}
              <form onSubmit={invite} className="row nowrap">
                <input required name="name" placeholder={t('输入用户名', 'Username')} />
                <button className="outline">{t('邀请', 'Invite')}</button>
              </form>
            </>
          )}
        </div>
      )}
      {!p.private && !selected && (
        <>
          {p.insights.related && (
            <a className="link" href={'/post/' + p.insights.related}>
              {t('相关需求', 'Related request')} #{p.insights.related}
            </a>
          )}
          {Object.entries(p.insights)
            .filter(([k]) => ['summary', 'review', 'dispute'].includes(k))
            .map(([k, v]) => (
              <details key={k} className="hint">
                <summary>
                  AI · {t({ summary: '讨论摘要', review: '成果分析', dispute: '争议参考' }[k], k)}
                </summary>
                <p>{v}</p>
              </details>
            ))}
          <AI act={act} />
        </>
      )}
      {!selected && !!p.people.length && (
        <div className="wrap">
          <small>
            {p.people.length}
            {t(' 人参与', ' joined')}
          </small>
          {p.people.map((u) => (
            <Person only key={u.id} size={26} user={u} />
          ))}
        </div>
      )}
      <div className="row division">
        <h3>
          {selected ? t('成果详情', 'Work') : t('交付成果', 'Deliveries') + ' · ' + messages.length}
        </h3>
        {active && !owner && (
          <>
            {joined ? (
              <small className="end ok">{t('已参与', 'Joined')}</small>
            ) : (
              <button className="link end" onClick={() => auth() && run(() => act('join'))}>
                {t('参与协作', 'Join')}
              </button>
            )}
            <button className="primary small" onClick={() => write(!writing)}>
              {writing ? t('收起', 'Collapse') : t('提交成果', 'Submit work')}
            </button>
          </>
        )}
      </div>
      {active && !owner && (
        <Compose
          p={p}
          sub
          show={writing}
          local={drafts.submit}
          target={base}
          clear={(keep) => {
            setBase(null)
            if (!keep) write(false)
          }}
        />
      )}
      {messages
        .filter((e) => !selected || e.id === selected)
        .map((e) => (
          <div
            tabIndex={-1}
            id={'event-' + e.id}
            className={'entry flow compact ' + (e.recognized ? 'accepted' : '')}
            key={e.id}
          >
            <div className="row meta">
              <Person user={e.user} />
              <MessageLink user={e.user} post={p.id} />
              <When at={e.created} />
              {e.kind === 'submit' && (
                <b className="on">
                  {e.stage === 'step' ? t('阶段成果', 'Milestone') : t('成果', 'Result')} #{e.id}
                </b>
              )}
              {!!e.recognized && (
                <b className="row end ok">
                  <Check size={16} />
                  {t('已采纳', 'Accepted')}
                </b>
              )}
            </div>
            {!!e.parent && (
              <a className="link" href={p.private ? '/post/' + p.id : '/work/' + e.parent}>
                {t('基于成果', 'Based on')} #{e.parent} · {byId.get(e.parent)?.user.name}
              </a>
            )}
            {e.art && <img className="workArt" src={'/' + e.art + '.svg'} alt="" />}
            <Markdown body={e.body} />
            {e.updated && <small>{t('已编辑', 'Edited')}</small>}
            <Edit p={p} e={e} act={act} />
            <TranslateWork p={p} e={e} />
            {!!e.recognized && p.mode !== 'escrow' && (owner || home.me?.id === e.user.id) && (
              <div className="wrap">
                {e.contact && <small>{e.contact}</small>}
                <Links items={e.tipLinks} />
                {e.received ? (
                  <small>{t('已确认收到致谢', 'Thanks acknowledged')}</small>
                ) : e.thanked ? (
                  owner ? (
                    <small>{t('已致谢', 'Thanked')}</small>
                  ) : (
                    <Confirm onConfirm={() => run(() => act('receive', { id: e.id }))}>
                      {t('确认收到', 'Confirm receipt')}
                    </Confirm>
                  )
                ) : (
                  owner && (
                    <Confirm onConfirm={() => run(() => act('thank', { id: e.id }))}>
                      {t('确认已致谢', 'Confirm thanks')}
                    </Confirm>
                  )
                )}
              </div>
            )}
            {e.knowledge && (
              <details className="hint">
                <summary>{t('方法与提示词', 'Methods and prompts')}</summary>
                {['method', 'prompt', 'lessons', 'tools'].map(
                  (k, i) =>
                    e.knowledge[k] && (
                      <div key={k}>
                        <b>
                          {t(
                            ['工作方法', '提示词', '经验', '工具'][i],
                            ['Method', 'Prompt', 'Lessons', 'Tools'][i],
                          )}
                        </b>
                        <p>{k === 'tools' ? e.knowledge[k].join(' · ') : e.knowledge[k]}</p>
                      </div>
                    ),
                )}
              </details>
            )}
            {e.sources
              ?.filter((source) => source.id !== e.parent)
              .map((source) => (
                <a
                  key={source.id}
                  className="link"
                  href={p.private && source.post === p.id ? '/post/' + p.id : '/work/' + source.id}
                >
                  {t('引用成果', 'Source')} #{source.id}
                </a>
              ))}
            <div className="wrap">
              {e.kind === 'submit' && !e.redacted && (
                <>
                  {!p.private && !selected && (
                    <a className="link" href={'/work/' + e.id}>
                      {t('独立页面', 'Permalink')} ↗
                    </a>
                  )}
                  <CopyAI p={p} base={e} />
                  {active && (
                    <button className="link" onClick={() => respond(e)}>
                      {t('回复', 'Reply')}
                    </button>
                  )}
                  {active && !owner && (
                    <button
                      className="link"
                      onClick={() => {
                        setBase(e.id)
                        write(true)
                      }}
                    >
                      {t('接着完善', 'Build on this')}
                    </button>
                  )}
                  {payouts.has(e.id) && (
                    <b className="ok">
                      {t('获奖', 'Awarded')} {dollars(payouts.get(e.id), p.currency)}
                    </b>
                  )}
                </>
              )}
              <Report act={act} id={e.id} />
            </div>
            <div className="wrap">
              <Resources p={p} e={e} />
            </div>
            {e.pr && <Pull p={p} e={e} act={act} />}
            {e.kind === 'submit' &&
              owner &&
              !selected &&
              active &&
              !e.redacted &&
              (!e.recognized ? (
                <button
                  className="primary small end"
                  onClick={() =>
                    run(
                      () => act('accept', { id: e.id }),
                      t('已采纳，可继续协作', 'Accepted. Work can continue.'),
                    )
                  }
                >
                  {t('采纳成果', 'Accept result')}
                </button>
              ) : (
                !multiple &&
                !selected &&
                !!p.price &&
                !p.accepted && (
                  <Confirm
                    className="primary small end"
                    disabled={p.mode === 'escrow' && p.order?.state !== 'funded'}
                    question={
                      t('确认最终分配给 ', 'Confirm final payment to ') +
                      e.user.name +
                      (p.currency === 'CNY' ? ' · ¥' : ' · $') +
                      p.price
                    }
                    onConfirm={() => run(() => act('award', { id: e.id }))}
                  >
                    {t('指定悬赏', 'Assign bounty')} {p.currency === 'CNY' ? '¥' : '$'}
                    {p.price}
                  </Confirm>
                )
              ))}
          </div>
        ))}
      {!!derived?.length && (
        <div className="wrap">
          {t('继续完善了这份成果', 'Built on this work')}
          {derived.map((d) => (
            <a key={d.id} className="link" href={'/work/' + d.id}>
              #{d.id}
            </a>
          ))}
        </div>
      )}
      <section className="discussion flow">
        <h3 className="division">{t('讨论', 'Discussion')}</h3>
        {comments
          .filter((e) => !selected || references.get(e.id) === selected)
          .map((e) => {
            const target = byId.get(e.replyTo)
            return (
              <div tabIndex={-1} id={'event-' + e.id} className="message flow compact" key={e.id}>
                <div className="row meta">
                  <Person user={e.user} />
                  <MessageLink user={e.user} post={p.id} />
                  <When at={e.created} />
                  {e.updated && <small>{t('已编辑', 'Edited')}</small>}
                  {active && (
                    <button className="link end" onClick={() => respond(e)}>
                      {t('回复', 'Reply')}
                    </button>
                  )}
                  <Report id={e.id} act={act} />
                </div>
                {target && (
                  <button type="button" className="reference" onClick={() => jump(target.id)}>
                    #{target.id} · {target.user.name} · {target.body.slice(0, 150)}
                  </button>
                )}
                <Markdown body={e.body} />
                <div className="wrap">
                  <Resources p={p} e={e} />
                </div>
                <Edit p={p} e={e} act={act} />
              </div>
            )
          })}
        {active && (
          <Compose
            p={p}
            local={drafts.comment}
            review={selected && (!reply || reply === selected)}
            target={reply || selected}
            clear={() => setReply(null)}
          />
        )}
      </section>
      <details>
        <summary>{t('协作时间线', 'Activity log')}</summary>
        {p.events.map((e) => (
          <div className="row muted" key={e.id}>
            <Person user={e.user} size={21} />
            {t(...(eventsText[e.kind] || ['协作动态', 'Activity']))}
            <When at={e.created} />
          </div>
        ))}
      </details>
      {!selected &&
        owner &&
        active &&
        (p.mode !== 'escrow' || (!!p.accepted && p.order?.state === 'paid')) && (
          <Confirm
            className="outline end"
            question={t('结束后将不再接收提交。', 'Stop accepting submissions?')}
            onConfirm={() => run(() => act('close'))}
          >
            {t('结束协作', 'Close request')}
          </Confirm>
        )}
      {!selected && owner && active && !!p.price && !p.accepted && (
        <Confirm
          className="danger end"
          question={t('确认取消需求？已托管资金将退回退款钱包。', 'Cancel and refund escrow?')}
          onConfirm={() => run(() => act('cancel'))}
        >
          {t('取消需求', 'Cancel request')}
        </Confirm>
      )}
    </div>
  )
}
