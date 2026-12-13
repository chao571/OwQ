import React, { useContext, createContext, useState, useEffect } from 'react'
import { Bookmark, Check, Copy, LockKeyhole } from 'lucide-react'
export const Context = createContext()
export const useApp = () => useContext(Context)
export async function api(path, data, files = [], key) {
  const init = { headers: {} }
  if (data !== undefined) {
    init.method = 'POST'
    init.headers['X-OWQ'] = '1'
    if (key) init.headers['Idempotency-Key'] = key
    if (files.length) {
      init.body = new FormData()
      init.body.append('payload', JSON.stringify(data))
      for (const f of files) init.body.append('files', f)
    } else {
      init.headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(data)
    }
  }
  const r = await fetch('/api/' + path, init)
  const result = await r.json().catch(() => ({ error: 'Unavailable / 服务暂不可用' }))
  if (!r.ok) throw Error(result.error || 'Unavailable')
  return result
}
export function useData(path) {
  const { revision } = useApp()
  const [result, set] = useState({})
  useEffect(() => {
    let current = true
    api(path)
      .then((data) => current && set({ path, data }))
      .catch((e) => current && set({ path, error: e.message }))
    return () => {
      current = false
    }
  }, [path, revision])
  return result.path === path ? result : {}
}
export function Status({ error }) {
  const { t } = useApp()
  return <p role="status">{error || t('正在加载…', 'Loading…')}</p>
}
export function Avatar({ user }) {
  return user.avatar > 0 ? (
    <img className="avatar" src={'/faces/' + user.avatar + '.jpg'} alt="" />
  ) : (
    <span className={'avatar tone' + (user.avatar ? -user.avatar - 1 : user.id % 6)}>
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  )
}
export function MessageLink({ user, post }) {
  const { me, t } = useApp()
  if (user.id === me?.id) return null
  return (
    <a className="link message-link" href={'/messages/' + user.id + (post ? '?post=' + post : '')}>
      {t('私聊', 'Message')}
    </a>
  )
}
export function Person({ user }) {
  const { t } = useApp()
  return (
    <a className="person row" href={'/user/' + user.id}>
      <Avatar user={user} />
      {user.name}
      {user.credit != null && (
        <small className="credit">
          {t('信用', 'Credit')} {user.credit}
        </small>
      )}
    </a>
  )
}
export function When({ item }) {
  const { t, en } = useApp()
  return (
    <small>
      {new Date(item.created).toLocaleDateString(en ? 'en' : 'zh-CN', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })}
      {item.updated ? ' · ' + t('已编辑', 'Edited') : ''}
    </small>
  )
}
export function Reward({ p }) {
  const { t } = useApp()
  return (
    <>
      {!!p.private && <LockKeyhole size={15} />}{' '}
      {!!p.price && (
        <strong className="reward">
          {p.currency === 'CNY' ? '¥' : '$'}
          {p.price}
        </strong>
      )}
      {p.state !== 'open' && <small>{t('已结束', 'Closed')}</small>}
    </>
  )
}
export function Save({ p }) {
  const { t, act } = useApp()
  return (
    <button
      aria-label={t('收藏', 'Save')}
      aria-pressed={p.saved}
      onClick={() => act(() => api('posts/' + p.id + '/save', {}), { kind: 'save', post: p.id })}
    >
      <Bookmark size={18} fill={p.saved ? 'currentColor' : 'none'} />
    </button>
  )
}
export function CopyButton({ value, children }) {
  const { t, toast } = useApp()
  const [ok, set] = useState(false)
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          set(true)
          setTimeout(() => set(false), 1800)
        } catch {
          toast(t('请手动复制', 'Please copy manually'))
        }
      }}
    >
      {ok ? <Check size={15} /> : <Copy size={15} />}
      {ok ? t('已复制', 'Copied') : children || t('复制', 'Copy')}
    </button>
  )
}
export function Confirm({ children, run }) {
  const [ask, set] = useState(false)
  const { t } = useApp()
  return ask ? (
    <span className="row">
      <button
        className="danger"
        onClick={() => {
          set(false)
          run()
        }}
      >
        {t('确认', 'Confirm')} · {children}
      </button>
      <button onClick={() => set(false)}>{t('取消', 'Cancel')}</button>
    </span>
  ) : (
    <button onClick={() => set(true)}>{children}</button>
  )
}
export function External({ url, children }) {
  if (!/^https:\/\//i.test(url || '')) return null
  return (
    <a href={url} className="link" target="_blank" rel="noopener noreferrer nofollow ugc">
      {children || url} ↗
    </a>
  )
}
export function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
export function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Storage may be unavailable. */
  }
}
export function useDraft(key, initial) {
  const guest = key.replace(/:\d+$/, ':guest')
  const [value, set] = useState(() => read(key, read(guest, initial)))
  useEffect(() => {
    if (guest !== key && read(key, null) === null && read(guest, null) !== null) {
      write(key, value)
      write(guest, null)
    }
  }, [key])
  function update(changes) {
    const next = changes === null ? null : { ...value, ...changes }
    write(key, next)
    set(next ?? initial)
  }
  return [value, update]
}
export const split = (s) =>
  s
    .split(/[,，]/)
    .map((v) => v.trim())
    .filter(Boolean)

export const headline = (body) =>
  body
    .split('\n')[0]
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[#>]+\s*|[*`]/g, '')
    .trim()
