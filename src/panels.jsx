import { visibleStream } from './visible-stream'
import { OwQ } from './face'
import { Fluid } from './fluid'
import { MessageLink, invalidateLists } from './common'
import { Links } from './links'
import { Decisions } from './approval'
import { Ledger, Guide as Help } from './credits'
import { Thread } from './delivery'
import { ReportUser } from './community'
export { Help }

import { LoginOptions, Preferences } from './session'
import { useEffect } from 'react'
function useAddress(path, title) {
  const { lang } = useApp()
  useEffect(() => {
    if (path && title) {
      document.title = title + ' · OwQ'
      return () => {
        document.title = 'OwQ'
      }
    }
  }, [path, title, lang])
}
import React, { useState, useRef } from 'react'
import { ExternalLink } from 'lucide-react'
import { api, useApp, useData, Dialog, Person, Avatar, When, Git, Status, Page } from './common'
function values(e) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
export function Login({ dismiss, done, action, admin = false }) {
  const { t, run, close } = useApp()
  const [recover, reset] = useState(false)
  if (!admin)
    return (
      <Dialog
        onClose={dismiss}
        focusInput={false}
        title={
          <span className="signin-title">
            <OwQ expression="idle" />
            {t('登录', 'Sign in')}
          </span>
        }
      >
        <LoginOptions action={action} done={done || close} />
      </Dialog>
    )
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
              '需要此前保存的恢复码。重设后所有设备将退出，所有第三方账号需重新绑定。',
              'Use a previously saved recovery code. All sessions will end and all third-party accounts will need reconnecting.',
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
  return (
    <Dialog
      onClose={dismiss}
      focusInput={!matchMedia('(pointer: coarse)').matches}
      title={t('管理员登录', 'Administrator sign in')}
    >
      <form
        className="flow"
        onSubmit={(e) => {
          const data = values(e)
          if (!data.code) delete data.code
          run(async () => {
            await api('auth/admin', data)
            done?.()
          })
        }}
      >
        <label>
          {t('用户名', 'Username')}
          <input
            name="name"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={2}
            maxLength={30}
            autoComplete="username"
          />
        </label>
        <label>
          {t('密码', 'Password')}
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            minLength={8}
            maxLength={128}
            required
          />
        </label>
        <label>
          {t('验证码', 'Authenticator code')}
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder={t('已开两步验证时填写 6 位数字', '6 digits, if two-step is on')}
          />
        </label>
        <Fluid className="primary" type="submit">
          {t('登录', 'Sign in')}
        </Fluid>
        <button type="button" onClick={() => reset(true)}>
          {t('使用恢复码找回账户', 'Use a recovery code')}
        </button>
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
export function Username({ first = false }) {
  const {
    home: { me },
    refresh,
    t,
    notify,
  } = useApp()
  const [name, setName] = useState(me.name)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async (value) => {
    if (saving) return
    setSaving(true)
    try {
      const result = await api('profile/name', { name: value })
      setName(result.name)
      refresh()
      if (!first) notify(t('设置已保存', 'Saved'))
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }
  const form = (
    <form
      className="flow username-form"
      onSubmit={(e) => {
        e.preventDefault()
        save(name)
      }}
    >
      <label>
        {t('用户名', 'Username')}
        <input
          value={name}
          required
          name="name"
          autoComplete="nickname"
          autoCapitalize="none"
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
      </label>
      <small>
        {t('2–30 个字母、数字、中文、下划线或短横线', '2–30 letters, numbers, underscores or hyphens')}
      </small>
      {!first && me.registered && (
        <small>{t('改名后请用新用户名登录', 'Sign in with the new username after the change')}</small>
      )}
      {error && <small role="alert">{error}</small>}
      <button
        className="primary"
        type="submit"
        disabled={saving || !name.trim() || (!first && name.trim() === me.name)}
      >
        {first ? t('确认', 'Confirm') : t('保存修改', 'Save')}
      </button>
    </form>
  )
  return first ? (
    <Dialog
      title={t('设置用户名', 'Choose your username')}
      onClose={() => save(me.name)}
      focusInput={false}
    >
      <div className="name-photo">
        <Avatar size={56} user={me} />
      </div>
      {form}
    </Dialog>
  ) : (
    <details>
      <summary>{t('修改用户名', 'Change username')}</summary>
      {form}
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
          <a className="link" href="/agent">
            {t('我的 AI 助手', 'My AI helpers')}
          </a>
        </div>
        <Username key={me.id} />
        <Decisions />
        <Ledger />
        {me.admin && me.registered && <Recovery />}
        {me.admin && me.registered && (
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
        {me.admin && !me.registered && !!me.accounts?.length && (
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
              placeholder={t('设置备用登录密码', 'Set a backup password')}
              required
              minLength={10}
            />
            <button>{t('保存密码', 'Set password')}</button>
          </form>
        )}
        <LoginOptions binding />
        {githubEnabled && install && (
          <External url={install}>{t('选择 GitHub 仓库', 'Select GitHub repositories')}</External>
        )}
      </div>
    </Page>
  )
}
// Bio text with plain https links made clickable.
function Bio({ text }) {
  const parts = text.split(/(https:\/\/[^\s<>"'）)]+)/g)
  return (
    <p className="profile-bio">
      {parts.map((part, i) =>
        i % 2 ? (
          <a key={i} className="link" href={part} target="_blank" rel="noreferrer nofollow">
            {part.replace(/^https:\/\//, '')}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  )
}
// The owner edits the two things a profile has: the picture and the bio.
function EditProfile({ d, done }) {
  const { t, run, refresh } = useApp()
  const [bio, setBio] = useState(d.bio || '')
  return (
    <form
      className="flow compact profile-edit"
      onSubmit={(e) => {
        e.preventDefault()
        run(
          async () => {
            await api('settings', { bio })
            done()
          },
          t('已保存', 'Saved'),
        )
      }}
    >
      <div className="wrap">
        <label className="outline small upload-avatar">
          {t('上传头像', 'Upload picture')}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file)
                run(
                  async () => {
                    await api('settings/avatar', {}, [file])
                    refresh()
                    done()
                  },
                  t('头像已更新', 'Picture updated'),
                )
            }}
          />
        </label>
        {d.user.photo?.startsWith('/api/preview/') && (
          <button
            type="button"
            className="link"
            onClick={() =>
              run(
                async () => {
                  await api('settings/avatar', { remove: true })
                  refresh()
                  done()
                },
                t('已移除', 'Removed'),
              )
            }
          >
            {t('移除头像', 'Remove picture')}
          </button>
        )}
      </div>
      <label>
        {t('简介（可以写链接）', 'Bio (links allowed)')}
        <textarea rows={3} maxLength={400} value={bio} onChange={(e) => setBio(e.target.value)} />
      </label>
      <div className="wrap">
        <button className="primary small">{t('保存', 'Save')}</button>
        <button type="button" className="link" onClick={done}>
          {t('取消', 'Cancel')}
        </button>
      </div>
    </form>
  )
}
export function Profile({ id }) {
  const { t, home } = useApp()
  const [tab, setTab] = useState('requests')
  const [offset, setOffset] = useState(0)
  const [editing, edit] = useState(false)
  const [version, bump] = useState(0)
  const { data: d, error } = useData(
    'users/' + encodeURIComponent(id) + '?tab=' + tab + '&offset=' + offset,
    version,
  )
  useAddress('user/' + id, d?.user.name)
  const mine = home.me?.id === Number(id)
  const picked = useRef(false)
  const pick = (next) => {
    picked.current = true
    setTab(next)
    setOffset(0)
  }
  // Open on results for someone who has only helped, so the page is not empty.
  useEffect(() => {
    if (!picked.current && d?.tab === 'requests' && !d.counts.requests && d.counts.works) {
      picked.current = true
      setTab('works')
    }
  }, [d])
  return (
    <Page title={t('个人主页', 'Profile')}>
      {d ? (
        <div className="flow profile-sheet">
          <section className="profile-card">
            <div className="profile-banner" aria-hidden="true" />
            {!mine && (
              <div className="profile-corner">
                <ReportUser user={d.user} />
              </div>
            )}
            <Avatar user={d.user} size={96} />
            <h2>{d.user.name}</h2>
            {d.bio ? (
              <Bio text={d.bio} />
            ) : (
              mine && !editing && <p className="profile-bio muted">{t('还没写简介', 'No bio yet')}</p>
            )}
            {mine &&
              (editing ? (
                <EditProfile
                  d={d}
                  done={() => {
                    edit(false)
                    bump((n) => n + 1)
                  }}
                />
              ) : (
                <button type="button" className="link" onClick={() => edit(true)}>
                  {t('编辑头像和简介', 'Edit picture and bio')}
                </button>
              ))}
            <dl className="profile-stats">
              {[
                ['rep', t('声誉', 'Reputation'), Math.round(d.reputation)],
                ['points', t('积分', 'Points'), d.points],
                ['accepted', t('被采纳', 'Accepted'), d.accepted],
              ].map(([key, label, value]) => (
                <div key={key} data-stat={key}>
                  <dd>{value}</dd>
                  <dt>{label}</dt>
                </div>
              ))}
            </dl>
            {!mine && <MessageLink user={d.user} />}
          </section>
          {mine && <Ledger compact />}
          <div className="tabs profile-tabs">
            {[
              ['requests', t('求助', 'Requests'), d.counts.requests],
              ['works', t('成果', 'Results'), d.counts.works],
            ].map(([key, label, n]) => (
              <button key={key} type="button" aria-pressed={tab === key} onClick={() => pick(key)}>
                {label} <small>{n}</small>
              </button>
            ))}
          </div>
          {d.tab === tab && (
            <div className="flow compact">
              {!d.items.length && (
                <small className="muted-empty">
                  {tab === 'requests'
                    ? t('暂未发布求助', 'No requests yet')
                    : t('暂无成果', 'No results yet')}
                </small>
              )}
              {d.items.map((r) =>
                tab === 'requests' ? (
                  <Fluid as="a" effect="card" className="entry" key={r.id} href={'/post/' + r.id}>
                    <div className="row">
                      <strong>{r.title}</strong>
                      <span className="end">
                        <When at={r.created} />
                      </span>
                    </div>
                  </Fluid>
                ) : (
                  <Fluid
                    as="a"
                    effect="card"
                    key={r.result}
                    className="entry"
                    href={'/work/' + r.result}
                  >
                    <b>{r.title}</b>
                    <p>{r.excerpt}</p>
                    <div className="row">
                      <When at={r.created} />
                      {!!r.accepted && <span className="ok end">{t('已采纳', 'Accepted')}</span>}
                    </div>
                  </Fluid>
                ),
              )}
              {(offset > 0 || d.more) && (
                <div className="paging row">
                  <button className="outline" disabled={!offset} onClick={() => setOffset(offset - 10)}>
                    {t('上一页', 'Previous')}
                  </button>
                  <span className="page-num">{offset / 10 + 1}</span>
                  <button className="outline" disabled={!d.more} onClick={() => setOffset(offset + 10)}>
                    {t('下一页', 'Next')}
                  </button>
                </div>
              )}
            </div>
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
    // Only skip the initial duplicate. Reconnects still reconcile missed changes.
    let initial = p.snapshot
    return visibleStream('/api/posts/' + id + '/stream', (events) => {
      let timer
      const changed = () => {
        invalidateLists()
        clearTimeout(timer)
        timer = setTimeout(() => update((n) => n + 1), 90)
      }
      events.addEventListener('notice', notice)
      events.addEventListener('dm', notice)
      events.addEventListener('read', notice)
      events.addEventListener('ready', (event) => {
        const expected = initial
        initial = null
        if (!expected || event.data !== JSON.stringify({ snapshot: expected })) changed()
      })
      events.addEventListener('change', changed)
      events.addEventListener('revoked', () => {
        events.close()
        refresh()
      })
      events.onerror = () => {
        if (events.readyState === EventSource.CLOSED) refresh()
      }
      return () => clearTimeout(timer)
    })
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
