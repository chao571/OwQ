import React, { useEffect, useState } from 'react'
import { api, useApp } from './common'
import { CopyText } from './text'
import { drive, readShare } from '../shared/share.js'
import { PlatformIcon, RemoteImage } from './platform-icon'
import { ArrowUpRight, Play, Star, GitFork, CircleDot, LockKeyhole } from 'lucide-react'
const tweets = new Map()
// Previews already fetched in this tab (and for a while across reloads), so revisits draw at once.
const cards = new Map()
const CARD_MS = 30 * 60 * 1000
function cachedCard(url) {
  const hit = cards.get(url)
  if (hit && hit.until > Date.now()) return hit.card
  try {
    const saved = JSON.parse(sessionStorage.getItem('owq:card:' + url) || 'null')
    if (saved?.until > Date.now()) {
      cards.set(url, saved)
      return saved.card
    }
  } catch {
    /* Storage may be off. */
  }
  return null
}
function keepCard(url, card) {
  if (card.failed) return
  const hit = { card, until: Date.now() + CARD_MS }
  if (cards.size >= 200) cards.delete(cards.keys().next().value)
  cards.set(url, hit)
  try {
    sessionStorage.setItem('owq:card:' + url, JSON.stringify(hit))
  } catch {
    /* Storage may be full or off. */
  }
}
export function identify(u) {
  const host = u.hostname.replace(/^www\./, ''),
    path = u.pathname
  if (/(^|\.)(chatgpt|openai)\.com$/.test(host)) return { provider: 'ChatGPT' }
  const driveName = drive(host)
  if (driveName) return { kind: 'drive', provider: driveName }
  if (['x.com', 'twitter.com', 'mobile.twitter.com'].includes(host) && /\/status\/\d+/.test(path))
    return { provider: 'X', title: '@' + path.split('/')[1] }
  if (['github.com', 'gitee.com'].includes(host))
    return { provider: host === 'github.com' ? 'GitHub' : 'Gitee', title: path.slice(1) }
  if (['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) return { provider: 'YouTube' }
  if (host === 'b23.tv' || /(^|\.)bilibili\.com$/.test(host))
    return { provider: '哔哩哔哩', title: path.match(/BV\w{10}/)?.[0] }
  return { provider: host }
}
// Sites hosted on these free platforms can be previewed live inside the card.
export const liveSite = (host) => /\.(edgeone\.app|vercel\.app|workers\.dev|pages\.dev|github\.io)$/i.test(host)
// Only one live preview runs at a time, so several WebGL pages never fight over the GPU.
let closeLive = null
function LivePreview({ url, frame }) {
  const { t } = useApp()
  const [open, setOpen] = useState(false),
    [failed, fail] = useState(false)
  const timer = React.useRef(null)
  // One stable function per card, so the shared "close the other preview" check can compare it.
  const stopRef = React.useRef(null)
  if (!stopRef.current)
    stopRef.current = () => {
      clearTimeout(timer.current)
      setOpen(false)
    }
  const stop = stopRef.current
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (closeLive === stop) closeLive = null
    },
    [stop],
  )
  if (frame === false || failed) return null
  return (
    <div className="live-preview">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            stop()
            closeLive = null
            return
          }
          if (closeLive && closeLive !== stop) closeLive()
          closeLive = stop
          setOpen(true)
          // A page that refuses to load in a frame never finishes; fall back to the plain card.
          timer.current = setTimeout(() => {
            setOpen(false)
            fail(true)
          }, 15000)
        }}
      >
        <Play size={14} />
        {open ? t('收起预览', 'Close preview') : t('在线预览', 'Live preview')}
      </button>
      {open && (
        <iframe
          title={url}
          src={url}
          loading="lazy"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups"
          allow="fullscreen; gamepad; autoplay"
          onLoad={() => clearTimeout(timer.current)}
        />
      )}
    </div>
  )
}
export function LinkCard({ item, local = false, delay = 0 }) {
  const parsed = readShare(item.url)
  if (!parsed) return <span>{item.note || item.url}</span>
  return (
    <Resource delay={delay} key={parsed.url + ':' + local} item={item} parsed={parsed} local={local} />
  )
}
function Resource({ item, parsed, local, delay }) {
  const { t, lang } = useApp()
  const url = parsed.url,
    u = new URL(url),
    basic = identify(u)
  const offline = local || basic.kind === 'drive'
  const [result, set] = useState(() => (offline ? null : cachedCard(url))),
    [fresh, arrive] = useState(false),
    [play, toggle] = useState(false)
  useEffect(() => {
    if (offline || result) return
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
        if (active) {
          keepCard(url, card)
          arrive(true)
          set(card)
        }
      } catch {
        if (active) {
          arrive(true)
          set({ ...card, failed: true })
        }
      } finally {
        clearTimeout(timeout)
      }
    }
    let active = true
    const timer = setTimeout(load, delay)
    return () => {
      active = false
      clearTimeout(timer)
      clearTimeout(timeout)
      ctrl.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, offline, delay])
  const pending = !offline && !result
  const live = !local && liveSite(u.hostname)
  const displayName =
    basic.provider === '哔哩哔哩' && !lang.startsWith('zh') ? 'Bilibili' : t(basic.provider, basic.provider)
  // While loading, hold the card's final shape so nothing moves when the preview arrives.
  if (pending) {
    const repoLike = ['GitHub', 'Gitee'].includes(basic.provider) && /^\/[^/]+\/[^/]+\/?$/.test(u.pathname)
    return (
      <div className="resource-card link-skeleton" data-kind={repoLike ? 'repo' : 'web'} aria-busy="true">
        <a href={url} title={url} target="_blank" rel="noopener noreferrer nofollow ugc">
          <span className="resource-byline">
            <b>{displayName}</b>
            {repoLike && <span>{u.hostname + u.pathname.replace(/\/$/, '')}</span>}
            <ArrowUpRight size={16} />
          </span>
          <span className="media-thumb skeleton-box" aria-hidden="true" />
          <span className="resource-heading">
            <strong className="skeleton-line" style={{ width: '58%' }} aria-hidden="true">
              &nbsp;
            </strong>
          </span>
          {repoLike ? (
            <span className="repo-stats">
              <span className="skeleton-line" style={{ width: '46%' }} aria-hidden="true">
                &nbsp;
              </span>
            </span>
          ) : (
            <span className="resource-description skeleton-lines" aria-hidden="true">
              <span className="skeleton-line">&nbsp;</span>
              <span className="skeleton-line" style={{ width: '72%' }}>
                &nbsp;
              </span>
            </span>
          )}
        </a>
      </div>
    )
  }
  const { provider, kind, title, image, desc, icon, meta } = {
    kind: 'web',
    meta: {},
    ...basic,
    ...result,
  }
  const code = item.access_code || (kind === 'drive' && parsed.access_code)
  const note = item.note && !/^https?:\/\//i.test(item.note) ? item.note : ''
  const failed = !!(result?.failed || meta.unavailable)
  const tweet = result?.tweet
  const thumbnail = tweet?.mediaDetails?.[0]?.media_url_https || image
  const summary = tweet ? tweet.text.replace(/https:\/\/t\.co\/\w+\s*$/, '').trim() : desc
  const heading = tweet ? tweet.user.name + ' @' + tweet.user.screen_name : (!failed && title) || note
  const addressOnly =
    !summary &&
    !thumbnail &&
    (!heading || [provider, url, u.host, u.pathname.slice(1)].includes(heading))
  if (kind !== 'drive' && !code && (failed || pending || addressOnly)) {
    const path = (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash
    return (
      <div className="resource-card address-card" data-fresh={fresh || undefined}>
        <a href={url} title={url} target="_blank" rel="noopener noreferrer nofollow ugc" dir="ltr">
          <span className="address-icon" aria-hidden="true">
            <PlatformIcon host={u.hostname} name={basic.provider} icon={icon} kind={kind} />
          </span>
          <span className="address-label">
            <strong>{u.host}</strong>
            {note && note !== u.host && <span>{note}</span>}
            {path && <span>{path}</span>}
          </span>
          <ArrowUpRight aria-hidden="true" size={16} />
        </a>
        {live && <LivePreview url={url} frame={meta.frame} />}
      </div>
    )
  }
  const repository = ['repo', 'issue', 'pr'].includes(kind)
  const player = meta.bv || meta.yt
  const duration = Number.isFinite(meta.duration)
    ? Math.floor(meta.duration / 60) + ':' + String(meta.duration % 60).padStart(2, '0')
    : ''
  const shownName =
    provider === '哔哩哔哩' && !lang.startsWith('zh') ? 'Bilibili' : t(provider, provider)
  const counts = new Intl.NumberFormat(t.locale, { notation: 'compact' })
  return (
    <div
      className="resource-card"
      data-kind={kind}
      data-plain={failed || undefined}
      data-fresh={fresh || undefined}
    >
      <a href={result?.url || url} target="_blank" rel="noopener noreferrer nofollow ugc">
        <span className="resource-byline">
          <b>{shownName}</b>
          {repository && meta.repo && !failed && (
            <span>{new URL(result.url).hostname + '/' + meta.repo}</span>
          )}
          {meta.repo && kind !== 'repo' && <span>#{meta.number}</span>}
          {meta.state && <em>{meta.state}</em>}
          {local && kind !== 'drive' && <LockKeyhole size={13} />}
          <ArrowUpRight size={16} />
        </span>
        {thumbnail && !failed && !play && <RemoteImage className="media-thumb" src={thumbnail} alt="" />}
        {heading && heading !== provider && (
          <span className="resource-heading">
            <strong>{heading}</strong>
          </span>
        )}
        {note && note !== heading && <span className="resource-note">{note}</span>}
        {summary && summary !== heading && !failed && (
          <span className="resource-description">
            {summary.slice(0, 160)}
            {summary.length > 160 ? '…' : ''}
          </span>
        )}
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
      {live && <LivePreview url={result?.url || url} frame={meta.frame} />}
      {code && (
        <div className="resource-code">
          <CopyText text={code}>
            {t('提取码 ', 'Code ')}
            {code}
          </CopyText>
        </div>
      )}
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
              src={
                meta.yt
                  ? 'https://www.youtube-nocookie.com/embed/' + meta.yt
                  : 'https://player.bilibili.com/player.html?autoplay=0&bvid=' + player
              }
            />
          )}
        </>
      )}
    </div>
  )
}
