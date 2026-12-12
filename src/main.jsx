import { Gallery, Work, Transparency } from './community'
import { Images, ChartNoAxesColumn } from 'lucide-react'
import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bookmark,
  Search,
  Plus,
  Bell,
  Globe,
  ChevronDown,
  MessageCircle,
  ArrowDownWideNarrow,
  SlidersHorizontal,
  Activity,
  X,
  Check,
  LogOut,
  UserRound,
  CircleHelp,
  Compass,
  PanelsTopLeft,
  Send,
} from 'lucide-react'
import {
  OwQ,
  Context,
  RequestBody,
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
import { Detail, Account, Profile, Login, Help } from './panels'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './round.css'
import { Composer } from './composer'
import './home.css'
import './sky.css'
import { Motion } from './sky'
const nav = [
  ['explore', '探索', 'Explore'],
  ['mine', '我的协作', 'Workspace'],
  ['saved', '我的收藏', 'Saved'],
]
const tabs = [
  ['', '全部需求', 'All requests'],
  ['paid', '有悬赏', 'Bounties'],
  ['free', '免费协作', 'Volunteer'],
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
const isPage = (key) => nav.some(([name]) => name === key)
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
    scope = isPage(route) ? route : isPage(history.state?.scope) ? history.state.scope : 'home'
  const [menu, open] = useState(''),
    [q, search] = useState(''),
    [tag, filterTag] = useState(''),
    [toast, show] = useState(''),
    [busy, lock] = useState(false)
  const timer = useRef(),
    pending = useRef(false),
    input = useRef(),
    draft = useRef()
  const [view, id] = route.split('/')
  const refresh = () => revise((n) => n + 1)
  const go = (hash) => {
    open('')
    if (hash === 'home') hash = ''
    if (!hash) {
      if (location.pathname !== '/' || location.hash) history.pushState(null, '', '/')
      setRoute('')
    } else {
      const page = isPage(hash)
      history.pushState({ scope: page ? hash : scope }, '', '/#' + hash)
      setRoute(hash)
    }
  }
  const close = () => go(scope)
  const notify = (message) => {
    clearTimeout(timer.current)
    show(message)
    timer.current = setTimeout(() => show(''), 3400)
  }
  const [prompt, ask] = useState(null)
  function auth(resume) {
    if (home.me) return true
    ask({ resume, route })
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
      ask(null)
      setRoute(currentRoute())
      open('')
      show('')
      if (location.hash && !history.state?.scope && !isPage(currentRoute()))
        history.replaceState({ scope }, '', location.href)
    }
    const click = (e) => {
      if (!e.target.closest('.dropdown')) open('')
    }
    const keyboard = (e) => {
      if (
        e.key === '/' &&
        !e.isComposing &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.target.closest('input,textarea,select,dialog')
      ) {
        e.preventDefault()
        open('')
        const target = scope === 'home' ? draft : input
        target.current?.focus()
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
  }, [scope])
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
    if (['mine', 'saved'].includes(key) && !auth(() => go(key))) return
    search('')
    filterTag('')
    go(key)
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
        <Gallery initial={q} />
      </Dialog>
    ),
    transparency: <Transparency />,
    work: <Work id={id} Detail={Detail} />,
    post: <Detail id={id} />,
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
      <div className={(busy ? 'shell busy' : 'shell') + (scope === 'home' ? ' welcome' : '')}>
        <header className="mast row">
          <a
            className="home-link"
            href="/"
            aria-label={t('OwQ 首页', 'OwQ home')}
            onClick={(e) => {
              e.preventDefault()
              navigate('home')
            }}
          >
            <img width="72" src="/mark.svg" alt="OwQ" />
          </a>
          <nav aria-label={t('主要导航', 'Main navigation')}>
            {[nav[0], ['home', '发布', 'Create'], nav[1]].map(([key, zh, eng]) => (
              <button
                key={key}
                aria-current={scope === key ? 'page' : undefined}
                onClick={() => navigate(key)}
              >
                {key === 'explore' ? (
                  <Compass size={18} />
                ) : key === 'home' ? (
                  <Send size={17} />
                ) : (
                  <PanelsTopLeft size={18} />
                )}
                {t(zh, eng)}
              </button>
            ))}
          </nav>
          <div className="tools row end">
            {me && (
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
            )}
            {me ? (
              <Drop name="account" className="avatarButton" label={<Avatar size={32} user={me} />}>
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
                <button onClick={() => navigate('saved')}>
                  <Bookmark size={16} />
                  {t('我的收藏', 'Saved')}
                </button>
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
        </header>
        <main className="landing" hidden={scope !== 'home'}>
          <Composer input={draft} visible={scope === 'home'} />
        </main>
        {scope !== 'home' && (
          <main className="directory">
            <div className="row pageTitle">
              <h1>{t(...nav.find((n) => n[0] === scope).slice(1))}</h1>
              <button className="primary end" onClick={() => navigate('home')}>
                <Plus size={17} />
                {t('发布需求', 'Post request')}
              </button>
            </div>
            <div className="row browse">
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

              <button onClick={() => go('gallery')}>
                <Images size={17} />
                {t('成果展厅', 'Showcase')}
              </button>
              <button onClick={() => go('recent')}>
                <Activity size={17} />
                {t('社区动态', 'Activity')}
              </button>
              <button onClick={() => navigate('saved')}>
                <Bookmark size={17} />
                {t('我的收藏', 'Saved')}
              </button>
            </div>
            {tag && (
              <button className="tag" onClick={() => filterTag('')}>
                # {tag}
                <X size={15} />
              </button>
            )}
            <Feed
              key={scope + tag}
              scope={scope}
              q={q}
              tag={tag}
              navigate={navigate}
              onClear={() => {
                search('')
                filterTag('')
              }}
            />
          </main>
        )}
        {err && <small role="alert">{err}</small>}
        {scope === 'home' && <Motion />}
        <footer className="foot">
          <a href="#help">{t('协作指南', 'How it works')}</a>
          <a href="#transparency">{t('透明度中心', 'Transparency')}</a>
          <button title={t('切换到 English', '切换到中文')} onClick={() => setEn(!en)}>
            <Globe size={15} />
            {t('简体中文', 'English')}
          </button>
        </footer>
        {Object.hasOwn(panels, view) && <React.Fragment key={route}>{panels[view]}</React.Fragment>}
        {prompt && prompt.route === route && !me && (
          <Login
            dismiss={() => ask(null)}
            done={() => {
              ask(null)
              prompt.resume?.()
            }}
          />
        )}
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
function Feed({ scope, q, tag, navigate, onClear }) {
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
  const filtered = term || tag || tab || status || method
  function resetFilters() {
    setTab('')
    state('')
    setMethod('')
    page(0)
    onClear()
  }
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
          {tabs.map(([key, zh, en]) => (
            <button
              key={key}
              onClick={() => {
                setTab(key)
                setMethod('')
                page(0)
              }}
              aria-pressed={tab === key}
              className={tab === key ? 'selected' : ''}
            >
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
            <div className="empty">
              <OwQ expression="rest" />
              {filtered ? (
                <>
                  {t('没找到符合条件的需求', 'No matches for this search')}
                  <button className="outline small" onClick={resetFilters}>
                    {t('清除筛选', 'Clear filters')}
                  </button>
                </>
              ) : scope === 'explore' ? (
                t('发布社区的第一条需求吧', 'Be the first to post a request')
              ) : (
                <>
                  {scope === 'mine'
                    ? t('你还没有参与协作', 'No collaborations yet')
                    : t('你还没有收藏需求', 'No saved requests yet')}
                  <button className="outline small" onClick={() => navigate('explore')}>
                    {t('去探索', 'Explore requests')}
                  </button>
                </>
              )}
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
      <RequestBody p={p} />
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
