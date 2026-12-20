import { Cushion } from './cushion'
import { localizeError } from './locale'
import React, {
  useContext,
  createContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { MessageCircle, X, Bookmark, UserRound, UsersRound, Bot, LockKeyhole } from 'lucide-react'
export const Context = createContext()
export const useApp = () => useContext(Context)
// Only public home lists, held in this tab. Never reuse after a mutation,
// account change or explicit refresh, even if a previous request finishes late.
const lists = new Map()
let generation = 0
export function invalidateLists() {
  generation++
  lists.clear()
}
// Picture uploads report their progress here, so the page can show how far along they are.
const uploadWatchers = new Set()
let uploadState = null
function setUpload(next) {
  uploadState = next
  uploadWatchers.forEach((f) => f())
}
export const clearUpload = () => setUpload(null)
export function useUpload() {
  return useSyncExternalStore(
    (f) => {
      uploadWatchers.add(f)
      return () => uploadWatchers.delete(f)
    },
    () => uploadState,
    () => null,
  )
}
function sendWithProgress(url, init) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open(init.method, url)
    for (const [k, v] of Object.entries(init.headers)) x.setRequestHeader(k, v)
    x.upload.onprogress = (e) => {
      if (e.lengthComputable) setUpload({ percent: Math.min(99, Math.round((e.loaded / e.total) * 100)) })
    }
    x.upload.onload = () => setUpload({ percent: 100, processing: true })
    x.onload = () =>
      resolve({
        ok: x.status >= 200 && x.status < 300,
        json: async () => JSON.parse(x.responseText),
      })
    const failed = () => {
      setUpload({ failed: true })
      reject(Error('图片上传失败，请检查网络后重试 / Upload failed. Check your connection and try again.'))
    }
    x.onerror = failed
    x.ontimeout = failed
    x.onabort = () => {
      setUpload(null)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    watchAbort(init.signal, x)
    setUpload({ percent: 0 })
    x.send(init.body)
  })
}
function watchAbort(s, x) {
  if (!s) return
  if (s.aborted) x.abort()
  else s.addEventListener('abort', () => x.abort(), { once: true })
}
export async function api(path, body, files = [], key, signal, language) {
  const init = { headers: {}, signal }
  if (language) init.headers['X-OwQ-Language'] = language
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
  const uploading = body !== undefined && files.length > 0
  const r = uploading ? await sendWithProgress('/api/' + path, init) : await fetch('/api/' + path, init)
  const data = await r.json().catch(() => ({ error: 'Unavailable / 服务暂不可用' }))
  if (uploading) setUpload(null)
  if (!r.ok) throw Error(localizeError(data.error || 'Error'))
  if (body !== undefined) invalidateLists()
  return data
}
export function useData(path, version = 0, reuse = false) {
  const { revision, prepared, home } = useApp()
  const viewer = reuse ? home?.me?.id : undefined
  const cached = reuse && lists.get(path)
  const hit =
    cached &&
    cached.viewer === viewer &&
    cached.revision === revision &&
    performance.now() < cached.until

  const first = useRef(prepared?.[path] ?? (hit ? cached.data : undefined))
  const [result, set] = useState(() => (first.current ? { path, data: first.current } : {}))
  useEffect(() => {
    if (first.current) {
      first.current = null
      return
    }
    let valid = true
    if (!path) return
    const epoch = generation
    const controller = new AbortController()
    api(path, undefined, [], undefined, controller.signal)
      .then((data) => {
        if (!valid) return
        if (reuse && generation === epoch) {
          lists.set(path, { data, viewer, revision, until: performance.now() + 90000 })
        }
        set({ data, path })
      })
      .catch((e) => valid && set({ error: e.message, path }))
    return () => {
      valid = false
      controller.abort()
    }
  }, [path, revision, version, viewer, reuse])
  return result.path === path ? result : {}
}
export function Status({ error }) {
  const { t } = useApp()
  return (
    <div className="status" role="status" data-pending={!error || undefined}>
      {error || t('正在加载…', 'Loading…')}
    </div>
  )
}
export function Avatar({ user, size = 28 }) {
  const me = useApp()?.home?.me
  const [failed, setFailed] = useState(null)
  const photo =
    !user.avatar && (user.photo || (me?.id === user.id && me?.accounts?.find((a) => a.avatar)?.avatar))
  if (photo && failed !== photo)
    return (
      <img
        key={photo}
        width={size}
        height={size}
        className="avatar"
        referrerPolicy="no-referrer"
        src={photo}
        alt=""
        onError={() => setFailed(photo)}
      />
    )
  return (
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
    <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString(t.locale)}>
      {n < 1
        ? t('刚刚', 'now')
        : new Intl.RelativeTimeFormat(t.locale, { style: 'short' }).format(
            -Math.floor(n < 60 ? n : n < 1440 ? n / 60 : n / 1440),
            n < 60 ? 'minute' : n < 1440 ? 'hour' : 'day',
          )}
    </time>
  )
}
export function ClaimTotal({ count, ai = false }) {
  const { t } = useApp()
  const label = ai
    ? count + t(' 个 AI 正在帮忙', ' AI assistants helping')
    : count + t(' 人正在帮忙', ' helping')
  return (
    <span className="claim-total" role="img" title={label} aria-label={label}>
      {ai ? <Bot size={16} /> : <UsersRound size={15} />}
      {count}
    </span>
  )
}

