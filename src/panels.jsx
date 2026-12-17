import { Fluid } from './fluid'
import { MessageLink } from './common'
import { Links } from './links'
import { Decisions } from './approval'
import { Ledger, Guide as Help } from './credits'
import { Thread } from './delivery'
export { Help }

import { GithubLogin, Preferences } from './session'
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
import { ExternalLink } from 'lucide-react'
import { api, useApp, useData, Dialog, Person, Avatar, When, Git, Status, Page } from './common'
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
            <input name="name" autoFocus required autoComplete="username" maxLength={30} />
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
          <Fluid type="submit" className="primary">
            {t('重设密码', 'Reset password')}
          </Fluid>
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
        <GithubLogin action={action} done={done || close}>
          {signup ? t('使用 GitHub 注册', 'Sign up with GitHub') : undefined}
        </GithubLogin>
        <label>
          {t('用户名', 'Username')}
          <input
            name="name"
            autoFocus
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
        <Fluid className="primary" type="submit">
          {signup ? t('注册', 'Register') : t('登录', 'Sign in')}
        </Fluid>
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
    { me, githubEnabled, install } = home
  return (
    <Page title={t('账户设置', 'Account settings')}>
      <div className="flow settings">
        <div className="row identity">
          <Person user={me} size={46} />
          <a className="link" href={'/user/' + me.id}>
            {t('我的求助与帮助记录', 'My requests and solutions')}
          </a>
        </div>
        <Decisions />
        <Ledger />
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
              <Fluid className="primary" type="submit">
                {t('保存', 'Save')}
              </Fluid>
            </form>
          </details>
        )}
        <button
          className="outline account-action"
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
        <div className="flow profile-sheet">
          <div className="row profile-head">
            <Avatar user={d.user} size={52} />
            <div className="profile-meta">
              <div className="wrap">
                <h2>{d.user.name}</h2>
                <span className={'role-badge' + (d.reviewer ? ' reviewer' : '')}>
                  {d.reviewer ? t('评审者', 'Reviewer') : t('普通用户', 'Member')}
                </span>
              </div>
              <div className="wrap">
                <MessageLink user={d.user} />
                {d.user.login && (
                  <External url={'https://github.com/' + d.user.login}>
                    <Git />
                    {d.user.login}
                  </External>
                )}
              </div>
            </div>
          </div>
          {d.bio && <p className="profile-bio">{d.bio}</p>}
          {d.tools && <small className="profile-tools">{d.tools}</small>}
          <Links items={d.links} />
          <div className="numbers">
            <div>
              <small>{t('声誉值', 'Reputation')}</small>
              <strong>{d.reputation}</strong>
            </div>
            <div>
              <small>{t('份成果', 'Submitted')}</small>
              <strong>{d.count}</strong>
            </div>
            <div>
              <small>{t('次采纳', 'Accepted')}</small>
              <strong>{d.accepted}</strong>
            </div>
          </div>
          {d.balance != null && <Ledger />}
          <h3>{t('发布的求助', 'Requests')}</h3>
          {d.published.length ? (
            d.published.map((p) => (
              <Fluid as="a" effect="card" className="entry" key={p.id} href={'/post/' + p.id}>
                <div className="row">
                  <strong>{p.title}</strong>
                  <span className="end">
                    <When at={p.created} />
                  </span>
                </div>
              </Fluid>
            ))
          ) : (
            <small className="muted-empty">{t('暂未发布求助', 'No requests yet')}</small>
          )}
          <h3>{t('帮助记录', 'Contributions')}</h3>
          {d.results.length ? (
            d.results.map((r, i) => (
              <Fluid
                as="a"
                effect="card"
                key={i}
                className="entry"
                href={r.private ? '/post/' + r.id : '/work/' + r.result}
              >
                <b>{r.title}</b>
                <p>{r.excerpt}</p>
                <div className="row">
                  <When at={r.created} />
                  {!!r.accepted && <span className="ok end">{t('已采纳', 'Accepted')}</span>}
                </div>
              </Fluid>
            ))
          ) : (
            <small className="muted-empty">{t('暂无帮助记录', 'No contributions yet')}</small>
          )}
        </div>
      ) : (
        <Status error={error} />
      )}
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
      {p ? <Thread key={p.id} p={p} selected={selected} derived={derived} /> : <Status error={error} />}
    </Page>
  )
}
