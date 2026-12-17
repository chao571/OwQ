import { useLanguage } from './locale'
import { languages } from '../shared/locales.js'
import { Translation } from './translation'
import { Cushion } from './cushion'
import { savedLook } from './face'
import { Assistant } from './assistant'
import { Fluid } from './fluid'
import { selectAdjacent } from './motion'
import { captureCard, clearCardBridge } from './transition'
import { Reactions } from './reactions'
import { Messages } from './messages'
import { Wishes, Gallery, Work, Transparency, useMotionPreference } from './community'
import { ChartNoAxesColumn, ShieldCheck } from 'lucide-react'
import { Admin } from './admin'
import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bookmark,
  Search,
  Plus,
  ChevronDown,
  ArrowDownWideNarrow,
  SlidersHorizontal,
  X,
  Check,
  LogOut,
  UserRound,
  CircleHelp,
  Sun,
  Moon,
} from 'lucide-react'
import { OwQ } from './face'
import {
  Context,
  RequestBody,
  api,
  useData,
  useApp,
  Status,
  Avatar,
  Reward,
  State,
  Page,
  Stream,
} from './common'
import { Detail, Account, Profile, Login, Help } from './panels'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/noto-sans-sc/index.css'
import './style.css'
import './round.css'
import { Composer } from './composer'
import './home.css'
import { returnedAction, ProviderLogin, oauthMessage } from './session'
import { Pause, Play, ArrowLeft, ArrowUpRight } from 'lucide-react'
import './stage.css'
import './showcase.css'
import './mochi.css'
import './pillow.css'
import './upgrades.css'
import './dark.css'
const nav = [
  ['explore', '探索', 'Explore'],
  ['mine', '我的协作', 'Workspace'],
  ['saved', '我的收藏', 'Saved'],
]
const pageTitles = {
  ...Object.fromEntries(nav.map(([key, zh, en]) => [key, [zh, en]])),
  gallery: ['成果展厅', 'Showcase'],
  recent: ['许愿', 'Wishes'],
  help: ['协作与信用规则', 'Credit rules'],
  transparency: ['协作与信用规则', 'Credit rules'],
  inbox: ['通知', 'Notifications'],
  account: ['账户设置', 'Account settings'],
  admin: ['管理后台', 'Admin'],
  login: ['登录', 'Sign in'],
}
const tabs = [
  ['', '全部需求', 'All requests'],
  ['active', '可认领', 'Available'],
  ['answered', '已有成果', 'Answered'],
]
const sorts = [
  ['', '最新发布', 'Newest'],
  ['hot', '最多互动', 'Most active'],
  ['bounty', '最高悬赏', 'Top bounty'],
  ['match', '为我匹配', 'For me'],
]
const states = [
  ['', '全部状态', 'All statuses'],
  ['open', '开放中', 'Open'],
  ['done', '已结束', 'Closed'],
  ['cancelled', '已取消', 'Cancelled'],
]
const preferences = (() => {
  try {
    return window.localStorage
  } catch {
    return {}
  }
})()
const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
function savedThemePref() {
  const saved = preferences['owq-theme']
  // 深色是 OwQ 的标准外观；访客自己切换过浅色才用浅色。
  return saved === 'light' || saved === 'system' ? saved : 'dark'
}
function resolveTheme(pref) {
  return pref === 'system' ? (darkQuery?.matches ? 'dark' : 'light') : pref
}
function applyTheme(resolved) {
  document.documentElement.dataset.theme = resolved
  if (document.body) document.body.style.background = resolved === 'dark' ? '#0b0d12' : ''
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0c0e13' : '#e9effb')
}
applyTheme(resolveTheme(savedThemePref()))
const isPage = (key) => nav.some(([name]) => name === key)
const initial = location.pathname.match(/^\/(zh|en)\/(post|work|user)\/(\d+)$/)
function currentRoute() {
  const old = location.hash.slice(1)
  if (
    /^(?:(?:post|work|user)\/\d+|mine|explore|saved|account|admin|transparency|help|recent|gallery|inbox|login)$/.test(
      old,
    )
  )
    history.replaceState(null, '', '/' + old)
  return location.pathname
    .replace(/^\/(en|zh)\//, '/')
    .slice(1)
    .replace(/\/$/, '')
}
function Invite({ id }) {
  const { home, auth, t, run, go } = useApp()
  const [failed, set] = useState(false)
  function join() {
    run(async () => {
      try {
        const r = await api('invite/' + id, {})
        go('post/' + r.id, true)
      } catch (e) {
        set(true)
        throw e
      }
    })
  }
  useEffect(() => {
    if (home.me) join()
  }, [home.me?.id])
  return (
    <Page title={t('私有邀请', 'Private invitation')}>
      {failed ? (
        t('邀请已失效', 'Expired invitation')
      ) : home.me ? (
        '…'
      ) : (
        <Fluid className="primary" onClick={() => auth()}>
          {t('登录并加入', 'Sign in to join')}
        </Fluid>
      )}
    </Page>
  )
}
function Home({ input, navigate }) {
  const { t, resume } = useApp()
  const [composing, set] = useState(!!resume?.draft)
  return (
    <main className="landing" data-mode={composing ? 'compose' : 'browse'}>
      <Composer input={input} composing={composing} mode={set} />
      <div className="shelf" inert={composing}>
        <Wishes composing={composing} />
        <section className="directory landing-feed" inert={composing}>
          <div className="shelf-heading">
            <h2>
              <Cushion name="latest" />
              {t('最新', 'Latest')}
            </h2>
            <Fluid as="a" className="end row" href="/explore">
              {t('全部', 'All')} <ArrowUpRight size={15} />
            </Fluid>
          </div>
          <Feed scope="home" q="" navigate={navigate} onClear={() => {}} />
        </section>
      </div>
    </main>
  )
}
function App({ returned }) {
  const [resume, setResume] = useState(returned)
  const reduced = useMotionPreference()
  const [paused, pause] = useState(preferences['owq-motion'] === 'paused')
  const [themePref, setThemePref] = useState(savedThemePref)
  const [theme, setTheme] = useState(() => resolveTheme(savedThemePref()))
  const { lang, t, picker } = useLanguage(preferences, initial?.[1])
  const [faceIndex, setFaceIndex] = useState(savedLook)
  useEffect(() => {
    const sync = () => {
      const next = resolveTheme(themePref)
      setTheme(next)
      applyTheme(next)
    }
    sync()
    if (themePref !== 'system' || !darkQuery) return
    darkQuery.addEventListener('change', sync)
    return () => darkQuery.removeEventListener('change', sync)
  }, [themePref])
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setThemePref(next)
    preferences['owq-theme'] = next
  }
  const [home, setHome] = useState(),
    [err, setError] = useState(''),
    [revision, revise] = useState(0),
    [inboxVersion, reloadInbox] = useState(0)
  const [route, setRoute] = useState(currentRoute()),
    scope = route || 'home'
  const [menu, open] = useState(''),
    [q, search] = useState(''),
    [toast, show] = useState(''),
    [busy, lock] = useState(false)
  const timer = useRef(),
    pending = useRef(false),
    input = useRef(),
    draft = useRef()
  const [page, id] = route.split('/')
  const view = { settings: 'account', about: 'help', notifications: 'inbox' }[page] || page
  const refresh = () => revise((n) => n + 1)
  const go = (path, replace = false) => {
    open('')
    ask(null)
    setResume(null)
    if (path === 'home') path = ''
    if (!/^(?:post|work)\/\d+/.test(path)) clearCardBridge()
    history[replace ? 'replaceState' : 'pushState'](null, '', '/' + path)
    setRoute(currentRoute())
    window.scrollTo(0, 0)
  }
  const close = () => go('')
  const notify = (message) => {
    clearTimeout(timer.current)
    show(message)
    timer.current = setTimeout(() => show(''), 3400)
  }
  useEffect(() => {
    if (returned?.cancelled) notify(oauthMessage(returned.oauthResult, t))
  }, [])
  const [prompt, ask] = useState(null)
  function auth(resume, action) {
    if (home.me) return true
    ask({ resume, route, action })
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
      clearCardBridge()
      ask(null)
      setResume(null)
      setRoute(currentRoute())
      open('')
      show('')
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
        !e.target.closest('input,textarea,select,dialog,[contenteditable]')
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
      if (!document.hidden && !/^(post|work)\//.test(scope)) refresh()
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
    document.documentElement.lang = languages[lang].tag
    // Requests, contributions and profiles name themselves once loaded.
    if (['post', 'work', 'user'].includes(view)) return
    const name = pageTitles[view]
    document.title = name ? t(...name) + ' · OwQ' : t('OwQ · 开放协作社区', 'OwQ · Open collaboration')
  }, [lang, view])
  useEffect(() => {
    let valid = true
    async function load() {
      let data = await api('home')
      if (data.demo && view !== 'login' && !data.me && !preferences.noDemo && valid) {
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
  }, [revision, inboxVersion])
  const notice = () => reloadInbox((n) => n + 1)
  const personal = home?.me?.id && !['post', 'work'].includes(view)
  useEffect(() => {
    if (!personal) return
    const source = new EventSource('/api/stream')
    source.addEventListener('notice', notice)
    const messages = () => (view === 'messages' ? refresh() : notice())
    source.addEventListener('dm', messages)
    source.addEventListener('read', messages)
    source.addEventListener('revoked', () => {
      source.close()
      refresh()
    })
    // Reconcile after a network break and when leaving a request.
    source.addEventListener('ready', messages)
    return () => source.close()
  }, [personal, home?.me?.id, view])
  function navigate(key) {
    if (['mine', 'saved'].includes(key) && !auth(() => go(key))) return
    search('')
    go(key)
    window.scrollTo(0, 0)
  }
  async function logout() {
    preferences.noDemo = '1'
    try {
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith('owq:thread:') || key.startsWith('owq:dm:')) sessionStorage.removeItem(key)
    } catch {}
    await api('auth/logout', {})
    location.replace('/')
    location.reload()
  }
  const ctx = {
    notice,
    refresh,
    resume,
    consume: () => setResume(null),
    paused: paused || reduced,
    lang,
    t,
    home,
    revision,
    run,
    auth,
    notify,
    go,
    close,
    menu,
    open,
    busy,
    faceIndex,
    setFaceIndex,
  }
  if (!home)
    return (
      <Context.Provider value={ctx}>
        <Status error={err} />
      </Context.Provider>
    )
  const { me, inbox, demo } = home
  const panels = {
    messages: me ? <Messages key={me.id} id={id} /> : <Login done={refresh} dismiss={close} />,
    invite: <Invite id={id} />,
    gallery: (
      <Page wide title={t('成果展厅', 'Showcase')}>
        <Gallery initial={q} />
      </Page>
    ),
    transparency: <Transparency />,
    work: <Work id={id} Detail={Detail} />,
    post: <Detail id={id} />,
    help: <Help />,
    account: me ? <Account /> : <Login done={refresh} dismiss={close} />,
    admin: me?.admin ? <Admin /> : me ? <Help /> : <Login done={refresh} dismiss={close} />,
    user: <Profile id={id} />,
    login: me ? <Account /> : <Login />,
    recent: (
      <Page title={t('许愿', 'Wishes')}>
        <Wishes all />
      </Page>
    ),
    inbox: (
      <Page title={t('通知', 'Notifications')}>
        <Stream rows={inbox} icon={<OwQ expression="rest" />} />
      </Page>
    ),
  }
  return (
    <Context.Provider value={ctx}>
      <div
        onClick={(e) => {
          const a = e.target.closest('a')
          if (
            !a ||
            e.defaultPrevented ||
            e.button ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey ||
            a.target ||
            a.origin !== location.origin ||
            a.pathname.startsWith('/api/')
          )
            return
          e.preventDefault()
          const card = a.closest('.work-card, .request-card, .entry')
          if (card && /^\/(?:post|work)\/\d+/.test(a.pathname)) captureCard(card)
          go(a.pathname.slice(1) + a.search)
        }}
        className={busy ? 'shell busy' : 'shell'}
        data-motion={paused ? 'paused' : 'play'}
        data-theme={theme}
      >
        <header className="mast row">
          {scope !== 'home' && (
            <a
              className="home-link"
              href="/"
              aria-label={t('OwQ 首页', 'OwQ home')}
              onClick={(e) => {
                e.preventDefault()
                navigate('home')
              }}
            >
              <OwQ look="frame" expression="idle" />
            </a>
          )}
          <nav aria-label={t('主要导航', 'Main navigation')}>
            {nav.slice(0, 2).map(([key, zh, eng]) => (
              <Fluid
                effect="ink"
                key={key}
                aria-current={scope === key ? 'page' : undefined}
                onClick={() => navigate(key)}
              >
                <Cushion name={key} />
                {t(zh, eng)}
              </Fluid>
            ))}
          </nav>
          <div className="tools row end">
            <Fluid
              className="ico bell theme-btn"
              aria-pressed={theme === 'dark'}
              aria-label={
                theme === 'dark'
                  ? t('切换浅色模式', 'Switch to light mode')
                  : t('切换深色模式', 'Switch to dark mode')
              }
              title={theme === 'dark' ? t('切换浅色模式', 'Light mode') : t('切换深色模式', 'Dark mode')}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={17} />}
            </Fluid>
            {me && (
              <Fluid
                as="a"
                className="ico bell messages-link"
                aria-label={t('私聊', 'Messages')}
                title={t('私聊', 'Messages')}
                href="/messages"
              >
                <Cushion name="chat" />
                {home.dmUnread > 0 && <i />}
              </Fluid>
            )}
            {me && (
              <Fluid
                className="ico bell"
                title={t('通知', 'Notifications')}
                onClick={() => {
                  if (auth()) {
                    go('inbox')
                    run(() => api('seen', {}))
                  }
                }}
              >
                <Cushion name="bell" />
                {inbox.some((e) => e.created > me?.seen) && <i />}
              </Fluid>
            )}
            {me ? (
              <Drop name="account" className="avatarButton" label={<Avatar size={32} user={me} />}>
                <div className="menuTitle">
                  {me.name}
                  {demo && me.name.startsWith('Mika_') && (
                    <small>{t('临时体验账户', 'Temporary demo')}</small>
                  )}
                </div>
                <a href={'/user/' + me.id}>
                  <UserRound size={16} />
                  {t('贡献记录', 'Contributions')}
                </a>
                <button onClick={() => navigate('saved')}>
                  <Bookmark size={16} />
                  {t('我的收藏', 'Saved')}
                </button>
                <a href="/account">
                  <SlidersHorizontal size={16} />
                  {t('账户设置', 'Account settings')}
                </a>
                <button onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                  {theme === 'dark' ? t('浅色模式', 'Light mode') : t('深色模式', 'Dark mode')}
                </button>
                {me.admin && (
                  <a href="/admin">
                    <ShieldCheck size={16} />
                    {t('管理后台', 'Admin')}
                  </a>
                )}
                <a href="/transparency">
                  <ChartNoAxesColumn size={16} />
                  {t('透明度中心', 'Transparency')}
                </a>
                <a href="/help">
                  <CircleHelp size={16} />
                  {t('协作指南', 'How it works')}
                </a>
                <button onClick={() => run(logout)}>
                  <LogOut size={16} />
                  {t('退出登录', 'Sign out')}
                </button>
              </Drop>
            ) : (
              <>
                <ProviderLogin>GitHub</ProviderLogin>
                <Fluid className="primary small" onClick={() => auth()}>
                  {t('登录', 'Sign in')}
                </Fluid>
              </>
            )}
          </div>
        </header>
        {scope === 'home' && <Home input={draft} navigate={navigate} />}
        {isPage(scope) &&
          (['saved', 'mine'].includes(scope) && !me ? (
            <Login />
          ) : (
            <main className="directory">
              <div className="row pageTitle">
                <h1>{t(...nav.find((n) => n[0] === scope).slice(1))}</h1>
                <Fluid className="primary end" onClick={() => navigate('home')}>
                  <Plus size={17} />
                  {t('发布需求', 'Post request')}
                </Fluid>
              </div>
              <div className="row browse">
                <Fluid as="label" effect="field" className="search row">
                  <Search size={17} />
                  <input
                    type="search"
                    ref={input}
                    value={q}
                    maxLength={120}
                    placeholder={t('搜索需求…', 'Search requests…')}
                    onChange={(e) => search(e.target.value)}
                  />
                  {!q && <kbd>/</kbd>}
                </Fluid>

                <Fluid onClick={() => go('gallery')}>
                  <Cushion name="gallery" />
                  {t('成果展厅', 'Showcase')}
                </Fluid>
                <Fluid onClick={() => go('recent')}>
                  <Cushion name="recent" />
                  {t('许愿', 'Wishes')}
                </Fluid>
                <Fluid onClick={() => navigate('saved')}>
                  <Cushion name="saved" />
                  {t('我的收藏', 'Saved')}
                </Fluid>
              </div>
              <Feed
                key={scope}
                scope={scope}
                q={q}
                navigate={navigate}
                onClear={() => {
                  search('')
                }}
              />
            </main>
          ))}
        {err && <small role="alert">{err}</small>}

        {Object.hasOwn(panels, view) && <React.Fragment key={route}>{panels[view]}</React.Fragment>}
        <footer className="foot">
          <a href="/help">{t('协作指南', 'How it works')}</a>
          <a href="/transparency">{t('透明度中心', 'Transparency')}</a>
          <button
            type="button"
            className="theme-switch"
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? t('浅色模式', 'Light mode') : t('深色模式', 'Dark mode')}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            {theme === 'dark' ? t('浅色模式', 'Light mode') : t('深色模式', 'Dark mode')}
          </button>
          {picker}
          <button
            className="motion"
            aria-pressed={paused}
            title={paused ? t('继续动效', 'Play animations') : t('暂停动效', 'Pause animations')}
            onClick={() => {
              pause(!paused)
              preferences['owq-motion'] = paused ? 'playing' : 'paused'
            }}
          >
            {paused ? <Play size={14} /> : <Pause size={14} />}{' '}
            {paused ? t('继续动效', 'Play animations') : t('暂停动效', 'Pause animations')}
          </button>
        </footer>
        {prompt && prompt.route === route && !me && (
          <Login
            action={prompt.action}
            dismiss={() => ask(null)}
            done={() => {
              ask(null)
              if (prompt.resume) setTimeout(prompt.resume, 0)
            }}
          />
        )}
        <Assistant key={'helper-' + scope} homePage={scope === 'home'} navigate={navigate} />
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
        <Fluid as="div" effect="menu" className={'menu ' + name} onClick={() => open('')}>
          {children}
        </Fluid>
      )}
    </div>
  )
}
function Feed({ scope, q, navigate, onClear }) {
  const { t } = useApp()
  const [tab, setTab] = useState(''),
    [sort, order] = useState(''),
    [status, state] = useState(''),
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
    'posts?' +
      new URLSearchParams({
        tab,
        sort,
        status,
        offset,
        q: term,
        scope,
      }),
  )
  const filtered = term || tab || status
  function resetFilters() {
    setTab('')
    state('')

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
      {scope !== 'home' && (
        <div className="bar row">
          <Fluid as="div" effect="tabs" className="tabs" onKeyDown={selectAdjacent}>
            {tabs.map(([key, zh, en]) => (
              <button
                key={key}
                onClick={() => {
                  setTab(key)
                  page(0)
                }}
                data-state={tab === key ? 'active' : 'inactive'}
                aria-pressed={tab === key}
                className={tab === key ? 'selected' : ''}
              >
                {t(zh, en)}
              </button>
            ))}
          </Fluid>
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
              className={status ? 'on' : ''}
              label={
                <>
                  <SlidersHorizontal size={16} />
                  <span>{t('筛选', 'Filter')}</span>
                </>
              }
            >
              {choices(states, status, state)}
            </Drop>
          </div>
        </div>
      )}
      {sort === 'match' && (
        <p className="muted">
          {t(
            '根据你最近参与的需求匹配，暂无记录时按时间排序。',
            'Matches your recent collaborations. Newest first without history.',
          )}
        </p>
      )}
      {!data ? (
        <Status error={error} />
      ) : (
        <>
          <div className="request-grid">
            {data.items.map((p) => (
              <Card key={p.id} p={p} />
            ))}
          </div>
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
              ) : scope === 'explore' || scope === 'home' ? (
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
              <span className="page-num">{offset / 10 + 1}</span>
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
  const { t, go } = useApp()
  return (
    <Fluid
      as="article"
      effect="card"
      className="request-card"
      onClick={(e) => {
        if (!e.target.closest('a,button') && !window.getSelection().toString()) {
          captureCard(e.currentTarget)
          go('post/' + p.id)
        }
      }}
    >
      <div className="wrap request-meta">
        <Reward p={p} />
        <State p={p} />
        {p.state === 'open' && (
          <small className={'end claim-pill' + (p.claims.count ? ' active' : '')}>
            {p.claims.count ? p.claims.count + t(' 人正在帮忙', ' helping') : t('未认领', 'Unclaimed')}
          </small>
        )}
      </div>
      <h3>
        <a href={'/post/' + p.id}>{p.title}</a>
      </h3>
      {p.cover && <img className="cover" loading="lazy" src={'/api/preview/' + p.cover} alt="" />}
      <Translation body={p.body} target={'post:' + p.id}>
        {(body) => <RequestBody p={{ ...p, body }} />}
      </Translation>
      <footer className="wrap">
        <Reactions post={p} />
        <a className="work-count" href={'/post/' + p.id}>
          {p.works}
          {t(' 份成果', p.works === 1 ? ' work' : ' works')}
        </a>
      </footer>
    </Fluid>
  )
}
returnedAction().then((returned) =>
  createRoot(document.querySelector('#root')).render(<App returned={returned} />),
)
