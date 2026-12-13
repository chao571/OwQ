import React, { useState, useEffect, useRef } from 'react'
import { Wallet } from './tools'
import { X } from 'lucide-react'
import { api, useApp, useData, Status, split, Avatar, CopyButton, Confirm } from './common'
import { remember } from './oauth'
function GitHub({ done, action }) {
  const { home, t, toast } = useApp()
  const [waiting, wait] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const listener = (e) => {
      if (e.key === 'owq:oauth' && e.newValue === JSON.stringify(waiting)) {
        wait(false)
        done().catch((e) => toast(e.message))
      }
    }
    window.addEventListener('storage', listener)
    return () => window.removeEventListener('storage', listener)
  }, [waiting, done])
  if (!home.github) return null
  return (
    <button
      type="button"
      className="soft"
      onClick={async () => {
        let popup
        if (!matchMedia('(max-width: 650px), (pointer: coarse)').matches) {
          try {
            popup = window.open('about:blank', '_blank')
          } catch {
            /* Fall back to this tab. */
          }
        }
        try {
          if (popup) popup.opener = null
          const returnTo = popup ? null : location.pathname + location.search
          const result = await api('github', { returnTo })
          if (!popup) {
            await remember(result.completion, returnTo, action)
            location.assign(result.url)
            return
          }
          wait(result.completion)
          popup.location.href = result.url
        } catch (e) {
          popup?.close()
          toast(e.message)
          wait(false)
        }
      }}
    >
      {waiting
        ? t('等待 GitHub 授权…', 'Waiting for GitHub…')
        : t('使用 GitHub 继续', 'Continue with GitHub')}
    </button>
  )
}
export function Login({ close, done, action }) {
  const { t, home, toast } = useApp()
  const [mode, change] = useState('login'),
    [pending, set] = useState(false),
    [error, fail] = useState('')
  const login = mode === 'login',
    recover = mode === 'recover',
    label = login
      ? t('登录', 'Sign in')
      : recover
        ? t('重设密码', 'Reset password')
        : t('注册', 'Register')
  const form = useRef()
  useEffect(() => {
    const old = document.activeElement
    form.current.querySelector('input').focus()
    return () => old?.focus()
  }, [])
  async function submit(data, action = mode) {
    set(true)
    try {
      await api('auth/' + action, data)
      if (recover) {
        change('login')
        toast(t('密码已重设', 'Password reset'))
        fail('')
      } else await done()
    } catch (e) {
      fail(e.message)
    } finally {
      set(false)
    }
  }
  return (
    <div
      className="overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
        if (e.key === 'Tab') {
          const nodes = form.current.querySelectorAll('input,button:not(:disabled)')
          if (e.shiftKey && e.target === nodes[0]) {
            e.preventDefault()
            nodes[nodes.length - 1].focus()
          } else if (!e.shiftKey && e.target === nodes[nodes.length - 1]) {
            e.preventDefault()
            nodes[0].focus()
          }
        }
      }}
    >
      <form
        className="login stack"
        ref={form}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onSubmit={(e) => {
          e.preventDefault()
          submit(Object.fromEntries(new FormData(e.target)))
        }}
      >
        <div className="row">
          <h2>{label}</h2>
          <button type="button" className="push" aria-label={t('关闭', 'Close')} onClick={close}>
            <X size={20} />
          </button>
        </div>
        <input
          name="name"
          required
          minLength={2}
          maxLength={30}
          placeholder={t('用户名', 'Username')}
          autoComplete="username"
        />
        {recover && <input required name="code" placeholder={t('恢复码', 'Recovery code')} />}
        <input
          type="password"
          required
          name={recover ? 'next' : 'password'}
          minLength={8}
          placeholder={t('密码，至少 8 位', 'Password, at least 8 characters')}
          autoComplete={login ? 'current-password' : 'new-password'}
        />
        {error && <small className="danger">{error}</small>}
        <button disabled={pending} className="primary">
          {label}
        </button>
        <GitHub done={done} action={action} />
        {home.demo && (
          <button type="button" disabled={pending} onClick={() => submit({}, 'demo')}>
            {t('使用临时体验账号', 'Try a demo account')}
          </button>
        )}
        <div className="row wrap">
          <button
            type="button"
            onClick={() => {
              fail('')
              change(login ? 'register' : 'login')
            }}
          >
            {login ? t('没有账户？注册', 'Create account') : t('返回登录', 'Back to sign in')}
          </button>
          {login && (
            <button
              type="button"
              className="push"
              onClick={() => {
                fail('')
                change('recover')
              }}
            >
              {t('找回密码', 'Recover')}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
export function Account() {
  const { data, error } = useData('settings')
  return data ? <Settings initial={data} /> : <Status error={error} />
}
function Settings({ initial }) {
  const { t, act, toast, execute, home, busy } = useApp()
  const [d, set] = useState(initial),
    [code, show] = useState('')
  function field(key) {
    return { value: d[key], onChange: (e) => set({ ...d, [key]: e.target.value }) }
  }
  return (
    <section className="stack narrow">
      <div className="row">
        <h1>{t('账户设置', 'Settings')}</h1>
        <a href={'/user/' + d.id}>{t('主页', 'Profile')}</a>
        <button
          className="push"
          onClick={() =>
            execute(async () => {
              await api('auth/logout', {})
              location.assign('/')
            })
          }
        >
          {t('退出登录', 'Sign out')}
        </button>
      </div>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          act(async () => {
            await api('settings', { ...d, tools: split(d.tools) })
            toast(t('已保存', 'Saved'))
          })
        }}
      >
        <div className="row wrap">
          {[-1, -2, -3, -4, -5, -6].map((avatar) => (
            <button
              type="button"
              key={avatar}
              aria-label={'Avatar ' + -avatar}
              aria-pressed={avatar === d.avatar}
              onClick={() => set({ ...d, avatar })}
            >
              <Avatar user={{ ...d, avatar }} />
            </button>
          ))}
        </div>
        <label>
          {t('个人简介', 'Bio')}
          <textarea maxLength={400} {...field('bio')} />
        </label>
        <label>
          {t('擅长的 AI 工具，逗号分隔', 'AI tools, comma-separated')}
          <input {...field('tools')} />
        </label>
        <h2>{t('打赏与联系', 'Tips & contact')}</h2>
        <small>{t('公开打赏链接，最多 3 个', 'Up to 3 public tip links')}</small>
        {[0, 1, 2].map((i) => (
          <input
            key={i}
            type="url"
            placeholder="https://"
            value={d.links[i] || ''}
            onChange={(e) => {
              const links = [0, 1, 2].map((j) => d.links[j] || '')
              links[i] = e.target.value
              set({ ...d, links })
            }}
          />
        ))}
        <label>
          {t(
            '私密收款说明或联系方式，仅采纳你成果的发布者可见',
            'Private instructions, only for authors who accept your work',
          )}
          <textarea maxLength={400} {...field('contact')} />
        </label>
        <h2>{t('站外提醒', 'External notifications')}</h2>
        <label>
          {t('邮箱', 'Email')}
          <input type="email" {...field('email')} />
        </label>
        {!home.smtp && (
          <small>
            {t('本站暂未启用邮件。站内通知仍然可用。', 'Email is off. Your inbox still works.')}
          </small>
        )}
        <label>
          Webhook
          <input type="url" placeholder="https://" {...field('webhook')} />
        </label>
        <div className="row wrap">
          {[
            ['submit', t('新成果', 'New work')],
            ['comment', t('新回复', 'Replies')],
            ['accept', t('被采纳', 'Accepted')],
            ['dm', t('新私聊', 'Private messages')],
          ].map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={d.alerts.includes(key)}
                onChange={(e) =>
                  set({
                    ...d,
                    alerts: e.target.checked ? [...d.alerts, key] : d.alerts.filter((x) => x !== key),
                  })
                }
              />
              {label}
            </label>
          ))}
        </div>
        <button className="primary" disabled={busy}>
          {t('保存设置', 'Save settings')}
        </button>
      </form>
      {home.escrow === 'shkeeper-test' && (
        <section className="stack">
          <strong>{t('测试网钱包', 'Testnet wallet')}</strong>
          <Wallet />
        </section>
      )}
      {!home.github && (
        <small>
          {t(
            '当前站点未配置 GitHub App，可直接使用普通 GitHub 链接',
            'GitHub App is not configured. You can still attach GitHub links.',
          )}
        </small>
      )}
      {initial.login ? (
        <div>
          GitHub · {initial.login}{' '}
          {!!initial.hasPassword && (
            <Confirm run={() => act(() => api('unlink', {}))}>{t('解除关联', 'Unlink')}</Confirm>
          )}
        </div>
      ) : (
        <GitHub done={async () => location.reload()} />
      )}
      <details>
        <summary>{t('高级 · 账户安全', 'Advanced · Security')}</summary>
        <div className="stack">
          {!!initial.hasPassword && (
            <>
              <form
                className="fields"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = e.target
                  act(async () => {
                    await api('security/password', Object.fromEntries(new FormData(form)))
                    form.reset()
                    show('')
                    toast(t('已修改', 'Updated'))
                  })
                }}
              >
                <input
                  required
                  name="old"
                  type="password"
                  placeholder={t('当前密码', 'Current password')}
                  autoComplete="current-password"
                />
                <input
                  required
                  minLength={8}
                  name="next"
                  type="password"
                  placeholder={t('新密码', 'New password')}
                  autoComplete="new-password"
                />
                <button>{t('修改密码', 'Change password')}</button>
              </form>
              <form
                className="fields"
                onSubmit={(e) => {
                  e.preventDefault()
                  const password = e.target.password.value
                  act(async () => show((await api('security/recovery', { password })).code))
                }}
              >
                <input
                  required
                  name="password"
                  type="password"
                  placeholder={t('当前密码', 'Password')}
                  autoComplete="current-password"
                />
                <button>{t('生成新的单次恢复码', 'New one-time recovery code')}</button>
              </form>
              {code && (
                <div>
                  <code>{code}</code>
                  <CopyButton value={code} />
                </div>
              )}
            </>
          )}
          <Confirm
            run={() =>
              act(async () => {
                await api('security/sessions', {})
                toast(t('已退出其他设备', 'Other sessions ended'))
              })
            }
          >
            {t('退出其他设备', 'Sign out other devices')}
          </Confirm>
        </div>
      </details>
    </section>
  )
}
