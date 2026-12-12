import { Report, Trust } from './community'
import { useEffect } from 'react'
function useAddress(path, title) {
  const { en } = useApp()
  useEffect(() => {
    if (path && title) {
      history.replaceState(null, '', '/' + (en ? 'en' : 'zh') + '/' + path)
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
  LockKeyhole,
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
} from './common'
function values(e) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
async function readFile(input) {
  if (!input?.name) return
  if (!input.size || input.size > 2097152) throw Error('1 B – 2 MB')
  const reader = new FileReader()
  return new Promise((resolve, reject) => {
    reader.onload = () => resolve({ name: input.name, data: reader.result.split(',')[1] })
    reader.onerror = () => reject(Error('File error'))
    reader.readAsDataURL(input)
  })
}
function Extras({ repo, create = false }) {
  const { t, home } = useApp()
  return (
    <details>
      <summary>
        {t('附件、外部链接', 'Attachments & links')}
        {create ? ' / GitHub' : repo ? ' / PR' : ''}
      </summary>
      <div className="flow compact">
        <label>
          {t('附件（最多 2 MB）', 'Attachment (2 MB max)')}
          <input name="file" type="file" />
        </label>
        <label>
          {t('项目或文件链接', 'Project or file link')}
          <input name="link" type="url" pattern="https://.*" placeholder="https://" maxLength={800} />
        </label>
        {create &&
          (home.me.login ? (
            <label>
              GitHub
              <input name="repo" placeholder="owner/repo" />
            </label>
          ) : (
            <div className="hint">
              {t(
                '在账户设置中关联 GitHub 后，可绑定仓库。',
                'Connect GitHub in account settings to attach a repository.',
              )}
            </div>
          ))}
        {repo && (
          <label>
            {t('本仓库的 PR 编号', 'Pull request number')}
            <input name="pr" type="number" min={1} placeholder="42" />
          </label>
        )}
      </div>
    </details>
  )
}
export function NewPost() {
  const { t, home, run, go } = useApp()
  const [mode, choose] = useState('free'),
    [priv, change] = useState(false)
  const submit = (e) => {
    const f = values(e)
    run(async () => {
      const p = await api('posts', {
        ...f,
        private: priv,
        tags: f.tags
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean),
        price: Number(f.price || 0),
        file: await readFile(f.file),
      })
      go('post/' + p.id)
    })
  }
  return (
    <Dialog title={t('发布需求', 'Post a request')}>
      <form className="flow" onSubmit={submit}>
        <label>
          {t('需求标题', 'Title')}
          <input
            autoFocus
            required
            name="title"
            minLength={2}
            maxLength={120}
            placeholder={t('你想解决什么问题？', 'What do you need help with?')}
          />
        </label>
        <label>
          {t('需求描述', 'Description')}
          <textarea
            required
            name="body"
            minLength={2}
            maxLength={8000}
            rows={4}
            placeholder={t(
              '描述背景、期望成果和验收方式…',
              'Describe the context, deliverable and acceptance criteria…',
            )}
          />
        </label>
        <details>
          <summary>{t('添加标签', 'Add tags')}</summary>
          <label>
            <input
              name="tags"
              placeholder={t('用逗号分隔，最多 6 个', 'Up to 6 comma-separated tags')}
            />
          </label>
        </details>
        <Extras create />
        <div className={mode === 'free' ? '' : 'pair'}>
          <label>
            {t('协作方式', 'Payment')}
            <select name="mode" value={mode} onChange={(e) => choose(e.target.value)}>
              <option value="free">{t('免费协作', 'Volunteer')}</option>
              <option value="direct">{t('自主交易', 'Direct payment')}</option>
              <option value="escrow">{t('平台担保（测试）', 'Escrow (test)')}</option>
            </select>
          </label>
          {mode !== 'free' && (
            <label>
              {t('悬赏金额（美元）', 'Bounty (USD)')}
              <input name="price" required min={1} max={100000} type="number" placeholder="100" />
            </label>
          )}
        </div>
        {mode !== 'free' && (
          <label>
            {t('悬赏条件', 'Reward criteria')}
            <textarea
              name="terms"
              required
              rows={2}
              maxLength={500}
              placeholder={t(
                '哪一份成果可以获得全部悬赏？',
                'What qualifies one result for the full bounty?',
              )}
            />
            <small>
              {t('可采纳多份，只给其中一份全部悬赏。', 'Accept many, award the full bounty to one.')}
            </small>
          </label>
        )}
        {mode === 'direct' && (
          <small>
            {t(
              '双方自行约定支付，平台仅记录采纳与约定金额。',
              'Arrange payment directly. We record acceptance and the agreed amount.',
            )}
          </small>
        )}
        {mode === 'escrow' && (
          <div className="hint">
            {home.sandbox ? (
              t(
                '沙盒模拟担保，不涉及真实资金。发布后请点击模拟入金。',
                'Sandbox only. Simulate funding after posting.',
              )
            ) : home.me.wallet ? (
              t('测试网退款钱包将锁定为 ', 'Test refund address ') + home.me.wallet
            ) : (
              <a href="#account">{t('先验证退款钱包', 'Verify a refund wallet first')}</a>
            )}
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={priv} onChange={(e) => change(e.target.checked)} />
          <LockKeyhole size={16} />
          {t('私有需求，仅邀请成员可见', 'Private, invited members only')}
        </label>
        {priv && (
          <small>
            {t(
              '发布后可通过用户名邀请。外部链接需在原平台设置权限。',
              'Invite by username after posting. Protect external links at the source.',
            )}
          </small>
        )}
        {!priv && (home.ai || home.decision) && (
          <small>
            {t(
              '公开文本可能由 AI 自动分类、翻译或总结。私有需求不调用远程模型。',
              'Public text may be classified, translated or summarized automatically. Private requests are excluded.',
            )}
          </small>
        )}
        <button className="primary" type="submit">
          <Plus size={18} />
          {t('发布需求', 'Post request')}
        </button>
      </form>
    </Dialog>
  )
}
export function Login() {
  const { t, run, close, home } = useApp(),
    [signup, set] = useState(false)
  function login(action, data) {
    run(async () => {
      await api('auth/' + action, data)
      if (location.hash !== '#new') close()
    })
  }
  return (
    <Dialog title={signup ? t('创建账户', 'Create account') : t('登录 OwQ', 'Sign in to OwQ')}>
      <form className="flow" onSubmit={(e) => login(signup ? 'register' : 'login', values(e))}>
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
            minLength={10}
            maxLength={128}
            required
            placeholder={t('至少 10 个字符', 'At least 10 characters')}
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
        {home.demo && (
          <button type="button" onClick={() => login('demo', {})}>
            {t('使用临时体验账户', 'Use a temporary demo account')}
          </button>
        )}
      </form>
    </Dialog>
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
    <Dialog title={t('账户设置', 'Account settings')}>
      <div className="flow">
        <Person user={me} size={42} />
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
        <hr />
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
              <button
                className="outline small"
                onClick={() =>
                  run(async () => {
                    location.assign((await api('github', {})).url)
                  })
                }
              >
                {me.login ? t('重新授权', 'Reconnect') : t('关联 GitHub', 'Connect GitHub')}
              </button>
              {me.login && (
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
      </div>
    </Dialog>
  )
}
export function Profile({ id }) {
  const { t } = useApp(),
    { data: d, error } = useData('users/' + encodeURIComponent(id))
  useAddress('user/' + id, d?.user.name)
  return (
    <Dialog title={t('贡献记录', 'Contributions')}>
      {d ? (
        <div className="flow">
          <div className="row">
            <Avatar user={d.user} size={48} />
            <h2>{d.user.name}</h2>
            {d.user.login && (
              <External url={'https://github.com/' + d.user.login}>
                <Git />
                {d.user.login}
              </External>
            )}
          </div>
          <div className="numbers">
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
            <a key={i} className="entry" href={r.private ? '#post/' + r.id : '#work/' + r.result}>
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
    </Dialog>
  )
}
export function Help() {
  const { t, home } = useApp()
  return (
    <Dialog title={t('如何运作', 'How it works')}>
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
              '采纳多份成果后仍可继续协作。悬赏单独指定给一份已采纳成果，采纳不自动合并 PR。',
              'Accept multiple results and keep collaborating. Assign a bounty separately to one accepted result. Pull requests are never auto-merged.',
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
    </Dialog>
  )
}
function External({ url, children }) {
  return (
    <a className="link" href={url} target="_blank" rel="noreferrer">
      {children || new URL(url).hostname}
      <ExternalLink size={14} />
    </a>
  )
}
function Resources({ p, e }) {
  const url = e ? e.link : p.link
  return (
    <>
      {url && <External url={url} />}{' '}
      {p.files
        .filter((f) => f.event === (e?.id ?? null))
        .map((f) => (
          <a className="link" key={f.id} href={'/api/files/' + f.id}>
            <Paperclip size={15} />
            {f.name}
          </a>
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
      <b className="row">
        <ShieldCheck size={17} />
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
        <button
          className="danger"
          onClick={() =>
            confirm(t('暂停后需人工核对，确认发起争议？', 'Pause settlement for manual review?')) &&
            run(() => act('hold'))
          }
        >
          {t('发起争议并暂停结算', 'Dispute and pause')}
        </button>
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
          {o.tx && <p>TX · {o.tx}</p>}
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
function Compose({ p, act, owner, joined, base, setBase }) {
  const { t, run, auth } = useApp()
  const [sub, mode] = useState(false)
  useEffect(() => {
    if (base) {
      mode(true)
      document.querySelector('dialog form.box')?.scrollIntoView({ block: 'center' })
    }
  }, [base])
  function submit(e) {
    const form = e.currentTarget,
      f = values(e)
    if (!auth()) return
    run(
      async () => {
        await act(sub ? 'submit' : 'comment', {
          ...f,
          pr: f.pr ? Number(f.pr) : undefined,
          parent: sub && base ? base : undefined,
          file: await readFile(f.file),
        })
        form.reset()
        mode(false)
        setBase(null)
      },
      sub ? t('成果已提交', 'Submitted') : t('已发送', 'Sent'),
    )
  }
  return (
    <form className="flow compact box" onSubmit={submit}>
      <div className="row">
        <button type="button" className={!sub ? 'on' : ''} onClick={() => mode(false)}>
          {t('参与讨论', 'Discuss')}
        </button>
        {!owner && (
          <>
            <button
              type="button"
              className={sub ? 'on' : ''}
              onClick={() => {
                if (auth()) mode(true)
              }}
            >
              {t('提交成果', 'Submit work')}
            </button>
            {joined ? (
              <small className="end ok">{t('已参与', 'Joined')}</small>
            ) : (
              <button
                type="button"
                className="subtle small end"
                onClick={() =>
                  auth() && run(() => act('join'), t('已加入我的协作', 'Added to workspace'))
                }
              >
                <Plus size={15} />
                {t('参与协作', 'Join')}
              </button>
            )}
          </>
        )}
      </div>
      {sub && (
        <div className="flow compact">
          <label>
            {t('成果类型', 'Type')}
            <select name="stage">
              <option value="solution">{t('完整方案', 'Solution')}</option>
              <option value="step">{t('阶段成果', 'Milestone')}</option>
            </select>
          </label>
          {base && (
            <button type="button" className="subtle" onClick={() => setBase(null)}>
              {t('基于成果', 'Based on')} #{base} ×
            </button>
          )}
        </div>
      )}
      <textarea
        key={String(sub)}
        name="body"
        placeholder={
          sub
            ? t('描述你的实际成果和验证方式…', 'Describe your work and how to verify it…')
            : t('提出问题，分享思路或协调分工…', 'Ask a question or share an idea…')
        }
        required
        rows={sub ? 4 : 2}
        maxLength={8000}
      />
      <Extras repo={sub && p.repo} />
      <button className="primary small end" type="submit">
        <Send size={15} />
        {sub ? t('确认提交', 'Submit result') : t('发送', 'Send')}
      </button>
    </form>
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
export function Detail({ id, selected }) {
  const { t } = useApp(),
    { data: p, error } = useData('posts/' + encodeURIComponent(id))
  useAddress(p && !p.private ? (selected ? 'work/' + selected : 'post/' + id) : null, p?.title)
  return (
    <Dialog
      title={
        (selected ? t('贡献成果', 'Contribution') : t('需求详情', 'Request')) + ' #' + (selected || id)
      }
      wide
    >
      {p ? <Thread p={p} selected={selected} /> : <Status error={error} />}
    </Dialog>
  )
}
function Thread({ p, selected }) {
  const { t, en, auth, home, run, notify } = useApp()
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
  const [base, setBase] = useState(null)
  function invite(e) {
    const form = e.currentTarget,
      v = values(e)
    run(async () => {
      await act('invite', v)
      form.reset()
    })
  }
  const messages = p.events.filter((e) => ['submit', 'comment'].includes(e.kind)).reverse()
  const recipient = p.events.find((e) => e.id === p.accepted)
  if (selected) messages.sort((a, b) => Number(b.id === selected) - Number(a.id === selected))
  return (
    <div className="flow">
      <div className="row meta">
        <Person user={p.owner} />
        <When at={p.created} />
        <State p={p} />
        <Reward p={p} />
        <button
          className="ico end"
          title={t('复制链接', 'Copy URL')}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.href)
              notify(t('链接已复制', 'Copied'))
            } catch {
              prompt(t('复制链接', 'Copy URL'), location.href)
            }
          }}
        >
          <Share2 size={17} />
        </button>
        <Save p={p} />
        <Report act={act} />
      </div>
      {selected ? (
        <a className="link" href={'#post/' + p.id}>
          ↗ {p.title}
        </a>
      ) : (
        <>
          <h2>{p.title}</h2>
          <p>{p.body}</p>
        </>
      )}
      {translation && !selected && (
        <details open className="hint">
          <summary>{t('AI 译文', 'AI translation')}</summary>
          <p>{translation}</p>
        </details>
      )}
      <div className="wrap tags">
        {p.tags.map((s) => (
          <span key={s} className="tag">
            {s}
          </span>
        ))}
        <Resources p={p} />
      </div>
      {p.project && (
        <div className="row box">
          <Git />
          <External url={'https://github.com/' + p.repo}>{p.repo}</External>
          {p.project.language} ★ {p.project.stars}
          {fork ? (
            <External url={fork}>Fork</External>
          ) : (
            <button
              className="outline small end"
              onClick={() =>
                auth() &&
                confirm('Fork ' + p.repo + '?') &&
                run(async () => setFork((await act('fork')).url))
              }
            >
              <GitFork size={16} />
              Fork
            </button>
          )}
        </div>
      )}
      {!selected && p.price > 0 && (
        <div className="hint flow compact">
          <b>
            {t('悬赏条件', 'Reward criteria')} · ${p.price}
          </b>
          <p>{p.terms}</p>
          {recipient ? (
            <div className="row">
              {t('悬赏归属', 'Assigned to')}
              <Person user={recipient.user} /> #{recipient.id}
            </div>
          ) : (
            <span>
              {p.state === 'cancelled'
                ? t('已取消', 'Cancelled')
                : t(
                    '采纳不转账。发布者单独指定一份已采纳成果获得全部悬赏。',
                    'Acceptance does not pay. The owner assigns the full bounty to one accepted result.',
                  )}
            </span>
          )}
          {p.mode === 'escrow' && !recipient && !home.me?.wallet && (
            <a href="#account">
              {t(
                '请先验证收款钱包再提交，否则该份成果不能获奖。',
                'Verify a wallet before submitting to be eligible.',
              )}
            </a>
          )}
        </div>
      )}
      {p.mode === 'direct' && (
        <small>
          {t(
            '自主交易 · 双方自行结算，平台不托管资金。',
            'Direct payment · arrange settlement independently.',
          )}
        </small>
      )}
      {p.mode === 'escrow' && <Ledger p={p} owner={owner} act={act} />}
      {!!p.private && (
        <div className="flow compact hint">
          <b>{t('私有成员', 'Private members')}</b>
          <div className="wrap">
            {p.members.map((u) => (
              <span className="row" key={u.id}>
                <Person user={u} size={24} />
                {owner && (
                  <button
                    className="danger"
                    onClick={() =>
                      confirm(t('确认移除此成员？', 'Remove this member?')) &&
                      run(() => act('remove', { id: u.id }))
                    }
                  >
                    {t('移除', 'Remove')}
                  </button>
                )}
              </span>
            ))}
          </div>
          {owner && (
            <form onSubmit={invite} className="row nowrap">
              <input required name="name" placeholder={t('输入用户名', 'Username')} />
              <button className="outline">{t('邀请', 'Invite')}</button>
            </form>
          )}
        </div>
      )}
      {!p.private && !selected && (
        <>
          {p.insights.related && (
            <a className="link" href={'#post/' + p.insights.related}>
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
      {!!p.people.length && (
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
      {active && !selected && (
        <Compose p={p} act={act} owner={owner} joined={joined} base={base} setBase={setBase} />
      )}
      <h3>
        {selected
          ? t('成果详情', 'Work')
          : t('讨论与成果', 'Discussion & results') + ' · ' + messages.length}
      </h3>
      {messages
        .filter((e) => !selected || e.id === selected)
        .map((e) => (
          <div className={'entry flow compact ' + (e.recognized ? 'accepted' : '')} key={e.id}>
            <div className="row meta">
              <Person user={e.user} />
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
              <a className="link" href={p.private ? '#post/' + p.id : '#work/' + e.parent}>
                {t('基于成果', 'Based on')} #{e.parent} ·{' '}
                {p.events.find((x) => x.id === e.parent)?.user.name}
              </a>
            )}
            {p.files
              .filter((f) => f.event === e.id && f.preview)
              .map((f) => (
                <img key={f.id} className="workArt" src={'/api/preview/' + f.id} alt={f.name} />
              ))}
            {e.art && <img className="workArt" src={'/' + e.art + '.svg'} alt="" />}
            <p>{e.body}</p>
            <div className="wrap">
              {e.kind === 'submit' && !e.redacted && (
                <>
                  {!p.private && !selected && (
                    <a className="link" href={'#work/' + e.id}>
                      {t('独立页面', 'Permalink')} ↗
                    </a>
                  )}
                  {active && !owner && !selected && (
                    <button className="link" onClick={() => auth() && setBase(e.id)}>
                      {t('接着完善', 'Build on this')}
                    </button>
                  )}
                  {p.accepted === e.id && (
                    <b className="ok">
                      {t('获奖', 'Awarded')} ${p.price}
                    </b>
                  )}
                </>
              )}
              <Report act={act} id={e.id} />
            </div>
            <div className="wrap">
              <Resources p={p} e={e} />
            </div>
            {e.pr && (
              <div className="wrap hint">
                <GitPullRequest size={16} />
                <External url={'https://github.com/' + p.repo + '/pull/' + e.pr.number}>
                  #{e.pr.number}
                </External>
                {e.pr.state} · CI {e.pr.ci} · {e.pr.sha.slice(0, 7)} <When at={e.pr.at} />
                <button className="link" onClick={() => auth() && run(() => act('sync', { id: e.id }))}>
                  <RefreshCw size={15} />
                  {t('同步', 'Sync')}
                </button>
              </div>
            )}
            {e.kind === 'submit' &&
              owner &&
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
                !!p.price &&
                !p.accepted && (
                  <button
                    className="primary small end"
                    disabled={p.mode === 'escrow' && p.order?.state !== 'funded'}
                    onClick={() =>
                      confirm(
                        t('确认将全部悬赏指定给 ', 'Assign the entire reward to ') +
                          e.user.name +
                          ' · $' +
                          p.price +
                          '?',
                      ) && run(() => act('award', { id: e.id }))
                    }
                  >
                    {t('指定悬赏', 'Assign bounty')} ${p.price}
                  </button>
                )
              ))}
          </div>
        ))}
      <details>
        <summary>{t('协作时间线', 'Activity log')}</summary>
        {p.events.map((e) => (
          <div className="row muted" key={e.id}>
            <Person user={e.user} size={21} />
            {t(...eventsText[e.kind])}
            <When at={e.created} />
          </div>
        ))}
      </details>
      {owner && active && (!p.price || !!p.accepted) && (
        <button
          className="outline end"
          onClick={() =>
            confirm(t('结束后将不再接收提交。', 'Stop accepting submissions?')) &&
            run(() => act('close'))
          }
        >
          {t('结束协作', 'Close request')}
        </button>
      )}
      {owner && active && !!p.price && !p.accepted && (
        <button
          className="danger end"
          onClick={() =>
            confirm(
              t(
                '确认取消需求？已托管资金将退回指定的退款钱包。',
                'Cancel? Escrow will return to the specified refund wallet.',
              ),
            ) && run(() => act('cancel'))
          }
        >
          {t('取消需求', 'Cancel request')}
        </button>
      )}
    </div>
  )
}
