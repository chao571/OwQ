import React, { useEffect, useState, Suspense, lazy } from 'react'
import { api, useApp } from './common'
import { CopyText } from './text'
import { drive, readShare } from '../shared/share.js'
import { PlatformIcon, RemoteImage } from './platform-icon'
import { ArrowUpRight, Play, Star, GitFork, CircleDot, RefreshCw, LockKeyhole } from 'lucide-react'
const Tweet = lazy(() => import('./tweet-preview'))
const tweets = new Map()
class Boundary extends React.Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
export const DraftPreview = React.createContext(false)
function identify(u) {
  const host = u.hostname.replace(/^www\./, ''),
    path = u.pathname
  const driveName = drive(host)
  if (driveName) return { kind: 'drive', provider: driveName }
  if (['x.com', 'twitter.com', 'mobile.twitter.com'].includes(host) && /\/status\/\d+/.test(path))
    return { provider: 'X', title: '@' + path.split('/')[1] }
  if (['github.com', 'gitee.com'].includes(host))
    return { provider: host === 'github.com' ? 'GitHub' : 'Gitee', title: path.slice(1) }
  if (['b23.tv', 'bilibili.com', 'm.bilibili.com'].includes(host))
    return { provider: '哔哩哔哩', title: path.match(/BV\w{10}/)?.[0] }
  return { provider: host }
}
export function LinkCard({ item, local = false }) {
  const parsed = readShare(item.url)
  if (!parsed) return <span>{item.note || item.url}</span>
  return <Resource key={parsed.url + ':' + local} item={item} parsed={parsed} local={local} />
}
function Resource({ item, parsed, local }) {
  const { t, lang } = useApp()
  const draft = React.useContext(DraftPreview)
  const url = parsed.url,
    u = new URL(url),
    basic = identify(u)
  const [result, set] = useState(null),
    [play, toggle] = useState(false),
    [attempt, retry] = useState(0)
  const offline = local || basic.kind === 'drive'
  useEffect(() => {
    if (offline) return
    const ctrl = new AbortController()
    let timeout
    async function load() {
      let card
      try {
        card = await api('unfurl?url=' + encodeURIComponent(url), undefined, [], undefined, ctrl.signal)
        if (card.kind === 'tweet') {
          timeout = setTimeout(() => ctrl.abort(), 7500)
          const existing = tweets.get(card.meta.id)
          if (existing?.until > Date.now()) {
            if (active) set({ ...card, tweet: existing.data })
            return
          }
          const res = await fetch('https://react-tweet.vercel.app/api/tweet/' + card.meta.id, {
            signal: ctrl.signal,
            referrerPolicy: 'no-referrer',
            credentials: 'omit',
          })
          if (!res.ok) throw Error()
          const { data } = await res.json()
          if (!data?.user || !data.text || data.id_str !== card.meta.id) throw Error()
          if (tweets.size >= 32) tweets.delete(tweets.keys().next().value)
          tweets.set(card.meta.id, { until: Date.now() + 60000, data })
          card = { ...card, tweet: data }
        }
        if (active) set(card)
      } catch {
        if (active) set({ ...card, failed: true })
      } finally {
        clearTimeout(timeout)
      }
    }
    let active = true
    const timer = setTimeout(load, draft && !attempt ? 550 : 0)
    return () => {
      active = false
      clearTimeout(timer)
      clearTimeout(timeout)
      ctrl.abort()
    }
  }, [url, offline, attempt, draft])
  const pending = !offline && !result
  const { provider, kind, title, image, desc, icon, meta } = {
    kind: 'web',
    meta: {},
    ...basic,
    ...result,
  }
  const code = item.access_code || (kind === 'drive' && parsed.access_code)
  const note = item.note && !/^https?:\/\//i.test(item.note) ? item.note : ''
  const heading =
    (kind === 'drive' ? note : '') || title || basic.title || u.pathname.slice(1) || provider
  const repository = ['repo', 'issue', 'pr'].includes(kind)
  const player = meta.bv
  const duration = Number.isFinite(meta.duration)
    ? Math.floor(meta.duration / 60) + ':' + String(meta.duration % 60).padStart(2, '0')
    : ''
  const displayName =
    provider === '哔哩哔哩' && !lang.startsWith('zh') ? 'Bilibili' : t(provider, provider)
  const counts = new Intl.NumberFormat(t.locale, { notation: 'compact' })
  const failed = result?.failed || meta.unavailable
  const retryButton = (
    <div className="resource-error" role="status">
      <span>{t('暂时无法加载内容', 'Preview unavailable')}</span>
      <button
        type="button"
        onClick={() => {
          if (meta.id) tweets.delete(meta.id)
          set(null)
          retry((n) => n + 1)
        }}
      >
        <RefreshCw size={13} />
        {t('重试', 'Retry')}
      </button>
    </div>
  )
  const fallback = (
    <div className="resource-card" data-kind={kind} aria-busy={pending}>
      <a href={result?.url || url} target="_blank" rel="noopener noreferrer nofollow ugc">
        <span className="resource-byline">
          <span className="provider-icon">
            <PlatformIcon name={provider} icon={icon} kind={kind} />
          </span>
          <b>{displayName}</b>
          {repository && meta.repo && <span>{new URL(result.url).hostname + '/' + meta.repo}</span>}
          {meta.repo && kind !== 'repo' && <span>#{meta.number}</span>}
          {meta.state && <em>{meta.state}</em>}
          {local && kind !== 'drive' && <LockKeyhole size={13} />}
          <ArrowUpRight size={16} />
        </span>
        {image && !repository && !play && <RemoteImage className="media-cover" src={image} alt="" />}
        <span className="resource-heading">
          {image && repository && <RemoteImage className="repo-avatar" src={image} alt="" />}
          <strong>{heading}</strong>
        </span>
        {note && note !== heading && <span className="resource-note">{note}</span>}
        {desc && <span className="resource-description">{desc}</span>}
        {meta.topics?.length > 0 && (
          <span className="repo-topics">
            {meta.topics.map((x) => (
              <span key={x}>{x}</span>
            ))}
          </span>
        )}
        {repository && (
          <span className="repo-stats">
            {meta.language && (
              <span>
                <i />
                {meta.language}
              </span>
            )}
            {Number.isFinite(meta.stars) && (
              <span title="Stars">
                <Star size={15} />
                {counts.format(meta.stars)}
              </span>
            )}
            {Number.isFinite(meta.forks) && (
              <span title="Forks">
                <GitFork size={15} />
                {counts.format(meta.forks)}
              </span>
            )}
            {Number.isFinite(meta.issues) && (
              <span title="Issues">
                <CircleDot size={15} />
                {counts.format(meta.issues)}
              </span>
            )}
            {meta.license && meta.license !== 'NOASSERTION' && <span>{meta.license}</span>}
          </span>
        )}
        {player && (
          <small>
            {[
              meta.author,
              duration,
              Number.isFinite(meta.views) && counts.format(meta.views) + t(' 次播放', ' views'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        )}
        {pending && (
          <span className="preview-loading" role="status">
            {t('正在加载…', 'Loading…')}
          </span>
        )}
      </a>
      {code && (
        <div className="resource-code">
          <CopyText text={code}>
            {t('提取码 ', 'Code ')}
            {code}
          </CopyText>
        </div>
      )}
      {failed && retryButton}
      {player && (
        <>
          <button type="button" aria-expanded={play} onClick={() => toggle(!play)}>
            <Play size={14} />
            {play ? t('收起', 'Close') : t('播放视频', 'Play video')}
          </button>
          {play && (
            <iframe
              title={heading}
              allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-presentation"
              referrerPolicy="no-referrer"
              src={'https://player.bilibili.com/player.html?autoplay=0&bvid=' + player}
            />
          )}
        </>
      )}
    </div>
  )
  if (kind !== 'tweet') return fallback
  return (
    <div className="owq-tweet">
      {result.tweet ? (
        <Boundary
          key={attempt}
          fallback={
            <>
              {fallback}
              {retryButton}
            </>
          }
        >
          <Suspense fallback={fallback}>
            <Tweet compact={draft === 'inline'} tweet={result.tweet} />
          </Suspense>
        </Boundary>
      ) : (
        fallback
      )}
    </div>
  )
}
