import { Translation, TranslatedTitle } from './translation'
import { Cushion } from './cushion'
import { Fluid } from './fluid'
import { useRailDrag } from './motion'
import { OwQ } from './face'
import React from 'react'
import { Pause, Play, ArrowUpRight, BadgeCheck, ShieldCheck, Flag, ExternalLink } from 'lucide-react'
import { api, useApp, useData, Page, Status, Avatar, When } from './common'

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
  const { t, openCard } = useApp()
  return (
    <Fluid
      as="article"
      effect="card"
      className="work-card"
      onClick={(ev) => {
        if (!ev.target.closest('button,a')) openCard(ev.currentTarget, 'work/' + e.id)
      }}
    >
      <div className="frame-top">
        <Avatar user={e.user} size={22} />
        <strong>{e.user.name}</strong>
        <ArrowUpRight className="end" size={15} />
      </div>
      {e.preview && <img className="work-preview" src={'/api/preview/' + e.preview} alt="" />}
      <h3>
        <a href={'/work/' + e.id}>
          <TranslatedTitle demo={e.demo} post={e.post} title={e.title} />
        </a>
      </h3>
      <ModelTags models={e.knowledge?.models} />
      <Translation preview body={e.body} target={'work:' + e.id}>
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

const TONES = 6
function WishCard({ wish: e, copy, tone }) {
  const { t } = useApp()
  return (
    <Fluid
      as="a"
      effect="card"
      className={'work-card update-card tone-' + tone}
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
      <h3>
        <TranslatedTitle demo={e.demo} post={e.id} title={e.title} />
      </h3>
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
    const track = el.firstElementChild
    let width = track.offsetWidth
    const resize = new ResizeObserver(() => {
      width = track.offsetWidth
    })
    resize.observe(track)
    const visible = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      previous = undefined
      if (entry.isIntersecting) frame = requestAnimationFrame(advance)
    })
    visible.observe(el)
    function advance(now) {
      const distance = carry + Math.min(now - (previous ?? now), 60) * 0.035
      previous = now
      const step = Math.floor(distance)
      carry = distance - step
      if (step && width && !el.querySelector('[data-opening]'))
        el.scrollLeft = (el.scrollLeft + step) % width
      frame = requestAnimationFrame(advance)
    }
    return () => {
      visible.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
    }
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
  const { data, error } = useData(all ? 'wishes?offset=' + offset : 'wishes?rail=1', version, !all)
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
        {/* With only a few wishes the rail repeats them, so the strip still shows several colors. */}
        {(!all && scrolls && wishes.length < 4
          ? Array.from({ length: Math.ceil(4 / wishes.length) }, () => wishes).flat()
          : wishes
        ).map((e, i) => (
          <WishCard
            wish={e}
            key={e.id + ':' + i}
            copy={copy || i >= wishes.length}
            tone={(offset + i) % TONES}
          />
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
// Reports go to the admin queue. Posts and replies carry no report button; people do.
export function ReportUser({ user }) {
  const { t, auth, run, home } = useApp()
  const [open, set] = React.useState(false)
  if (home.me?.id === user.id) return null
  return open ? (
    <form
      className="row report-user"
      onSubmit={(e) => {
        e.preventDefault()
        const reason = e.currentTarget.reason.value
        run(
          async () => {
            await api('users/' + user.id + '/report', { reason })
            set(false)
          },
          t('已收到举报，管理员会处理', 'Report received'),
        )
      }}
    >
      <input
        name="reason"
        required
        minLength={2}
        maxLength={500}
        autoFocus
        placeholder={t('举报理由，仅管理员可见', 'Reason, seen by admins only')}
      />
      <button>{t('提交', 'Send')}</button>
      <button type="button" onClick={() => set(false)}>
        ×
      </button>
    </form>
  ) : (
    <button
      type="button"
      className="link report-user"
      title={t('举报这个用户', 'Report this user')}
      onClick={() => auth() && set(true)}
    >
      <Flag size={14} />
      {t('举报', 'Report')}
    </button>
  )
}
const actionLabels = {
  takedown: ['下架内容', 'Took down content'],
  restore: ['恢复内容', 'Restored content'],
  delete: ['删除内容', 'Deleted content'],
  refund: ['退回悬赏', 'Refunded a bounty'],
  credits: ['调整信用分', 'Adjusted credits'],
  clear: ['判定不是垃圾', 'Ruled not spam'],
  quality: ['判定质量不足', 'Ruled low quality'],
  penalize: ['确认垃圾并处罚', 'Confirmed spam'],
  dismiss: ['驳回举报', 'Dismissed a report'],
  redact: ['隐藏被举报内容', 'Hid reported content'],
  uphold: ['维持处理', 'Upheld a decision'],
  ban: ['封禁用户', 'Banned a user'],
  unban: ['解封用户', 'Unbanned a user'],
}
function ReviewItem({ item, children }) {
  const { t } = useApp()
  const href = item.event ? '/work/' + item.event : '/post/' + item.post
  return (
    <article className="review-item">
      <a className="review-title" href={href}>
        {item.title || t('（无标题）', '(untitled)')}
      </a>
      {item.event > 0 && <small className="muted">{t('一份成果', 'A result')}</small>}
      {item.body && <p>{item.body}</p>}
      <div className="row review-meta">
        {item.author && (
          <a className="row" href={'/user/' + item.author.id}>
            <Avatar user={item.author} size={22} />
            {item.author.name}
          </a>
        )}
        <span className="muted">
          {t('高声誉踩 ', 'High-rep downvotes ') + item.down + t(' · 赞 ', ' · likes ') + item.up}
        </span>
      </div>
      {children}
    </article>
  )
}
export function Transparency() {
  const { t, run, auth, home } = useApp()
  const [tab, setTab] = React.useState('stats')
  const [offset, setOffset] = React.useState(0)
  const [version, bump] = React.useState(0)
  const { data: d, error } = useData('transparency?tab=' + tab + '&offset=' + offset, version)
  const pick = (next) => {
    setTab(next)
    setOffset(0)
  }
  const tabs = [
    ['stats', t('全站数据', 'Site data')],
    ['board', t('声誉榜', 'Reputation')],
    ['review', t('待审内容', 'Review queue')],
  ]
  const vote = (item, emoji) =>
    auth() &&
    run(async () => {
      await api('posts/' + item.post + '/vote', { id: item.event, emoji })
      bump((n) => n + 1)
    })
  const decide = (item, action) =>
    run(async () => {
      await api('admin/reports/' + item.id, { action })
      bump((n) => n + 1)
    })
  const paging = (size) =>
    (offset > 0 || d.more) && (
      <div className="paging row">
        <button className="outline" disabled={!offset} onClick={() => setOffset(offset - size)}>
          {t('上一页', 'Previous')}
        </button>
        <span className="page-num">{offset / size + 1}</span>
        <button className="outline" disabled={!d.more} onClick={() => setOffset(offset + size)}>
          {t('下一页', 'Next')}
        </button>
      </div>
    )
  const s = d?.stats
  return (
    <Page title={t('透明度中心', 'Transparency')}>
      <div className="tabs transparency-tabs">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => pick(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'review' && error ? (
        <p className="review-locked">
          {home.me
            ? t(
                '声誉 {0} 以上的成员在这里处理被踩和有争议的内容。多帮别人、被采纳，声誉就会涨。',
                'Members with reputation {0} or more handle downvoted and disputed content here. Help others and get accepted to raise yours.',
              ).replace('{0}', home.rules.reputation)
            : t('登录后查看。', 'Sign in to see this.')}
        </p>
      ) : !d || d.tab !== tab ? (
        <Status error={error} />
      ) : tab === 'stats' ? (
        <div className="flow transparency">
          <dl className="site-headline">
            {[
              [t('累计悬赏', 'Total bounty'), s.bounty],
              [t('进行中的悬赏', 'Open bounty'), s.open],
              [t('成员', 'Members'), s.users],
            ].map(([label, value]) => (
              <div key={label}>
                <dd>{value}</dd>
                <dt>{label}</dt>
              </div>
            ))}
          </dl>
          <div className="site-groups">
            {[
              [
                t('结算', 'Settlement'),
                [
                  [t('已付给帮助者', 'Paid to helpers'), s.paid],
                  [t('采纳', 'Accepted'), s.accepted],
                  [t('也有帮助', 'Also helpful'), s.helpful],
                  [t('到期平分', 'Split at deadline'), s.split],
                  [t('悬赏退回', 'Refunded'), s.returned],
                ],
              ],
              [
                t('社区', 'Community'),
                [
                  [t('求助 / 成果', 'Requests / results'), s.posts + ' / ' + s.works],
                  [t('高声誉成员', 'High reputation'), s.high],
                  [t('确认的垃圾', 'Confirmed spam'), s.spam],
                  [t('等管理员判', 'Awaiting admin'), s.waiting],
                ],
              ],
            ].map(([title, rows]) => (
              <section key={title} className="site-group">
                <h3>{title}</h3>
                <dl>
                  {rows.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <section className="admin-log">
            <h3>{t('管理记录', 'Admin log')}</h3>
            {!d.log.length && <small className="muted-empty">{t('暂无记录', 'Nothing yet')}</small>}
            <ul>
              {d.log.map((l) => (
                <li key={l.id} className="row">
                  <span>{t(...(actionLabels[l.action] || [l.action, l.action]))}</span>
                  {l.post && <a href={'/post/' + l.post}>{t('查看', 'View')}</a>}
                  <span className="end">
                    <When at={l.created} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : tab === 'board' ? (
        <div className="flow transparency">
          <p className="muted">
            {t('声誉 {0} 以上是高声誉，踩才算数。', 'Reputation {0} or more counts as high.').replace(
              '{0}',
              d.high,
            )}
          </p>
          <ol className="leaderboard">
            {d.people.map((p) => (
              <li key={p.user.id}>
                <span className="rank">{p.rank}</span>
                <a className="row" href={'/user/' + p.user.id}>
                  <Avatar user={p.user} size={36} />
                  <b>{p.user.name}</b>
                </a>
                <span className="end board-numbers">
                  <strong>{Math.round(p.reputation)}</strong>
                  <small>{t('被采纳 ', 'Accepted ') + p.accepted}</small>
                </span>
              </li>
            ))}
          </ol>
          {!d.people.length && <small className="muted-empty">{t('暂无', 'No one yet')}</small>}
          {paging(20)}
        </div>
      ) : (
        <div className="flow transparency">
          <section>
            <h3>{t('被踩过的内容', 'Downvoted content')}</h3>
            <p className="muted">
              {t(
                '有高声誉成员踩过、还没到自动隐藏的内容。你觉得该留就赞，是垃圾就踩：没人赞时 {0} 个高声誉的踩会自动隐藏。',
                'Downvoted by a high-reputation member but not hidden yet. Like it to keep it, or downvote spam: {0} high-reputation downvotes hide content nobody liked.',
              ).replace('{0}', home.rules.threshold)}
            </p>
            {!d.voted.length && (
              <small className="muted-empty">{t('暂时没有', 'Nothing right now')}</small>
            )}
            {d.voted.map((item) => (
              <ReviewItem key={item.post + '-' + item.event} item={item}>
                {item.own ? (
                  <small className="muted">{t('这是你的内容', 'This is yours')}</small>
                ) : (
                  <div className="row review-actions">
                    <button
                      type="button"
                      className="outline"
                      aria-pressed={item.mine === 1}
                      onClick={() => vote(item, item.mine === 1 ? null : item.keep)}
                    >
                      {item.keep + ' ' + t('该留', 'Keep')}
                    </button>
                    <button
                      type="button"
                      className="outline"
                      aria-pressed={item.mine === -1}
                      onClick={() => vote(item, item.mine === -1 ? null : item.spam)}
                    >
                      {item.spam + ' ' + t('是垃圾', 'Spam')}
                    </button>
                  </div>
                )}
              </ReviewItem>
            ))}
          </section>
          <section>
            <h3>{t('等管理员判', 'Awaiting an admin')}</h3>
            <p className="muted">
              {t(
                '自动隐藏的内容和有赞又有踩的争议内容。确认是垃圾扣 {0} 信用分和 {1} 声誉。',
                'Content hidden automatically, and disputed content with likes and downvotes. Confirmed spam costs {0} credits and {1} reputation.',
              )
                .replace('{0}', home.rules.postPenalty)
                .replace('{1}', home.rules.repPenalty / 10)}
            </p>
            {!d.waiting.length && (
              <small className="muted-empty">{t('暂时没有', 'Nothing right now')}</small>
            )}
            {d.waiting.map((item) => (
              <ReviewItem key={item.id} item={item}>
                <div className="row review-actions">
                  <span className={item.disputed ? 'badge' : 'badge warn'}>
                    {item.disputed ? t('有争议', 'Disputed') : t('已自动隐藏', 'Hidden')}
                  </span>
                  {d.admin && (
                    <>
                      <button type="button" className="outline" onClick={() => decide(item, 'clear')}>
                        {t('不是垃圾', 'Not spam')}
                      </button>
                      <button type="button" className="danger" onClick={() => decide(item, 'penalize')}>
                        {t('确认是垃圾', 'Confirm spam')}
                      </button>
                    </>
                  )}
                </div>
              </ReviewItem>
            ))}
          </section>
        </div>
      )}
    </Page>
  )
}
