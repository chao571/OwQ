import { Translation } from './translation'
import { Cushion } from './cushion'
import { Fluid } from './fluid'
import { useRailDrag } from './motion'
import { OwQ } from './face'
import React from 'react'
import { Pause, Play, ArrowUpRight, BadgeCheck, ShieldCheck, Flag, ExternalLink } from 'lucide-react'
import { useApp, useData, Page, Status, Avatar, When } from './common'

export function ModelTags({ models, linked = false }) {
  if (!models?.length) return null
  return (
    <span className="model-tags">
      {models.map((model) =>
        linked ? (
          <a key={model} href={'/gallery?model=' + encodeURIComponent(model)}>
            {model}
          </a>
        ) : (
          <span key={model}>{model}</span>
        ),
      )}
    </span>
  )
}
function WorkCard({ e }) {
  const { t, go } = useApp()
  return (
    <Fluid
      as="article"
      effect="card"
      className="work-card"
      onClick={(ev) => {
        if (!ev.target.closest('button,a')) go('work/' + e.id)
      }}
    >
      <div className="frame-top">
        <Avatar user={e.user} size={22} />
        <strong>{e.user.name}</strong>
        <ArrowUpRight className="end" size={15} />
      </div>
      {e.preview && <img className="work-preview" src={'/api/preview/' + e.preview} alt="" />}
      <h3>
        <a href={'/work/' + e.id}>{e.title}</a>
      </h3>
      <ModelTags models={e.knowledge?.models} />
      <Translation body={e.body} target={'work:' + e.id}>
        {(body) => <p>{body}</p>}
      </Translation>
      <footer className="row">
        <When at={e.created} />
        {!!e.recognized && (
          <span className="row end">
            <BadgeCheck size={15} />
            {t('已采纳', 'Accepted')}
          </span>
        )}
      </footer>
    </Fluid>
  )
}

