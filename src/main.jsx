import { Gallery, Work, Transparency } from './community'
import { Images, ChartNoAxesColumn } from 'lucide-react'
import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Compass,
  PanelsTopLeft,
  Bookmark,
  Search,
  Plus,
  Bell,
  Globe,
  ChevronDown,
  ArrowUpRight,
  MessageCircle,
  ArrowDownWideNarrow,
  SlidersHorizontal,
  Activity,
  Flame,
  X,
  Check,
  Layers,
  Coins,
  HeartHandshake,
  ArrowRight,
  LogOut,
  UserRound,
  CircleHelp,
  Inbox,
} from 'lucide-react'
import {
  Context,
  api,
  useData,
  useApp,
  Status,
  Avatar,
  Person,
  When,
  Reward,
  State,
  Save,
  Dialog,
  Stream,
} from './common'
import { Detail, NewPost, Account, Profile, Login, Help } from './panels'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './round.css'
const nav = [
  ['explore', Compass, '探索广场', 'Explore'],
  ['gallery', Images, '成果展厅', 'Showcase'],
  ['mine', PanelsTopLeft, '我的协作', 'Workspace'],
  ['saved', Bookmark, '我的收藏', 'Saved'],
]
const tabs = [
  ['', Layers, '全部需求', 'All requests'],
  ['paid', Coins, '有悬赏', 'Bounties'],
  ['free', HeartHandshake, '免费协作', 'Volunteer'],
]
const sorts = [
  ['', '最新发布', 'Newest'],
  ['hot', '最多互动', 'Most active'],
  ['price', '最高悬赏', 'Top bounty'],
  ['match', '为我匹配', 'For me'],
]
const states = [
  ['', '全部状态', 'All statuses'],
  ['open', '开放中', 'Open'],
  ['done', '已结束', 'Closed'],
  ['cancelled', '已取消', 'Cancelled'],
]
const methods = [
  ['', '全部方式', 'All methods'],
  ['direct', '自主交易', 'Direct'],
  ['escrow', '平台担保（测试）', 'Escrow (test)'],
]
const preferences = (() => {
  try {
    return window.localStorage
  } catch {
    return {}
  }
})()
const initial = location.pathname.match(/^\/(zh|en)\/(post|work|user)\/(\d+)$/)
function currentRoute() {
  return (
    location.hash.slice(1) ||
    location.pathname.match(/^\/(?:zh|en)\/((?:post|work|user)\/\d+)$/)?.[1] ||
    ''
  )
}
function App() {
  const [en, setEn] = useState(initial ? initial[1] === 'en' : preferences.lang === 'en'),
    t = (zh, eng) => (en ? eng : zh)
  const [home, setHome] = useState(),
    [err, setError] = useState(''),
    [revision, revise] = useState(0)
  const [route, setRoute] = useState(currentRoute()),
    [scope, setScope] = useState('explore')
  const [menu, open] = useState(''),
    [q, search] = useState(''),
    [tag, filterTag] = useState(''),
    [toast, show] = useState(''),
    [busy, lock] = useState(false)
  const timer = useRef(),
    pending = useRef(false),
    input = useRef()
  const [view, id] = route.split('/')
  const refresh = () => revise((n) => n + 1)
  const go = (hash) => {
    open('')
    if (!hash) {
      if (location.pathname !== '/' || location.hash) history.pushState(null, '', '/')
      setRoute('')
    } else location.hash = hash
  }
  const close = () => go('')
  const notify = (message) => {
    clearTimeout(timer.current)
    show(message)
    timer.current = setTimeout(() => show(''), 3400)
  }
  function auth() {
    if (home.me) return true
    go('login')
    return false
  }
  async function run(fn, message) {
    if (pending.current) return
    pending.current = true
    lock(true)
    try {
      await fn()
      if (message) notify(message)
      refresh()
    } catch (e) {
      notify(e.message)
    } finally {
      pending.current = false
      lock(false)
    }
  }
  useEffect(() => {
    const change = () => {
      setRoute(currentRoute())
      open('')
      show('')
    }
    const click = (e) => {
      if (!e.target.closest('.dropdown')) open('')
    }
    const keyboard = (e) => {
      if (e.key === '/' && !e.target.closest('input,textarea,select,dialog')) {
        e.preventDefault()
        input.current?.focus()
      }
      if (e.key === 'Escape') open('')
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('popstate', change)
    document.addEventListener('click', click)
    document.addEventListener('keydown', keyboard)
    const tick = setInterval(() => {
      if (!document.hidden) refresh()
    }, 30000)
    return () => {
      removeEventListener('hashchange', change)
      removeEventListener('popstate', change)
      document.removeEventListener('click', click)
      document.removeEventListener('keydown', keyboard)
      clearInterval(tick)
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'zh-CN'
    preferences.lang = en ? 'en' : 'zh'
    if (!initial) document.title = t('OwQ · 开放协作社区', 'OwQ · Open collaboration')
  }, [en])
  useEffect(() => {
    let valid = true
    async function load() {
      let data = await api('home')
      if (data.demo && !data.me && !preferences.noDemo && valid) {
        await api('auth/demo', {})
        data = await api('home')
      }
      if (valid) {
        setHome(data)
        setError('')
      }
    }
    load().catch((e) => valid && setError(e.message))
    return () => {
      valid = false
    }
  }, [revision])
  function navigate(key) {
    if (key !== 'explore' && !auth()) return
    setScope(key)
    search('')
    filterTag('')
    close()
    window.scrollTo(0, 0)
  }
  function tagClick(s) {
    navigate('explore')
    filterTag(s)
  }
  async function logout() {
    preferences.noDemo = '1'
    await api('auth/logout', {})
    location.replace('/')
    location.reload()
  }
  const ctx = { en, t, home, revision, run, auth, notify, go, close, menu, open, busy, tagClick }
  if (!home)
    return (
      <Context.Provider value={ctx}>
        <Status error={err} />
      </Context.Provider>
    )
  const { me, inbox, demo } = home
  const panels = {
    gallery: (
      <Dialog wide title={t('成果展厅', 'Showcase')}>
        <Gallery />
      </Dialog>
    ),
    transparency: <Transparency />,
    work: <Work id={id} Detail={Detail} />,
    post: <Detail id={id} />,
    new: me ? <NewPost /> : <Login />,
    help: <Help />,
    account: me ? <Account /> : <Login />,
    user: <Profile id={id} />,
    login: <Login />,
    recent: (
      <Dialog title={t('社区动态', 'Community activity')}>
        <Stream rows={home.recent} />
      </Dialog>
    ),
    inbox: (
      <Dialog title={t('通知', 'Notifications')}>
        <Stream rows={inbox} />
      </Dialog>
    ),
  }
  return (
    <Context.Provider value={ctx}>
      <div className={busy ? 'busy' : ''}>
        <header>
          <div className="container header row">
            <a
              href="/"
              className="brand"
              onClick={(e) => {
                e.preventDefault()
                navigate('explore')
              }}
            >
              <img width="88" src="/mark.svg" alt="OwQ" />
            </a>
            <nav>
              {nav.map(([key, Icon, zh, eng]) => (
                <button
                  key={key}
                  className={scope === key ? 'selected' : ''}
                  onClick={() => (key === 'gallery' ? go(key) : navigate(key))}
                >
                  <Icon size={18} />
                  {t(zh, eng)}
                </button>
              ))}
            </nav>
            <label className="search row">
              <Search size={17} />
              <input
                type="search"
                ref={input}
                value={q}
                maxLength={120}
                placeholder={t('搜索需求、标签…', 'Search requests…')}
                onChange={(e) => search(e.target.value)}
              />
              {!q && <kbd>/</kbd>}
            </label>
            <div className="tools row">
              <button
                className="ico"
                title={t('切换到 English', '切换到中文')}
                onClick={() => setEn(!en)}
              >
                <Globe size={20} />
              </button>
              <button
                className="ico bell"
                title={t('通知', 'Notifications')}
                onClick={() => {
                  if (auth()) {
                    go('inbox')
                    run(() => api('seen', {}))
                  }
                }}
              >
                <Bell size={20} />
                {inbox.some((e) => e.created > me?.seen) && <i />}
              </button>
              {me ? (
                <Drop
                  name="account"
                  className="avatarButton"
                  label={
                    <>
                      <Avatar size={34} user={me} />
                      <ChevronDown size={15} />
                    </>
                  }
                >
                  <div className="menuTitle">
                    {me.name}
                    {demo && me.name.startsWith('Mika_') && (
                      <small>{t('临时体验账户', 'Temporary demo')}</small>
                    )}
                  </div>
                  <a href={'#user/' + me.id}>
                    <UserRound size={16} />
                    {t('贡献记录', 'Contributions')}
                  </a>
                  <a href="#account">
                    <SlidersHorizontal size={16} />
                    {t('账户设置', 'Account settings')}
                  </a>
                  <a href="#transparency">
                    <ChartNoAxesColumn size={16} />
                    {t('透明度中心', 'Transparency')}
                  </a>
                  <a href="#help">
                    <CircleHelp size={16} />
                    {t('协作指南', 'How it works')}
                  </a>
                  <button onClick={() => run(logout)}>
                    <LogOut size={16} />
                    {t('退出登录', 'Sign out')}
                  </button>
                </Drop>
              ) : (
                <button className="primary small" onClick={() => go('login')}>
                  {t('登录', 'Sign in')}
                </button>
              )}
            </div>
          </div>
        </header>
        <main className="container">
          {scope === 'explore' && !q && !tag ? (
            <section className="hero">
              <h1>
                {t(
                  <>
                    有个想法？<em>一起做吧！</em>
                  </>,
                  <>
                    Got an idea? <em>Let’s build!</em>
                  </>,
                )}
              </h1>
              <p>
                {t(
                  '分享你的难题，和世界各地的人一起用 AI 解决它。',
                  'Share a challenge. Help each other solve it with AI.',
                )}
              </p>
              <div className="row">
                <button className="primary" onClick={() => go('new')}>
                  <Plus size={19} />
                  {t('发布需求', 'Post request')}
                </button>
                <a href="#help">
                  {t('如何运作', 'How it works')}
                  <ArrowUpRight size={16} />
                </a>
              </div>
            </section>
          ) : (
            <div className="pageTitle row">
              <h2>
                {q
                  ? t('搜索结果', 'Search results')
                  : tag
                    ? '# ' + tag
                    : t(...nav.find((n) => n[0] === scope).slice(2))}
              </h2>
              {(q || tag) && (
                <button
                  className="ico"
                  onClick={() => {
                    search('')
                    filterTag('')
                  }}
                >
                  <X size={17} />
                </button>
              )}
              <button className="primary end" onClick={() => go('new')}>
                <Plus size={18} />
                {t('发布需求', 'Post request')}
              </button>
            </div>
          )}
          {err && <small>{err}</small>}
          <div className="grid">
            <Feed key={scope + tag} scope={scope} q={q} tag={tag} />
            <aside>
              <Gallery short />
              <section className="panel">
                <div className="row sideHead">
                  <Activity size={19} />
                  <h3>{t('社区动态', 'Community activity')}</h3>
                  <i className="pulse end" />
                </div>
                <Stream
                  rows={home.recent
                    .filter((e, i, rows) => rows.findIndex((r) => r.post === e.post) === i)
                    .slice(0, 4)}
                />
                <a className="all" href="#recent">
                  {t('查看全部动态', 'All activity')} <ArrowRight size={15} />
                </a>
              </section>
              {home.tags.length > 0 && (
                <section className="panel">
                  <div className="row sideHead">
                    <Flame size={19} />
                    <h3>{t('热门标签', 'Popular tags')}</h3>
                  </div>
                  <div className="wrap hot">
                    {home.tags.map(([s]) => (
                      <button key={s} onClick={() => tagClick(s)}>
                        <span>#</span>
                        {s}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <footer>
                <a className="link" href="#transparency">
                  {t('透明度中心', 'Transparency')}
                </a>{' '}
                · © OwQ · <a href="#help">{t('协作指南', 'How it works')}</a>
                {demo && t(' · 演示环境', ' · Demo')}
              </footer>
            </aside>
          </div>
        </main>
        {Object.hasOwn(panels, view) && <React.Fragment key={route}>{panels[view]}</React.Fragment>}
        {toast && <Notice message={toast} />}
      </div>
    </Context.Provider>
  )
}
function Notice({ message }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showPopover()
  }, [message])
  return (
    <div className="notice" ref={ref} role="status" popover="manual">
      {message}
    </div>
  )
}
function Drop({ name, label, children, className = '' }) {
  const { menu, open, t } = useApp()
  return (
    <div className="dropdown">
      <button
        className={className}
        aria-label={
          { account: t('账户菜单', 'Account'), sort: t('排序', 'Sort'), filter: t('筛选', 'Filter') }[
            name
          ]
        }
        aria-expanded={menu === name}
        onClick={() => open(menu === name ? '' : name)}
      >
        {label}
      </button>
      {menu === name && (
        <div className={'menu ' + name} onClick={() => open('')}>
          {children}
        </div>
      )}
    </div>
  )
}
function Feed({ scope, q, tag }) {
  const { t } = useApp()
  const [tab, setTab] = useState(''),
    [sort, order] = useState(''),
    [status, state] = useState(''),
    [method, setMethod] = useState(''),
    [offset, page] = useState(0)
  const [term, setTerm] = useState(q)
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(q.trim())
      page(0)
    }, 200)
    return () => clearTimeout(timer)
  }, [q])
  const { data, error } = useData(
    'posts?' + new URLSearchParams({ tab: method || tab, sort, status, offset, q: term, tag, scope }),
  )
  function choices(list, current, setter) {
    return list.map(([key, zh, en]) => (
      <button
        key={key}
        className={current === key ? 'on' : ''}
        onClick={() => {
          setter(key)
          page(0)
        }}
      >
        {t(zh, en)}
        {key === current && <Check size={15} className="end" />}
      </button>
    ))
  }
  return (
    <section className="feed">
      <div className="bar row">
        <div className="tabs">
          {tabs.map(([key, I, zh, en]) => (
            <button
              key={key}
              onClick={() => {
                setTab(key)
                setMethod('')
                page(0)
              }}
              className={tab === key ? 'selected' : ''}
            >
              <I size={17} />
              {t(zh, en)}
            </button>
          ))}
        </div>
        <div className="row end options">
          <Drop
            name="sort"
            label={
              <>
                <ArrowDownWideNarrow size={17} />
                <span>{t(...sorts.find((s) => s[0] === sort).slice(1))}</span>
                <ChevronDown size={14} />
              </>
            }
          >
            {choices(sorts, sort, order)}
          </Drop>
          <Drop
            name="filter"
            className={status || method ? 'on' : ''}
            label={
              <>
                <SlidersHorizontal size={16} />
                <span>{t('筛选', 'Filter')}</span>
              </>
            }
          >
            {choices(states, status, state)}
            <hr />
            {choices(methods, method, (x) => {
              setMethod(x)
              setTab(x ? 'paid' : '')
            })}
          </Drop>
        </div>
      </div>
      {sort === 'match' && (
        <p className="muted">
          {t(
            '根据你最近参与的标签匹配，暂无记录时按时间排序。',
            'Matches your recent collaboration tags. Newest first without history.',
          )}
        </p>
      )}
      {!data ? (
        <Status error={error} />
      ) : (
        <>
          {data.items.map((p) => (
            <Card key={p.id} p={p} />
          ))}
          {!data.items.length && (
            <div className="empty panel">
              <Inbox size={30} />
              {t('暂无符合条件的需求', 'No requests here yet')}
            </div>
          )}
          {(data.more || offset > 0) && (
            <div className="paging row">
              <button
                disabled={!offset}
                className="outline"
                onClick={() => {
                  page(offset - 10)
                  window.scrollTo(0, 0)
                }}
              >
                {t('上一页', 'Previous')}
              </button>
              {offset / 10 + 1}
              <button
                disabled={!data.more}
                className="outline"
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
      )}
    </section>
  )
}
function Card({ p }) {
  const { t, go, tagClick } = useApp()
  return (
    <article
      className="panel card"
      onClick={(e) => {
        if (!e.target.closest('a,button') && !window.getSelection().toString()) go('post/' + p.id)
      }}
    >
      <div className="row meta">
        <Person user={p.owner} />
        <span>·</span>
        <When at={p.created} />
        <State p={p} />
        {p.recognized > 0 && (
          <span className="ok">
            {p.recognized}
            {t(' 份采纳', ' accepted')}
          </span>
        )}
        <div className="row end">
          <Reward p={p} />
          <Save p={p} />
        </div>
      </div>
      <h2>
        <a href={'#post/' + p.id}>{p.title}</a>
      </h2>
      <p>{p.body}</p>
      <div className="row base">
        <div className="wrap tags">
          {p.tags.map((tag) => (
            <button key={tag} className="tag" onClick={() => tagClick(tag)}>
              {tag}
            </button>
          ))}
        </div>
        <div className="participants end row">
          {!!p.people.length && (
            <div className="stack">
              {p.people.slice(0, 3).map((u) => (
                <Avatar key={u.id} user={u} size={23} />
              ))}
            </div>
          )}
          <span>
            {p.people.length}
            {t(' 人参与', ' joined')}
          </span>
          <span className="comments">
            <MessageCircle size={16} />
            {p.comments}
          </span>
        </div>
      </div>
    </article>
  )
}
createRoot(document.querySelector('#root')).render(<App />)
