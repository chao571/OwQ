import { visibleStream } from './visible-stream'
import { listPreview } from './list-preview'
import { resolveTheme } from '../shared/theme.js'
import { useLanguage } from './locale'
import { languages } from '../shared/locales.js'
import { Translation, TranslatedTitle } from './translation'
import { Cushion } from './cushion'
import { savedLook } from './face'
import { Assistant } from './assistant'
import { AiButton } from './ai-fan'
import { Fluid } from './fluid'
import { captureCard } from './transition'
import { selectAdjacent } from './motion'
import { Reactions } from './reactions'
import { Messages } from './messages'
import { Wishes, Gallery, Work, Transparency, useMotionPreference } from './community'
import { ChartNoAxesColumn, ShieldCheck } from 'lucide-react'
import { Admin } from './admin'
import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Mail,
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
  UsersRound,
  Bot,
  CircleHelp,
  Sun,
  Moon,
} from 'lucide-react'
import { OwQ } from './face'
import { Agents } from './agent'
import { Context, api, useData, useApp, Status, Avatar, Reward, State, Page, Stream, Git } from './common'
import { Detail, Account, Profile, Login, Help, Username } from './panels'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/noto-sans-sc/index.css'
import './style.css'
import './round.css'
import { Composer } from './composer'
import './home.css'
import { returnedAction, oauthMessage } from './session'
import { Pause, Play, ArrowLeft, ArrowUpRight } from 'lucide-react'
import './stage.css'
import './showcase.css'
import './mochi.css'
import './pillow.css'
import './upgrades.css'
import './dark.css'
import './ai-fan.css'
import './launch.css'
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
  transparency: ['透明度中心', 'Transparency'],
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
  ['', '最新动态', 'Latest activity'],
  ['new', '最新发布', 'Newest'],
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
function savedThemePref() {
  const value = preferences['owq-theme']
  return value === 'light' || value === 'dark' ? value : null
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
              {t('最近', 'Recent')}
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
  const [home, setHome] = useState()
  const inboxSnapshot = useRef(null)
  const schedule = home?.themeSchedule
  const [themePref, setThemePref] = useState(savedThemePref)
  const [theme, setTheme] = useState(() => resolveTheme(savedThemePref()))
  const { lang, t, picker } = useLanguage(preferences, initial?.[1])
  const [faceIndex, setFaceIndex] = useState(savedLook)
  React.useLayoutEffect(() => {
    const sync = () => {
      const next = resolveTheme(themePref, schedule)
      setTheme(next)
      applyTheme(next)
    }
    sync()
    if (themePref || !schedule?.enabled) return
    const timer = setInterval(sync, 15000)
    document.addEventListener('visibilitychange', sync)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [themePref, schedule])
  function setMode(next) {
    setThemePref(next)
    try {
      if (next) preferences['owq-theme'] = next
      else delete preferences['owq-theme']
    } catch {}
  }
  const toggleTheme = () => setMode(theme === 'dark' ? 'light' : 'dark')
  const [err, setError] = useState(''),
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
  const opening = useRef(null)
  const [prepared, setPrepared] = useState(null)
  function cancelOpening() {
    opening.current?.abort()
    opening.current = null
  }
  async function openCard(card, path) {
    cancelOpening()
    const request = new AbortController()
    request.card = card
    opening.current = request
    card.dataset.opening = 'true'
    const load = (key, language) => api(key, undefined, [], undefined, request.signal, language)
    const [kind, id] = path.split('?')[0].split('/')
    const data = {}
    try {
      const work = kind === 'work' ? await load('work/' + id) : null
      if (work) data['work/' + id] = work
      const post = 'posts/' + (work?.post ?? id)
      const detail = (data[post] = await load(post, lang))
      if (request.signal.aborted) return
      const images = (detail.files || [])
        .filter((f) => !f.event && f.preview)
        .slice(0, 3)
        .map((f) => {
          const img = new Image()
          img.src = '/api/preview/' + f.id
          return img.decode().catch(() => {})
        })
      await Promise.race([Promise.all(images), new Promise((done) => setTimeout(done, 320))])
      data.translations = {
        lang,
        uid: home?.me?.id,
        rows: detail.translations,
        post: detail.id,
        until: performance.now() + 90000,
      }
      if (request.signal.aborted || !card.isConnected) return
      data.tone = [...card.classList].find((c) => /^tone-[0-5]$/.test(c))
      data.origin = captureCard(card)
      go(path, false, data)
    } catch (e) {
      if (!request.signal.aborted) notify(e.message)
    } finally {
      if (opening.current === request) opening.current = null
      if (opening.current?.card !== card) delete card.dataset.opening
    }
  }
  const resetScroll = useRef(false)
  React.useLayoutEffect(() => {
    if (resetScroll.current) window.scrollTo(0, 0)
    resetScroll.current = false
  })
  const go = (path, replace = false, ready = null) => {
    cancelOpening()
    setPrepared(ready)
    open('')
    ask(null)
    setResume(null)
    if (path === 'home') path = ''
    history[replace ? 'replaceState' : 'pushState'](null, '', '/' + path)
    resetScroll.current = true
    setRoute(currentRoute())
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
      cancelOpening()
      setPrepared(null)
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
    // No recurring reads from unattended tabs. Streams handle personal updates.
    let lastRefresh = Date.now()
    function catchUp() {
      if (document.hidden || /^(post|work|messages)\//.test(scope)) return
      if (Date.now() - lastRefresh < 120000) return
      lastRefresh = Date.now()
      refresh()
    }
    document.addEventListener('visibilitychange', catchUp)
    window.addEventListener('focus', catchUp)
    window.addEventListener('pointerdown', catchUp, { passive: true })
    return () => {
      removeEventListener('hashchange', change)
      removeEventListener('popstate', change)
      document.removeEventListener('click', click)
      document.removeEventListener('keydown', keyboard)
      document.removeEventListener('visibilitychange', catchUp)
      window.removeEventListener('focus', catchUp)
      window.removeEventListener('pointerdown', catchUp)
    }
  }, [scope])
  React.useLayoutEffect(() => {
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
      if (
        data.demo &&
        view !== 'login' &&
        view !== 'admin' &&
        !data.me &&
        !preferences.noDemo &&
        valid
      ) {
        await api('auth/demo', {})
        data = await api('home')
      }
      if (valid) {
        inboxSnapshot.current = { value: data.homeSnapshot, until: performance.now() + 90000 }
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
  const inMessages = view === 'messages'
  // Messages, notifications and profiles go without the footer and the floating AI button.
  const bare = ['messages', 'inbox', 'user'].includes(view)
  // The AI button only belongs where there are requests to take: home, explore and a request.
  const aiHere = ['', 'explore', 'post', 'work'].includes(view)
  const personal = home?.me?.id && !['post', 'work'].includes(view)
  useEffect(() => {
    if (!personal) return
    return visibleStream('/api/stream', (source) => {
      source.addEventListener('notice', notice)
      const messages = () => (inMessages ? refresh() : notice())
      source.addEventListener('dm', messages)
      source.addEventListener('read', messages)
      source.addEventListener('revoked', () => {
        source.close()
        refresh()
      })
      // Reconcile on reconnect, stale snapshots, or any intervening write.
      let first = true
      source.addEventListener('ready', (event) => {
        const saved = inboxSnapshot.current
        const unchanged =
          first &&
          !inMessages &&
          saved?.value &&
          performance.now() < saved.until &&
          event.data === JSON.stringify({ snapshot: saved.value })
        first = false
        if (!unchanged) messages()
      })
    })
  }, [personal, home?.me?.id, inMessages])
  function navigate(key) {
    if (['mine', 'saved'].includes(key) && !auth(() => go(key))) return
    search('')
    go(key)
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
    openCard,
    prepared,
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
    agent: me ? <Agents /> : <Login done={refresh} dismiss={close} />,
    admin: me?.admin ? <Admin /> : <Login admin done={refresh} dismiss={close} />,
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
            a.pathname.startsWith('/api/') ||
            a.pathname.startsWith('/skill/') ||
            a.hasAttribute('download')
          )
            return
          e.preventDefault()
          const card = a.closest('.work-card, .request-card, .entry')
          if (card && /^\/(?:post|work)\/\d+$/.test(a.pathname))
            return openCard(card, a.pathname.slice(1) + a.search)
          go(a.pathname.slice(1) + a.search)
        }}
        onDragStart={(e) => {
          if (e.target.closest('a,img')) e.preventDefault()
        }}
        onContextMenu={(e) => {
          if (
            matchMedia('(pointer: coarse)').matches &&
            !e.target.closest('input,textarea,[contenteditable]')
          )
            e.preventDefault()
        }}
        className={busy ? 'shell busy' : 'shell'}
        data-motion={paused ? 'paused' : 'play'}
        data-theme={theme}
        data-bare={bare || undefined}
        data-ai={aiHere || undefined}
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
                {schedule?.enabled && themePref && (
                  <button type="button" onClick={() => setMode(null)}>
                    {t('恢复自动', 'Use schedule')}
                  </button>
                )}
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
              <Fluid className="primary small" onClick={() => auth()}>
                {t('登录', 'Sign in')}
              </Fluid>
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
          <div className="footer-tools">
            {picker}
            <button
              className="motion"
              aria-label={paused ? t('继续动效', 'Play animations') : t('暂停动效', 'Pause animations')}
              aria-pressed={paused}
              title={paused ? t('继续动效', 'Play animations') : t('暂停动效', 'Pause animations')}
              onClick={() => {
                pause(!paused)
                preferences['owq-motion'] = paused ? 'playing' : 'paused'
              }}
            >
              {paused ? <Play size={16} /> : <Pause size={16} />}
            </button>
            <div className="site-contact">
              <a
                href="mailto:owner@owq.ai"
                className="mail-button"
                aria-label={t('联系站长', 'Contact owner')}
                title="owner@owq.ai"
              >
                <Mail size={18} aria-hidden="true" />
              </a>
              <a
                href="https://github.com/chao571/owq"
                className="mail-button"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                title="GitHub"
              >
                <Git size={17} />
              </a>
            </div>
          </div>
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
        {me?.needsName && <Username first key={me.id} />}
        <Assistant />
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
  const [tab, setTab] = useState(() =>
      scope === 'explore' && new URLSearchParams(location.search).get('tab') === 'active'
        ? 'active'
        : '',
    ),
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
    0,
    scope === 'home' && !term && !tab && !sort && !status && !offset,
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
              <Card key={p.id} p={p} home={scope === 'home'} />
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
function RequestBody({ p, home }) {
  const { text } = listPreview(p.body, p.title)
  const short = text.replace(/[^\x00-\x7f]/gu, 'xx').length <= 64
  return (
    <>
      {text && <p>{text}</p>}
      {home && short && p.cover && (
        <img className="cover" loading="lazy" src={'/api/preview/' + p.cover} alt="" />
      )}
    </>
  )
}

function Card({ p, home: onHome }) {
  const { t, openCard, home } = useApp()
  const homeView = onHome
  return (
    <Fluid
      as="article"
      effect="card"
      className="request-card"
      onClick={(e) => {
        if (!e.target.closest('a,button') && !window.getSelection().toString()) {
          openCard(e.currentTarget, 'post/' + p.id)
        }
      }}
    >
      <div className="wrap request-meta">
        <Reward p={p} />
        <State p={p} />
        {!p.example && p.state === 'open' && (
          <small className={'end claim-pill' + (p.claims.count ? ' active' : '')}>
            {p.claims.mine
              ? t('我正在帮忙', 'My claim') +
                ' · ' +
                new Date(p.claims.mine).toLocaleTimeString(t.locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : p.claims.count
                ? homeView ? (
                    <span className="claim-total" role="img" aria-label={p.claims.count + t(' 人正在帮忙', ' helping')}>
                      <UsersRound size={15} />{p.claims.count}
                    </span>
                  ) : p.claims.count + t(' 人正在帮忙', ' helping')
                : t('未认领', 'Unclaimed')}
            {!!p.claims.ai && (homeView ? (
              <span className="claim-total" role="img" aria-label={'AI × ' + p.claims.ai}>
                <Bot size={16} />{p.claims.ai}
              </span>
            ) : ' · AI × ' + p.claims.ai)}
          </small>
        )}
      </div>
      <h3>
        <a href={'/post/' + p.id}>
          <TranslatedTitle post={p.id} title={p.title} />
        </a>
      </h3>
      {!homeView && p.cover && (
        <img className="cover" loading="lazy" src={'/api/preview/' + p.cover} alt="" />
      )}
      <Translation body={p.body} target={'post:' + p.id}>
        {(body) => <RequestBody home={homeView} p={{ ...p, body }} />}
      </Translation>
      <footer className="wrap">
        {!p.example && <Reactions post={p} />}
        {!p.example && p.state === 'open' && !p.restricted && home?.me?.id !== p.owner?.id ? (
          <AiButton post={p} />
        ) : (
          <a className="work-count" href={'/post/' + p.id}>
            {p.works}
            {t(' 份成果', p.works === 1 ? ' work' : ' works')}
          </a>
        )}
      </footer>
    </Fluid>
  )
}
returnedAction().then((returned) =>
  createRoot(document.querySelector('#root')).render(<App returned={returned} />),
)
