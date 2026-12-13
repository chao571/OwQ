import React, { useContext, createContext, useEffect, useRef, useState } from 'react'
import { X, Coins, HeartHandshake, Bookmark, UserRound, LockKeyhole, ShieldCheck } from 'lucide-react'
export const Context = createContext()
export const useApp = () => useContext(Context)
export async function api(path, body, files = [], key, signal) {
  const init = { headers: {}, signal }
  if (body !== undefined) {
    init.method = 'POST'
    init.headers['X-OWQ'] = '1'
    if (key) init.headers['Idempotency-Key'] = key
    if (files.length) {
      init.body = new FormData()
      init.body.set('payload', JSON.stringify(body))
      files.forEach((f) => init.body.append('files', f))
    } else {
      init.headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(body)
    }
  }
  const r = await fetch('/api/' + path, init)
  const data = await r.json().catch(() => ({ error: 'Unavailable / 服务暂不可用' }))
  if (!r.ok) throw Error(data.error || 'Error')
  return data
}
export function useData(path, version = 0) {
  const { revision } = useApp()
  const [result, set] = useState({})
  useEffect(() => {
    let valid = true
    if (!path) return
    const controller = new AbortController()
    api(path, undefined, [], undefined, controller.signal)
      .then((data) => valid && set({ data, path }))
      .catch((e) => valid && set({ error: e.message, path }))
    return () => {
      valid = false
      controller.abort()
    }
  }, [path, revision, version])
  return result.path === path ? result : {}
}
export function Status({ error }) {
  const { t } = useApp()
  return (
    <div className="status" role="status">
      {error || t('正在加载…', 'Loading…')}
    </div>
  )
}
export function Avatar({ user, size = 28 }) {
  return user.avatar > 0 ? (
    <img width={size} height={size} className="avatar" src={'/faces/' + user.avatar + '.jpg'} alt="" />
  ) : (
    <span
      className={'avatar letter c' + (user.avatar < 0 ? -user.avatar - 1 : user.id % 5)}
      style={{ width: size, height: size, fontSize: size * 0.46 }}
    >
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  )
}
export function Person({ user, size = 28, only = false }) {
  return (
    <a className="person" href={'/user/' + user.id} title={user.name}>
      <Avatar user={user} size={size} />
      {!only && <b>{user.name}</b>}
    </a>
  )
}
export function When({ at }) {
  const { t } = useApp(),
    n = Math.floor((Date.now() - at) / 60000)
  return (
    <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
      {n < 1
        ? t('刚刚', 'now')
        : n < 60
          ? n + t(' 分钟前', 'm ago')
          : n < 1440
            ? Math.floor(n / 60) + t(' 小时前', 'h ago')
            : Math.floor(n / 1440) + t(' 天前', 'd ago')}
    </time>
  )
}
export function Reward({ p }) {
  const { t, home } = useApp()
  if (p.state === 'cancelled') return null
  if (p.mode === 'free')
    return (
      <span className="reward free">
        <HeartHandshake size={16} />
        {t('免费协作', 'Volunteer')}
      </span>
    )
  const escrow = p.mode === 'escrow'
  const label = escrow
    ? home.sandbox
      ? t('模拟', 'Sandbox')
      : t('测试网', 'Testnet')
    : t('自主结算', 'Direct')
  if (p.awarded || (p.accepted && p.awarded === undefined)) {
    const amount = p.awarded ? p.price : p.awards?.reduce((sum, x) => sum + x.cents, 0) / 100
    return (
      <span className="reward free">
        {label} · {t('已分配', 'Assigned')}{' '}
        {amount > 0 ? (p.currency === 'CNY' ? '¥' : '$') + amount : ''}
      </span>
    )
  }
  return (
    <span className={'reward' + (escrow && p.order?.state !== 'funded' ? ' unverified' : '')}>
      {escrow && p.order?.state === 'funded' ? <ShieldCheck size={16} /> : <Coins size={16} />}
      {p.currency === 'CNY' ? '¥' : '$'}
      {p.price.toLocaleString('en-US')} · {label}
      {escrow && !('order' in p) && t(' · 见详情', ' · Details')}
    </span>
  )
}
export function State({ p }) {
  const { t } = useApp()
  return (
    <>
      {!!p.private && <LockKeyhole size={15} />}{' '}
      {p.state !== 'open' && (
        <span className="tag">
          {p.state === 'done' ? t('已结束', 'Closed') : t('已取消', 'Cancelled')}
        </span>
      )}
    </>
  )
}
export function Save({ p, label }) {
  const { t, run, auth } = useApp()
  return (
    <button
      className={'ico save ' + (p.saved ? 'active' : '')}
      title={p.saved ? t('取消收藏', 'Unsave') : label || t('收藏', 'Save')}
      aria-pressed={p.saved}
      onClick={() =>
        auth() &&
        run(
          () => api('posts/' + p.id + '/save', {}),
          p.saved ? t('已取消收藏', 'Removed') : t('已收藏', 'Saved'),
        )
      }
    >
      <Bookmark fill={p.saved ? 'currentColor' : 'none'} size={19} />
    </button>
  )
}
export function Page({ title, children }) {
  return (
    <main className="content sheet">
      <h1>{title}</h1>
      {children}
    </main>
  )
}
export function Confirm({ children, question, onConfirm, className = 'link', disabled = false }) {
  const { t, busy } = useApp()
  const [ask, set] = useState(false)
  return ask ? (
    <span className="wrap review">
      <span>{question || children}</span>
      <button
        type="button"
        className="danger"
        disabled={busy || disabled}
        onClick={() => {
          set(false)
          onConfirm()
        }}
      >
        {t('确认', 'Confirm')}
      </button>
      <button type="button" onClick={() => set(false)}>
        {t('返回', 'Back')}
      </button>
    </span>
  ) : (
    <button type="button" disabled={disabled || busy} className={className} onClick={() => set(true)}>
      {children}
    </button>
  )
}
export function Dialog({ title, children, wide = false, onClose }) {
  const ref = useRef(null),
    { close: exit, t } = useApp()
  const close = onClose || exit
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="dialogHead row">
          <strong>{title}</strong>
          <button className="ico end" aria-label={t('关闭', 'Close')} onClick={close}>
            <X size={21} />
          </button>
        </div>
        <div className="content">{children}</div>
      </div>
    </dialog>
  )
}
export const eventsText = {
  thank: ['确认已致谢', 'confirmed thanks'],
  receive: ['确认收到致谢', 'acknowledged thanks'],
  close: ['结束了协作', 'closed collaboration'],
  award: ['指定了悬赏归属', 'assigned the bounty'],
  remove: ['移除了成员', 'removed a member'],
  post: ['发布了需求', 'posted a request'],
  join: ['参与了协作', 'joined'],
  submit: ['提交了成果', 'submitted work'],
  comment: ['发表了讨论', 'commented'],
  accept: ['采纳了成果', 'accepted work'],
  cancel: ['取消了需求', 'cancelled'],
  invite: ['邀请了成员', 'invited a member'],
  hold: ['暂停了结算', 'paused settlement'],
}
export function Stream({ rows }) {
  const { t, home } = useApp()
  return (
    <div className="stream">
      {!rows.length && <div className="empty">{t('暂无动态', 'No updates yet')}</div>}
      {rows.map((e, i) => (
        <div className="event" key={i}>
          <Person user={e.user} size={32} only />
          <div>
            <div className="actor">
              <a href={'/user/' + e.user.id}>{e.user.name}</a>{' '}
              {e.mentioned
                ? t('提到了你', 'mentioned you')
                : ['accept', 'award'].includes(e.kind) && e.recipient && e.recipient === home.me?.id
                  ? e.kind === 'accept'
                    ? t('采纳了你的成果', 'accepted your work')
                    : t('为你的成果分配了悬赏', 'assigned a bounty to your work')
                  : t(...(eventsText[e.kind] || ['更新了协作', 'updated collaboration']))}
              {e.result ? ' #' + e.result : ''}
              {e.cents ? (e.currency === 'CNY' ? ' · ¥' : ' · $') + e.cents / 100 : ''}
            </div>
            <a
              className="subject"
              href={
                e.result && !e.private
                  ? '/work/' + e.result
                  : '/post/' +
                    e.post +
                    (e.kind === 'comment' || e.kind === 'submit' ? '?event=' + e.id : '')
              }
            >
              {e.title}
            </a>
            <When at={e.created} />
          </div>
        </div>
      ))}
    </div>
  )
}
export function Git({ size = 18 }) {
  return (
    <svg width={size} height={size} fill="currentColor" viewBox="0 0 24 24">
      <path d="M12 .7a11.6 11.6 0 0 0-3.66 22.61c.58.1.8-.25.8-.56v-2.17c-3.24.71-3.92-1.37-3.92-1.37-.53-1.34-1.3-1.7-1.3-1.7-1.05-.72.08-.7.08-.7 1.17.08 1.79 1.2 1.79 1.2 1.04 1.78 2.73 1.26 3.39.96.1-.76.4-1.27.74-1.56-2.59-.3-5.31-1.29-5.31-5.75 0-1.27.45-2.31 1.2-3.12-.12-.3-.52-1.48.12-3.08 0 0 .98-.31 3.2 1.19 1.86-.52 3.92-.52 5.8 0 2.22-1.5 3.2-1.19 3.2-1.19.64 1.6.24 2.78.12 3.08.75.81 1.2 1.85 1.2 3.12 0 4.47-2.72 5.45-5.32 5.74.42.36.79 1.07.79 2.16v3.19c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z" />
    </svg>
  )
}

export function RequestBody({ p }) {
  const body = p.body.trim()
  const rest =
    body.startsWith(p.title) &&
    (body.length === p.title.length ||
      /^\s/.test(body.slice(p.title.length)) ||
      /[。！？]$/.test(p.title))
      ? body.slice(p.title.length).trim()
      : body
  return rest ? <p>{rest}</p> : null
}

export function MessageLink({ user, post }) {
  const { t, home } = useApp()
  if (home.me?.id === user.id) return null
  return (
    <a className="link chat-link" href={'/messages/' + user.id + (post ? '?post=' + post : '')}>
      {t('私聊', 'Message')}
    </a>
  )
}
