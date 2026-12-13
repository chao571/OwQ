import React, { useEffect, useState } from 'react'
import { useApp, api, Git } from './common'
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
  const m = location.hash.match(/^#github-(ok|cancel)=([a-f0-9]{64})$/)
  if (!m) {
    if (window.indexedDB) transfer('').catch(() => {})
    return
  }
  history.replaceState(null, '', location.pathname + location.search)
  try {
    if (sessionStorage.getItem('owq-return') === m[2]) {
      sessionStorage.removeItem('owq-return')
      const action = await transfer(m[2]).catch(() => null)
      if (action) return { ...action, cancelled: m[1] === 'cancel' }
    } else {
      localStorage.setItem('owq-github', m[0])
      window.close()
    }
  } catch {
    // Storage can be unavailable in a privacy-restricted popup. Keep the app usable.
    return
  }
}
export function GithubLogin({ action, done, children }) {
  const { t, home, notify, refresh } = useApp()
  const [pending, set] = useState('')
  useEffect(() => {
    if (!pending) return
    function callback(e) {
      if (
        e.key !== 'owq-github' ||
        !['#github-ok=' + pending, '#github-cancel=' + pending].includes(e.newValue)
      )
        return
      set('')
      if (e.newValue.startsWith('#github-ok')) {
        refresh()
        done?.()
      }
    }
    addEventListener('storage', callback)
    return () => removeEventListener('storage', callback)
  }, [pending, done])
  if (!home.githubEnabled) return null
  async function start() {
    let popup
    try {
      if (!matchMedia('(max-width:650px),(pointer:coarse)').matches) {
        try {
          popup = window.open('about:blank', '_blank')
        } catch {}
      }
      if (popup) popup.opener = null
      const result = await api('github', {
        returnTo: location.pathname + location.search,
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
    <button type="button" className="outline" onClick={start}>
      <Git />
      {pending ? t('等待授权…', 'Waiting…') : children || t('使用 GitHub 登录', 'Continue with GitHub')}
    </button>
  )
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
        run(() => api('settings', { email, webhook, alerts }), t('提醒已保存', 'Saved'))
      }}
    >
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
      <button className="outline end">{t('保存提醒', 'Save notifications')}</button>
    </form>
  )
}
