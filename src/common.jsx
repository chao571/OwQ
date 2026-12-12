import React, { useContext, createContext, useEffect, useRef, useState } from 'react'
import { X, Coins, HeartHandshake, Bookmark, UserRound, LockKeyhole, ShieldCheck } from 'lucide-react'
export const Context = createContext()
export const useApp = () => useContext(Context)
export async function api(path, body) {
  const r = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-OWQ': '1' },
          body: JSON.stringify(body),
        },
  )
  const data = await r.json().catch(() => ({ error: 'Unavailable / 服务暂不可用' }))
  if (!r.ok) throw Error(data.error || 'Error')
  return data
}
export function useData(path) {
  const { revision } = useApp()
  const [result, set] = useState({})
  useEffect(() => {
    let valid = true
    api(path)
      .then((data) => valid && set({ data, path }))
      .catch((e) => valid && set({ error: e.message, path }))
    return () => {
      valid = false
    }
  }, [path, revision])
  return result.path === path ? result : {}
}
// The same letterforms are used in the header, composer and public share cards.
export function OwQ({ expression = 'idle', gaze = 0, hero = false }) {
  return (
    <svg
      className={hero ? 'owq-face hero-face' : 'owq-face'}
      viewBox="0 0 168 72"
      role={hero ? 'img' : undefined}
      aria-label={hero ? 'OwQ' : undefined}
      aria-hidden={hero ? undefined : true}
      data-expression={expression}
    >
      <use href="/mark.svg#frame" />
      <g className="gaze" style={{ '--gaze': gaze + 'px' }}>
        <use href="/mark.svg#pupils" />
      </g>
      <path
        className="lids"
        fill="none"
        stroke="currentColor"
        strokeWidth="5.5"
        strokeLinecap="round"
        d="M19 33q9 10 18 0m94 0q9 10 18 0"
      />
    </svg>
  )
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
  return user.avatar ? (
    <img width={size} height={size} className="avatar" src={'/faces/' + user.avatar + '.jpg'} alt="" />
  ) : (
    <span
      className={'avatar letter c' + (user.id % 5)}
      style={{ width: size, height: size, fontSize: size * 0.46 }}
    >
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  )
}
export function Person({ user, size = 28, only = false }) {
  return (
    <a className="person" href={'#user/' + user.id} title={user.name}>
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
  const { t } = useApp()
  if (p.awarded === undefined && p.accepted && p.price)
    return (
      <span className="reward free">
        {t('已分配', 'Assigned')} ${p.price}
      </span>
    )
  if (p.state === 'cancelled') return null
  return p.mode === 'free' ? (
    <span className="reward free">
      <HeartHandshake size={16} />
      {t('免费协作', 'Volunteer')}
    </span>
  ) : (
    <span
      className="reward"
      title={p.mode === 'direct' ? t('自主交易', 'Direct') : t('担保测试', 'Test escrow')}
    >
      {p.mode === 'direct' ? <Coins size={16} /> : <ShieldCheck size={16} />} $
      {p.price.toLocaleString('en-US')}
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
export function Save({ p }) {
  const { t, run, auth } = useApp()
  return (
    <button
      className={'ico save ' + (p.saved ? 'active' : '')}
      title={p.saved ? t('取消收藏', 'Unsave') : t('收藏', 'Save')}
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
export function Dialog({ title, children, wide = false, onClose }) {
  const ref = useRef(null),
    { close, t } = useApp()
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
  const { t } = useApp()
  return (
    <div className="stream">
      {!rows.length && <div className="empty">{t('暂无动态', 'No updates yet')}</div>}
      {rows.map((e, i) => (
        <div className="event" key={i}>
          <Person user={e.user} size={32} only />
          <div>
            <div className="actor">
              <a href={'#user/' + e.user.id}>{e.user.name}</a> {t(...eventsText[e.kind])}
            </div>
            <a className="subject" href={'#post/' + e.post}>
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

export async function readFile(input) {
  if (!input?.name) return
  if (!input.size || input.size > 2097152) throw Error('1 B – 2 MB')
  const reader = new FileReader()
  return new Promise((resolve, reject) => {
    reader.onload = () => resolve({ name: input.name, data: reader.result.split(',')[1] })
    reader.onerror = () => reject(Error('File error'))
    reader.readAsDataURL(input)
  })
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