function WishCard({ wish: e, copy, tone }) {
  const { t } = useApp()
  return (
    <Fluid
      as="a"
      effect="card"
      className={'work-card update-card tone-' + tone}
      title={e.title}
      href={'/post/' + e.id}
      tabIndex={copy ? -1 : undefined}
    >
      <div className="frame-top">
        <span className="update-type">
          <Cushion name="coin" />
          {e.bounty} {t('信用分', 'credits')}
        </span>
        <ArrowUpRight className="end" size={15} />
      </div>
      <h3>{e.title}</h3>
      <footer className="row">
        <Avatar user={e.user} size={19} />
        <strong>{e.user.name}</strong>
        <span className="end">
          <When at={e.created} />
        </span>
      </footer>
    </Fluid>
  )
}
export function useMotionPreference() {
  const [query] = React.useState(() => matchMedia('(prefers-reduced-motion: reduce)'))
  const [reduced, set] = React.useState(query.matches)
  React.useEffect(() => {
    const update = () => set(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [query])
  return reduced
}
// Use native scrolling so a swipe or keyboard navigation can take over mid-loop.
function useMarquee(viewport, playing) {
  React.useEffect(() => {
    if (!playing) return
    const el = viewport.current
    let previous,
      frame,
      carry = 0
    function advance(now) {
      const distance = carry + Math.min(now - (previous ?? now), 60) * 0.035
      previous = now
      const step = Math.floor(distance)
      carry = distance - step
      const width = el.firstElementChild.offsetWidth
      if (step && width) el.scrollLeft = (el.scrollLeft + step) % width
      frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [playing, viewport])
}
export function Wishes({ all = false, composing = false }) {
  const { t, paused } = useApp()
  const [offset, page] = React.useState(0)
  const [version, tick] = React.useReducer((n) => n + 1, 0)
  React.useEffect(() => {
    window.addEventListener('focus', tick)
    return () => window.removeEventListener('focus', tick)
  }, [])
  const { data, error } = useData(all ? 'wishes?offset=' + offset : 'wishes?rail=1', version)
  const wishes = data?.items ?? []
  React.useEffect(() => {
    if (data && !data.items.length && offset) page((n) => Math.max(0, n - 10))
  }, [data, offset])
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
  const scrolls = !all && wishes.length >= 2 && !paused
  const playing = scrolls && !stop && !hover && !focus && !touch && !composing
  useMarquee(viewport, playing)
  const drag = useRailDrag(viewport, scrolls, !paused && !stop && !composing)
  function cards(copy = false) {
    return (
      <div className={all ? 'work-grid' : 'recent-track'} aria-hidden={copy || undefined}>
        {wishes.map((e, i) => (
          <WishCard wish={e} key={e.id} copy={copy} tone={(offset + i) % 4} />
        ))}
      </div>
    )
  }
  const empty = data ? (
    <div className="empty">
      <OwQ expression="rest" />
      {t('暂时没有待解决的许愿', 'No open wishes yet')}
    </div>
  ) : (
    <Status error={error} />
  )
  if (all)
    return (
      <>
        {wishes.length ? cards() : empty}
        {(offset > 0 || data?.more) && (
          <div className="paging row">
            <button
              className="outline"
              disabled={!offset}
              onClick={() => {
                page(offset - 10)
                window.scrollTo(0, 0)
              }}
            >
              {t('上一页', 'Previous')}
            </button>
            <span className="page-num">{offset / 10 + 1}</span>
            <button
              className="outline"
              disabled={!data?.more}
              onClick={() => {
                page(offset + 10)
                window.scrollTo(0, 0)
              }}
            >
              {t('下一页', 'Next')}
            </button>
          </div>
        )}
      </>
    )
  return (
    <section className="showcase" aria-labelledby="recent-title">
      <div className="shelf-heading">
        <h2 id="recent-title">
          <Cushion name="recent" />
          {t('许愿', 'Wishes')}
        </h2>
        <div className="row recent-controls">
          {scrolls && (
            <button
              aria-pressed={stop}
              onClick={() => toggle(!stop)}
              title={stop ? t('继续滚动', 'Play wishes') : t('暂停滚动', 'Pause wishes')}
            >
              {stop ? <Play size={14} /> : <Pause size={14} />}
            </button>
          )}
          <Fluid as="a" className="row" href="/recent">
            {t('全部', 'All')}
            <ArrowUpRight size={15} />
          </Fluid>
        </div>
      </div>
      {!wishes.length ? (
        empty
      ) : (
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
          {scrolls && wishes.length < 4 && cards(true)}
        </div>
      )}
    </section>
  )
}
export function Gallery({ initial = '' }) {
  const { t } = useApp()
  const [model, setModel] = React.useState(() => new URLSearchParams(location.search).get('model') || '')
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
    'gallery?offset=' +
      offset +
      '&q=' +
      encodeURIComponent(term) +
      '&model=' +
      encodeURIComponent(model),
  )
  return (
    <section className="collection">
      {model && (
        <div className="wrap filter-bar">
          <button
            className="outline small filter-chip"
            onClick={() => {
              setModel('')
              page(0)
            }}
          >
            #{model} ×
          </button>
        </div>
      )}
      <input
        type="search"
        placeholder={t('搜索成果、模型或方法', 'Search work, models or methods')}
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
              <OwQ expression="rest" />
              {term
                ? t('没有匹配的成果', 'No results')
                : t('这里将展示公开贡献', 'Public work will appear here.')}
            </div>
          )}
          {(data.more || offset > 0) && (
            <div className="paging row">
              <button
                className="outline"
                disabled={!offset}
                onClick={() => {
                  page(offset - 12)
                  window.scrollTo(0, 0)
                }}
              >
                {t('上一页', 'Previous')}
              </button>
              <span className="page-num">{offset / 12 + 1}</span>
              <button
                className="outline"
                disabled={!data.more}
                onClick={() => {
                  page(offset + 12)
                  window.scrollTo(0, 0)
                }}
              >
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
