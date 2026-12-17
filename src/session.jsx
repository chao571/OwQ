import React, { useEffect, useState } from 'react'
import { PlatformIcon, RemoteImage } from './platform-icon'
import { useApp, api, Avatar } from './common'
export const freshKey = () => crypto.getRandomValues(new Uint32Array(4)).join('-')
export function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}
export function store(key, draft) {
  try {
    if (draft) localStorage.setItem(key, JSON.stringify(draft))
    else localStorage.removeItem(key)
  } catch {}
}
// Session-bound handoff for a same-tab GitHub redirect, including non-JSON File objects.
function transfer(key, write) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('owq-handoff', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('pending')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction('pending', 'readwrite'),
        pending = tx.objectStore('pending')
      let found
      const scan = pending.openCursor()
      scan.onsuccess = () => {
        const cursor = scan.result
        if (!cursor) return
        if (cursor.value.until < Date.now() || (!write && cursor.key === key)) {
          if (cursor.value.until >= Date.now()) found = cursor.value.action
          cursor.delete()
        }
        cursor.continue()
      }
      if (write) pending.put({ until: Date.now() + 600000, action: write }, key)
      tx.oncomplete = () => resolve(found)
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })
}
export async function returnedAction() {
  const m = location.hash.match(/^#(?:github|google|linuxdo)-(ok|cancel|error|conflict)=([a-f0-9]{64})$/)
  if (!m) {
    if (window.indexedDB) transfer('').catch(() => {})
    return
  }
  history.replaceState(null, '', location.pathname + location.search)
  try {
    if (sessionStorage.getItem('owq-return') === m[2]) {
      sessionStorage.removeItem('owq-return')
      const action = await transfer(m[2]).catch(() => null)
      return { ...action, cancelled: m[1] !== 'ok', oauthResult: m[1] }
    } else {
      localStorage.setItem('owq-oauth', m[0])
      window.close()
    }
  } catch {
    // Storage can be unavailable in a privacy-restricted popup. Keep the app usable.
    return
  }
}
const names = { github: 'GitHub', google: 'Google', linuxdo: 'Linux DO' }
export function LoginOptions({ action, done, signup = false, binding = false }) {
  const { home, t, run } = useApp()
  const available = home.oauthProviders || []
  if (!available.length) return null
  const accounts = home.me?.accounts || []
  return (
    <div className="oauth-options">
      {binding && <h3>{t('第三方账号绑定', 'Linked accounts')}</h3>}
      {available.map((provider) => {
        const name = names[provider],
          linked = accounts.find((a) => a.provider === provider)
        const removable =
          home.me?.registered || accounts.some((a) => a !== linked && available.includes(a.provider))
        return (
          <div className="oauth-option" key={provider}>
            {binding && linked && (
              <span>
                {linked.avatar && <RemoteImage width="26" height="26" alt="" src={linked.avatar} />}{' '}
                {linked.login}
                {linked.trust_level != null ? ' · TL' + linked.trust_level : ''}
              </span>
            )}
            <ProviderLogin provider={provider} action={action} done={done}>
              {binding
                ? (linked ? t('重新授权 ', 'Reconnect ') : t('绑定 ', 'Connect ')) + name
                : signup
                  ? t('使用 {0} 注册', 'Sign up with {0}').replace('{0}', name)
                  : undefined}
            </ProviderLogin>
            {binding && linked && (
              <button
                type="button"
                className="danger"
                disabled={!removable}
                title={
                  !removable ? t('请先设置密码或绑定其他账号', 'Add a login method first') : undefined
                }
                onClick={() =>
                  run(() => api('oauth/' + provider + '/unlink', {}), t('已解绑', 'Disconnected'))
                }
              >
                {t('解绑', 'Disconnect')}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
export function ProviderLogin({ action, done, children, provider = 'github' }) {
  const name = names[provider]
  const { t, home, notify, refresh } = useApp()
  const [pending, set] = useState('')
  useEffect(() => {
    if (!pending) return
    function callback(e) {
      if (
        e.key !== 'owq-oauth' ||
        !['ok', 'cancel', 'error', 'conflict'].some(
          (status) => e.newValue === '#' + provider + '-' + status + '=' + pending,
        )
      )
        return
      set('')
      if (e.newValue.startsWith('#' + provider + '-ok')) {
        refresh()
        done?.()
      } else notify(oauthMessage(e.newValue.split('-')[1].split('=')[0], t))
    }
    addEventListener('storage', callback)
    return () => removeEventListener('storage', callback)
  }, [pending, done])
  if (!home.oauthProviders?.includes(provider)) return null
  async function start() {
    let popup
    try {
      if (!matchMedia('(max-width:650px),(pointer:coarse)').matches) {
        try {
          popup = window.open('about:blank', '_blank')
        } catch {}
      }
      if (popup) popup.opener = null
      const result = await api('oauth/' + provider, {
        returnTo: location.pathname === '/login' ? '/' : location.pathname + location.search,
        popup: !!popup,
      })
      if (popup) {
        set(result.completion)
        popup.location.replace(result.url)
      } else {
        if (action) await transfer(result.completion, action)
        sessionStorage.setItem('owq-return', result.completion)
        location.assign(result.url)
      }
    } catch (e) {
      popup?.close()
      notify(e.message)
    }
  }
  return (
    <button
      type="button"
      className="outline"
      aria-label={children === 'GitHub' ? t('使用 GitHub 登录', 'Continue with GitHub') : undefined}
      onClick={start}
    >
      <PlatformIcon name={name} />
      {pending
        ? t('等待授权…', 'Waiting…')
        : children || t('使用 {0} 登录', 'Continue with {0}').replace('{0}', name)}
    </button>
  )
}
export function oauthMessage(status, t) {
  return status === 'conflict'
    ? t('此身份已绑定其他账号', 'Account already linked')
    : status === 'cancel'
      ? t('已取消授权', 'Authorization cancelled')
      : t('授权失败，请重试', 'Authorization failed. Try again.')
}
export function Preferences() {
  const { run, t, notify } = useApp(),
    [data, set] = useState()
  useEffect(() => {
    api('settings')
      .then(set)
      .catch((e) => notify(e.message))
  }, [])
  if (!data) return null
  const { alerts, email, webhook, smtp } = data
  return (
    <form
      className="flow compact"
      onSubmit={(e) => {
        e.preventDefault()
        run(
          () =>
            api('settings', {
              email,
              webhook,
              alerts,
              avatar: data.avatar,
              bio: data.bio,
              contact: data.contact,
              tools: data.tools
                .split(/[,，]/)
                .map((x) => x.trim())
                .filter(Boolean),
              links: data.links.filter(Boolean),
            }),
          t('设置已保存', 'Saved'),
        )
      }}
    >
      <h3>{t('个人资料', 'Profile')}</h3>
      <label>
        {t('简介', 'Bio')}
        <textarea
          rows={2}
          maxLength={400}
          value={data.bio}
          onChange={(e) => set({ ...data, bio: e.target.value })}
        />
      </label>
      <label>
        {t('常用工具，用逗号分隔', 'Tools, comma separated')}
        <input value={data.tools} onChange={(e) => set({ ...data, tools: e.target.value })} />
      </label>
      <details>
        <summary>{t('头像、公开链接与联系方式', 'Avatar, public links and contact')}</summary>
        <div className="flow compact">
          <div className="wrap avatars">
            {Array.from({ length: 22 }, (_, i) => i - 6).map((avatar) => (
              <button
                type="button"
                key={avatar}
                aria-label={t('头像', 'Avatar') + ' ' + avatar}
                aria-pressed={data.avatar === avatar}
                onClick={() => set({ ...data, avatar })}
              >
                <Avatar user={{ ...data, avatar }} />
              </button>
            ))}
          </div>
          <label>
            {t('公开链接，每行一条，最多三条', 'Public links, up to three, one per line')}
            <textarea
              value={data.links.join('\n')}
              onChange={(e) => set({ ...data, links: e.target.value.split('\n') })}
            />
          </label>
          <label>
            {t('联系方式，仅向采纳你成果的发布者展示', 'Contact for hosts who accept your work')}
            <input
              maxLength={400}
              value={data.contact}
              onChange={(e) => set({ ...data, contact: e.target.value })}
            />
          </label>
        </div>
      </details>
      <h3>{t('站外提醒', 'External notifications')}</h3>
      <label>
        {t('邮箱', 'Email')}
        <input type="email" value={email} onChange={(e) => set({ ...data, email: e.target.value })} />
      </label>
      {!smtp && (
        <small>
          {t('此站未配置邮件服务，可用 Webhook。', 'Mail is unavailable. Webhooks are supported.')}
        </small>
      )}
      <label>
        Webhook
        <input
          type="url"
          placeholder="https://"
          value={webhook}
          onChange={(e) => set({ ...data, webhook: e.target.value })}
        />
      </label>
      <div className="wrap">
        {[
          ['submit', '新成果', 'Submissions'],
          ['comment', '新回复', 'Replies'],
          ['accept', '被采纳', 'Accepted'],
          ['mention', '@ 提及', 'Mentions'],
          ['dm', '私聊', 'Messages'],
        ].map(([id, zh, en]) => (
          <label className="check" key={id}>
            <input
              type="checkbox"
              checked={alerts.includes(id)}
              onChange={(e) =>
                set({
                  ...data,
                  alerts: e.target.checked ? [...alerts, id] : alerts.filter((x) => x !== id),
                })
              }
            />
            {t(zh, en)}
          </label>
        ))}
      </div>
      <button className="outline end">{t('保存设置', 'Save settings')}</button>
    </form>
  )
}