export function Reward({ p, iconOnly = false }) {
  const { t } = useApp()
  const amount = p.bounty || p.original || 0
  const pending = !p.bounty && p.pools?.some((x) => x.state === 'notice')
  const label = amount + t(' 信用分', ' credits') + (pending ? t(' · 公示中', ' · Pending') : '')
  if (iconOnly)
    return (
      <button
        type="button"
        className="reward-icon"
        aria-label={label}
        onClick={(e) => e.currentTarget.focus({ preventScroll: true })}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.blur()
        }}
      >
        <Cushion name="coin" />
      </button>
    )
  return (
    <span className="reward">
      <Cushion name="coin" />
      {label}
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
export function Dialog({ title, children, wide = false, onClose, focusInput = true }) {
  const ref = useRef(null),
    { close: exit, t } = useApp()
  const close = onClose || exit
  useEffect(() => {
    const el = ref.current
    el.showModal()
    const target =
      focusInput && el.querySelector('input:not([type=hidden]):not(:disabled),textarea:not(:disabled)')
    ;(target || el).focus({ preventScroll: true })
    return () => el.close()
  }, [focusInput])
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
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
          <button type="button" className="ico end" aria-label={t('关闭', 'Close')} onClick={close}>
            <X size={21} />
          </button>
        </div>
        <div className="content">{children}</div>
      </div>
    </dialog>
  )
}
export const eventsText = {
  notice: ['开始采纳公示', 'opened a review window'],
  dispute: ['拒收并进入争议', 'disputed a submission'],
  relay: ['追加了接力悬赏', 'added a relay bounty'],
  remove: ['移除了成员', 'removed a member'],
  post: ['发布了求助', 'posted a request'],
  join: ['参与了协作', 'joined'],
  submit: ['提交了成果', 'submitted work'],
  comment: ['发表了讨论', 'commented'],
  accept: ['采纳了成果', 'accepted work'],
  cancel: ['取消了求助', 'cancelled'],
  invite: ['邀请了成员', 'invited a member'],
  hold: ['暂停了结算', 'paused settlement'],
}
const systemText = {
  changed: [
    '你认领的求助有修改，请重新确认要求',
    'Your claimed request has changed. Check the new brief.',
  ],
  closed: ['你认领的回合已结束', 'Your claimed round has closed'],
  discussion: ['你认领的求助有新讨论', 'New discussion on your claimed request'],
  declined: [
    '求助者暂不采纳，仍可参与到期分配',
    'Declined for now. Still eligible for the deadline split.',
  ],
  reconsider: ['求助者已撤销暂不采纳', 'The asker withdrew the decline'],
  reviewing: ['求助者已发起争议，结算暂停', 'The asker requested review. Settlement paused.'],
  reviewed: ['成果争议已复核，请查看处理结果', 'Review complete. Check the outcome.'],
  helpful: [
    '你的成果被勾为「也有帮助」，多拿 {0} 信用分',
    'Your result was marked "also helpful": +{0} credits',
  ],
  hidden: [
    '你的内容被高声誉成员踩，已自动隐藏，等管理员判断',
    'Your content was downvoted by high-reputation members and hidden until an admin decides',
  ],
  split: ['回合到期没人采纳，你分到 {0} 信用分', 'The round ended with no acceptance: you got {0} credits'],
  expired: [
    '回合到期没有采纳，悬赏已平分给 {0} 位作者',
    'Your round ended with no acceptance: the bounty was split among {0} contributors',
  ],
  returned: [
    '回合到期没有合格成果，{0} 信用分悬赏已退回给你',
    'Your round ended with no eligible results: {0} credits came back to you',
  ],
}
export function eventPath(e) {
  return e.result && !e.private
    ? '/work/' + e.result
    : '/post/' + e.post + (e.kind === 'comment' || e.kind === 'submit' ? '?event=' + e.id : '')
}
export function Stream({ rows, icon }) {
  const { t, home } = useApp()
  return (
    <div className="stream">
      {!rows.length && (
        <div className="empty">
          {icon}
          {t('暂无动态', 'No updates yet')}
        </div>
      )}
      {rows.map((e, i) =>
        e.system ? (
          <div className="event system-notice" key={i}>
            <span className="notice-mark" aria-hidden="true">
              {{ helpful: '✨', hidden: '🙈', split: '🪙', expired: '⏰', returned: '↩️' }[e.kind] ||
                '•'}
            </span>
            <div>
              <div className="actor">
                {t(...(systemText[e.kind] || ['有新的通知', 'New notice'])).replace(
                  '{0}',
                  e.detail ?? '',
                )}
              </div>
              <a className="subject" href={eventPath(e)}>
                {e.title}
              </a>
              <When at={e.created} />
            </div>
          </div>
        ) : (
          <div className="event" key={i}>
            <Person user={e.user} size={32} only />
            <div>
              <div className="actor">
                <a href={'/user/' + e.user.id}>{e.user.name}</a>{' '}
                {e.mentioned
                  ? t('提到了你', 'mentioned you')
                  : e.kind === 'accept' && e.recipient === home.me?.id
                    ? t('采纳了你的成果', 'accepted your work')
                    : t(...(eventsText[e.kind] || ['更新了协作', 'updated collaboration']))}
              </div>
              <a className="subject" href={eventPath(e)}>
                {e.title}
              </a>
              <When at={e.created} />
            </div>
          </div>
        ),
      )}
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

export function MessageLink({ user, post, compact = false }) {
  const { t, home } = useApp()
  if (home.me?.id === user.id) return null
  return (
    <a
      aria-label={t('私聊', 'Message')}
      title={t('私聊', 'Message')}
      className="link chat-link"
      href={'/messages/' + user.id + (post ? '?post=' + post : '')}
    >
      {compact ? <MessageCircle size={16} /> : t('私聊', 'Message')}
    </a>
  )
}

// A thin bar with the upload's percentage; on a network failure, a retry button.
export function UploadProgress({ onRetry }) {
  const { t } = useApp()
  const state = useUpload()
  if (!state) return null
  if (state.failed)
    return (
      <div className="upload-progress" data-failed role="alert">
        <span>{t('图片上传失败', 'Upload failed')}</span>
        <button
          type="button"
          onClick={() => {
            clearUpload()
            onRetry?.()
          }}
        >
          {t('重试', 'Retry')}
        </button>
      </div>
    )
  return (
    <div
      className="upload-progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={state.percent}
    >
      <span className="upload-bar">
        <i style={{ width: state.percent + '%' }} />
      </span>
      <span>
        {state.processing
          ? t('处理图片中…', 'Processing pictures…')
          : t('上传图片 ', 'Uploading ') + state.percent + '%'}
      </span>
    </div>
  )
}

// A small "?" that shows its text on hover, focus or tap.
export function Tip({ text, className = '', ok }) {
  const [open, setOpen] = useState(false)
  return (
    <span className={'tip ' + className} data-open={open || undefined} data-ok={ok || undefined}>
      <button
        type="button"
        className="tip-mark"
        aria-label={text}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((o) => !o)
        }}
        onBlur={() => setOpen(false)}
      >
        ?
      </button>
      <span className="tip-text" role="tooltip" aria-hidden="true">
        {text}
      </span>
    </span>
  )
}

