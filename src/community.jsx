import { GummyLabel } from './Gummy'
import { useRailDrag } from './motion'
import React from 'react'
import {
  Heart,
  MessageCircle,
  Gift,
  Feather,
  Pause,
  Play,
  Hourglass,
  FlagTriangleRight,
  BookOpen,
  ArrowUpRight,
  BadgeCheck,
  ShieldCheck,
  Flag,
  ExternalLink,
} from 'lucide-react'
import { useApp, useData, Page, Status, Avatar, When, eventsText, eventPath } from './common'

function WorkCard({ e }) {
  const { t } = useApp()
  return (
    <a className="work-card exhibit" href={'/work/' + e.id}>
      <div className="frame-top">
        <Avatar user={e.user} size={22} />
        <strong>{e.user.name}</strong>
        <ArrowUpRight className="end" size={15} />
      </div>
      {e.preview && <img className="work-preview" src={'/api/preview/' + e.preview} alt="" />}
      <h3>{e.title}</h3>
      <p>{e.body}</p>
      <footer className="row">
        <When at={e.created} />
        {!!e.recognized && (
          <span className="row end">
            <BadgeCheck size={15} />
            {t('已采纳', 'Accepted')}
          </span>
        )}
      </footer>
    </a>
  )
}

const types = {
  submit: [Feather, 0],
  comment: [MessageCircle, 1],
  accept: [Heart, 0],
  post: [BookOpen, 2],
  relay: [Gift, 3],
  notice: [Hourglass, 1],
  dispute: [FlagTriangleRight, 2],
}
function UpdateCard({ event: e, work, copy, index }) {
  const { t } = useApp()
  const [Icon, tone] = types[e.kind]
  return (
    <a
      className={'work-card update-card tone-' + tone}
      title={e.title}
      href={eventPath(e)}
      tabIndex={copy ? -1 : undefined}
    >
      <div className="frame-top">
        <span className="update-type">
          <Icon size={16} />
          {t(...eventsText[e.kind])}
        </span>
        <GummyLabel index={index} />
      </div>
      {work?.preview && <img className="work-preview" src={'/api/preview/' + work.preview} alt="" />}
      <h3>{work?.body?.split('\n')[0] || e.title}</h3>
      <footer className="row">
        <Avatar user={e.user} size={19} />
        <strong>{e.user.name}</strong>
        <span className="end">
          <When at={e.created} />
        </span>
      </footer>
    </a>
  )
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
function useMotionPreference() {
  const [reduced, setReduced] = React.useState(() => reducedMotion.matches)
  React.useEffect(() => {
    const sync = () => setReduced(reducedMotion.matches)
    reducedMotion.addEventListener('change', sync)
    sync()
    return () => reducedMotion.removeEventListener('change', sync)
  }, [])
  return [reduced, setReduced]
}
// Use native scrolling so a swipe or keyboard navigation can take over mid-loop.
function useMarquee(viewport, playing, setReduced) {
  // Give the first row a moment to be read. Resuming after hover or drag stays immediate.
  const started = React.useRef(false)
  React.useEffect(() => {
    if (!playing) return
    const el = viewport.current
    let previous,
      frame,
      carry = 0
    function advance(now) {
      // Some browsers update matches before or without delivering a change event.
      if (reducedMotion.matches) return setReduced(true)
      const distance = carry + Math.min(now - (previous ?? now), 60) * 0.022
      previous = now
      const step = Math.floor(distance)
      carry = distance - step
      const width = el.firstElementChild.offsetWidth
      if (step && width) el.scrollLeft = (el.scrollLeft + step) % width
      frame = requestAnimationFrame(advance)
    }
    const timer = setTimeout(
      () => {
        started.current = true
        frame = requestAnimationFrame(advance)
      },
      started.current ? 0 : 2200,
    )
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [playing, viewport, setReduced])
}
export function Latest({ all = false, composing = false }) {
  const [reduced, setReduced] = useMotionPreference()
  const { t, home, paused: userPaused } = useApp(),
    paused = reduced || userPaused,
    { data } = useData('gallery')
  const viewport = React.useRef(null)
  const [stop, toggle] = React.useState(false),
    [hover, over] = React.useState(false),
    [focus, inside] = React.useState(false),
    [touch, hold] = React.useState(false)
  // A native swipe keeps moving after touchend. Resume only when the strip settles.
  const resume = React.useRef(null)
  React.useEffect(() => () => clearTimeout(resume.current), [])
  function resumeWhenStill() {
    clearTimeout(resume.current)
    resume.current = setTimeout(() => {
      resume.current = null
      hold(false)
    }, 600)
  }
  const seen = new Set()
  const events = home.recent.filter((e) => {
    if (!types[e.kind]) return false
    if (all || e.kind !== 'comment') return true
    if (seen.has(e.post)) return false
    seen.add(e.post)
    return true
  })
  const scrolls = !all && events.length >= 5 && !paused
  const playing = scrolls && !stop && !hover && !focus && !touch && !composing
  useMarquee(viewport, playing, setReduced)
  const drag = useRailDrag(viewport, scrolls, !paused && !stop && !composing)
  function cards(copy = false) {
    return (
      <div className={all ? 'work-grid' : 'recent-track'} aria-hidden={copy || undefined}>
        {events.map((e, index) => (
          <UpdateCard
            index={index}
            event={e}
            work={e.result && data?.items.find((w) => w.id === e.result)}
            copy={copy}
            key={e.id}
          />
        ))}
      </div>
    )
  }
  if (all)
    return events.length ? cards() : <div className="empty">{t('暂无动态', 'No updates yet')}</div>
  if (!events.length) return null
  return (
    <section className="showcase" aria-labelledby="recent-title">
      <div className="shelf-heading">
        <h2 id="recent-title">{t('最新进展', 'Latest updates')}</h2>
        <div className="row recent-controls">
          {scrolls && (
            <button
              aria-pressed={stop}
              onClick={() => toggle(!stop)}
              title={stop ? t('继续滚动', 'Play updates') : t('暂停滚动', 'Pause updates')}
            >
              {stop ? <Play size={14} /> : <Pause size={14} />}
            </button>
          )}
          <a className="row" href="/recent">
            {t('全部', 'All')}
            <ArrowUpRight size={15} />
          </a>
        </div>
      </div>
      <div
        className="recent-viewport"
        {...drag}
        ref={viewport}
        data-playing={playing}
        onPointerEnter={(e) => over(e.pointerType === 'mouse')}
        onPointerLeave={() => over(false)}
        onFocus={() => inside(true)}
        onBlur={(e) => inside(e.currentTarget.contains(e.relatedTarget))}
        onTouchStart={() => {
          clearTimeout(resume.current)
          resume.current = null
          hold(true)
        }}
        onScroll={() => {
          if (resume.current !== null) resumeWhenStill()
        }}
        onTouchEnd={(e) => {
          if (!e.touches.length) resumeWhenStill()
        }}
        onTouchCancel={resumeWhenStill}
      >
        {cards()}
        {scrolls && cards(true)}
      </div>
    </section>
  )
}
export function Gallery({ initial = '' }) {
  const { t } = useApp()
  const [tag, setTag] = React.useState(() => new URLSearchParams(location.search).get('tag') || '')
  const [offset, page] = React.useState(0)
  const [q, search] = React.useState(initial)
  const [term, apply] = React.useState(initial)
  React.useEffect(() => {
    const id = setTimeout(() => {
      apply(q)
      page(0)
    }, 220)
    return () => clearTimeout(id)
  }, [q])
  const { data, error } = useData(
    'gallery?offset=' + offset + '&q=' + encodeURIComponent(term) + '&tag=' + encodeURIComponent(tag),
  )
  return (
    <section className="collection">
      {tag && (
        <button
          onClick={() => {
            setTag('')
            page(0)
          }}
        >
          #{tag} ×
        </button>
      )}
      <input
        type="search"
        placeholder={t('搜索成果、方法或提示词', 'Search work, methods and prompts')}
        maxLength={120}
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {!data ? (
        <Status error={error} />
      ) : (
        <>
          <div className="work-grid">
            {data.items.map((e) => (
              <WorkCard key={e.id} e={e} />
            ))}
          </div>
          {!data.items.length && (
            <div className="empty">
              {term
                ? t('没有匹配的成果', 'No results')
                : t('这里将展示公开贡献', 'Public work will appear here.')}
            </div>
          )}
          {(data.more || offset > 0) && (
            <div className="paging row">
              <button disabled={!offset} onClick={() => page(offset - 12)}>
                {t('上一页', 'Previous')}
              </button>
              <button disabled={!data.more} onClick={() => page(offset + 12)}>
                {t('下一页', 'Next')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
export function Work({ id, Detail }) {
  const { data, error } = useData('work/' + encodeURIComponent(id))
  return data ? (
    <Detail id={data.post} selected={data.id} derived={data.derived} />
  ) : (
    <Page title="OwQ">
      <Status error={error} />
    </Page>
  )
}
export function Report({ act, id }) {
  const { t, auth, run } = useApp()
  const [open, set] = React.useState(false)
  return open ? (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        const reason = e.currentTarget.reason.value
        run(
          async () => {
            await act('report', { id, reason })
            set(false)
          },
          t('已收到举报', 'Report received'),
        )
      }}
    >
      <input
        name="reason"
        required
        minLength={2}
        maxLength={500}
        placeholder={t('举报理由，仅供复核', 'Reason for review')}
      />
      <button>{t('举报', 'Report')}</button>
      <button type="button" onClick={() => set(false)}>
        ×
      </button>
    </form>
  ) : (
    <button className="ico" title={t('举报', 'Report')} onClick={() => auth() && set(true)}>
      <Flag size={15} />
    </button>
  )
}
export { Guide as Transparency } from './credits'
