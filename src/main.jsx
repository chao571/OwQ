import React, { useState, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Messages } from './messages'
import { Bell, MessageCircle, Bookmark, Globe, Settings, Plus, Pause, Play } from 'lucide-react'
import { Context, api, Avatar, useApp, useData, Status, read, write } from './common'
import { restore } from './oauth'
import { Composer } from './composer'
import { Feed, Detail, Work, Profile, About, Inbox } from './community'
import { Account, Login } from './account'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './home.css'
import './collaboration.css'

const legacy = location.hash.match(
  /^#((?:post|work|user)\/\d+|mine|saved|explore|account|transparency)$/,
)
if (legacy)
  history.replaceState(
    {},
    '',
    '/' + ({ account: 'settings', transparency: 'about' }[legacy[1]] || legacy[1]),
  )
const callback = location.search.match(/^\?github=([a-f0-9]{64})$/)
if (callback) {
  history.replaceState({}, '', '/')
  write('owq:oauth', callback[1])
  window.close()
}
const path = () =>
  (location.pathname.replace(/^\/(en|zh)\//, '/').replace(/\/$/, '') || '/') + location.search
function Home() {
  const { paused, resuming } = useApp()
  const [composing, set] = useState(!!resuming?.key)
  const mode = useRef(composing)
  const transition = useRef()
  function switchMode(next) {
    if (mode.current === next) return
    mode.current = next
    transition.current?.skipTransition()
    if (
      paused ||
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !document.startViewTransition
    ) {
      set(next)
      return
    }
    // Only the header is snapshotted. The input stays live throughout the CSS transitions.
    transition.current = document.startViewTransition(() => {
      if (mode.current === next) flushSync(() => set(next))
    })
    transition.current.ready.catch(() => {})
  }
  return (
    <div className="home" data-mode={composing ? 'compose' : 'browse'}>
      <Composer composing={composing} switchMode={switchMode} />
      <div className="community-slot">
        <Feed landing inert={composing} />
      </div>
    </div>
  )
}
function App({ resume }) {
  const [route, setRoute] = useState(path)
  const [paused, pause] = useState(() => read('owq:paused', false))
  const [resuming, continued] = useState(resume)
  function consume() {
    continued(null)
  }
  const [en, language] = useState(
    () =>
      location.pathname.startsWith('/en/') ||
      (!location.pathname.startsWith('/zh/') && read('owq:en', false)),
  )
  const t = (zh, eng) => (en ? eng : zh)
  const [home, setHome] = useState(),
    [error, fail] = useState(''),
    [message, setMessage] = useState(''),
    [login, ask] = useState(null),
    [revision, refresh] = useState(0),
    [busy, setBusy] = useState(false)
  const lock = useRef(false),
    timer = useRef()
  const toast = (msg) => {
    clearTimeout(timer.current)
    setMessage(msg)
    timer.current = setTimeout(() => setMessage(''), 3800)
  }
  const reload = () =>
    api('home').then((data) => {
      setHome(data)
      return data
    })
  useEffect(() => {
    reload().catch((e) => fail(e.message))
    const pop = () => {
      if (/^\/(en|zh)\//.test(location.pathname)) language(location.pathname.startsWith('/en/'))
      consume()
      setRoute(path())
      ask(null)
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  const routeRef = useRef(route)
  routeRef.current = route
  const activePost = route.match(/^\/post\/(\d+)/)?.[1]
  const streamUrl =
    home && (home.me || activePost) ? '/api/stream' + (activePost ? '?post=' + activePost : '') : ''
  useEffect(() => {
    if (!streamUrl) return
    const source = new EventSource(streamUrl)
    let timer,
      needReload = false,
      needRefresh = false,
      opened = false
    function schedule(doReload, doRefresh) {
      needReload ||= doReload
      needRefresh ||= doRefresh
      clearTimeout(timer)
      timer = setTimeout(() => {
        const r = needReload,
          f = needRefresh
        needReload = false
        needRefresh = false
        if (r) reload().catch(() => {})
        if (f) refresh((x) => x + 1)
      }, 90)
    }
    source.onmessage = (e) => {
      let kind = ''
      try {
        kind = JSON.parse(e.data || '{}').kind || ''
      } catch {}
      const cur = routeRef.current
      if (kind === 'dm' || kind === 'read') schedule(true, cur.startsWith('/messages'))
      else if (kind === 'notice') schedule(true, cur.startsWith('/notifications'))
      else schedule(true, true)
    }
    source.onopen = () => {
      if (opened) schedule(true, true)
      opened = true
    }
    for (const event of ['revoked', 'expired'])
      source.addEventListener(event, () => {
        source.close()
        schedule(true, true)
      })
    return () => {
      source.close()
      clearTimeout(timer)
    }
  }, [streamUrl, home?.me?.id])
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'zh-CN'
    if (!/^\/(post|work|user)\//.test(route))
      document.title = t('OwQ · 开放协作社区', 'OwQ · Open collaboration')
  }, [route, en])
  function go(target, state = {}) {
    consume()
    history.pushState(state, '', target)
    setRoute(path())
    ask(null)
    if (!location.hash) window.scrollTo(0, 0)
  }
  async function execute(fn) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await fn()
      refresh((x) => x + 1)
      await reload()
      return true
    } catch (e) {
      toast(e.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function act(fn, action) {
    if (!home.me) {
      ask({ fn, action })
      return
    }
    return execute(fn)
  }
  async function signed() {
    const data = await api('home')
    if (!data.me) throw Error(t('请重新登录', 'Please sign in again'))
    ask(null)
    if (login?.fn && (await execute(login.fn))) return
    setHome(data)
    refresh((x) => x + 1)
  }
  useEffect(() => {
    if (!home?.me || !['save', 'join'].includes(resuming?.kind) || !Number.isSafeInteger(resuming.post))
      return
    consume()
    if (!resuming.cancelled)
      execute(async () => {
        const post = 'posts/' + resuming.post
        if (resuming.kind === 'save' && (await api(post)).saved) return
        await api(post + '/' + resuming.kind, {})
      })
  }, [home?.me, resuming])
  const [view, id] = route.split('?')[0].slice(1).split('/')
  const gated =
    !!home && !home.me && ['messages', 'settings', 'mine', 'saved', 'notifications'].includes(view)
  useEffect(() => {
    if (gated) ask({})
  }, [gated, route])
  if (!home) return <p className="page">{error || 'OwQ…'}</p>
  const me = home.me
  function page() {
    if (gated)
      return (
        <button className="primary" onClick={() => ask({})}>
          {t('登录后查看', 'Sign in to continue')}
        </button>
      )
    switch (view) {
      case '':
        return <Home />
      case 'post':
        return <Detail id={id} />
      case 'work':
        return <Work id={id} />
      case 'user':
        return <Profile id={id} />
      case 'invite':
        return <Invite token={id} />
      case 'messages':
        return <Messages id={id} />
      case 'settings':
        return <Account />
      case 'notifications':
        return <Inbox />
      case 'about':
        return <About />
      default:
        return (
          <Feed
            scope={view}
            tag={view === 'explore' ? new URLSearchParams(location.search).get('tag') || '' : ''}
          />
        )
    }
  }
  const nav = [
    ['explore', t('探索', 'Explore')],
    ['mine', t('我的协作', 'Workspace')],
  ]
  return (
    <Context.Provider
      value={{
        home,
        me,
        t,
        en,
        act,
        execute,
        go,
        toast,
        revision,
        busy,
        route,
        paused,
        resuming,
        consume,
      }}
    >
      <div
        className="shell"
        onClick={(e) => {
          const link = e.target.closest('a[href^="/"]')
          if (
            !link ||
            link.origin !== location.origin ||
            link.hasAttribute('download') ||
            link.target ||
            e.ctrlKey ||
            e.metaKey ||
            e.shiftKey ||
            e.altKey ||
            e.button
          )
            return
          e.preventDefault()
          go(link.pathname + link.search + link.hash)
        }}
      >
        <header className="mast row">
          {view && (
            <a href="/" aria-label={t('首页', 'Home')}>
              <img src="/mark.svg" width="54" alt="OwQ" />
            </a>
          )}
          {nav.map(([key, label]) => (
            <a key={key} aria-current={view === key ? 'page' : undefined} href={'/' + key}>
              {label}
            </a>
          ))}
          <div className="push row">
            {view && (
              <a href="/" title={t('发布需求', 'Post request')}>
                <Plus size={19} />
              </a>
            )}
            {me ? (
              <>
                <a href="/saved" title={t('收藏', 'Saved')}>
                  <Bookmark size={18} />
                </a>
                <a
                  href="/messages"
                  aria-current={view === 'messages' ? 'page' : undefined}
                  title={t('私聊', 'Messages')}
                >
                  <MessageCircle size={18} />
                  {home.dmUnread > 0 && <sup>{home.dmUnread > 99 ? '99+' : home.dmUnread}</sup>}
                </a>
                <a href="/notifications" title={t('通知', 'Notifications')}>
                  <Bell size={18} />
                  {home.unread > 0 && <sup>{home.unread}</sup>}
                </a>
                <a href="/settings" title={t('设置', 'Settings')}>
                  <Settings size={18} />
                </a>
                <a href={'/user/' + me.id} title={me.name}>
                  <Avatar user={me} />
                </a>
              </>
            ) : (
              <button className="primary" onClick={() => ask({})}>
                {t('登录', 'Sign in')}
              </button>
            )}
          </div>
        </header>
        <main
          key={(view === 'messages' ? view : route) + ':' + (me?.id || 0)}
          className={view ? 'page' : ''}
          aria-busy={busy}
        >
          {page()}
        </main>
        <footer className="row wrap">
          <a href="/about">{t('关于与协作规则', 'About & rules')}</a>
          <button
            onClick={() => {
              language(!en)
              write('owq:en', !en)
              if (/^\/(en|zh)\//.test(location.pathname))
                history.replaceState({}, '', (en ? '/zh' : '/en') + route)
            }}
          >
            <Globe size={14} />
            {t('English', '简体中文')}
          </button>
          {!view && (
            <button
              className="motion"
              aria-pressed={paused}
              title={paused ? t('播放动效', 'Play animations') : t('暂停动效', 'Pause animations')}
              onClick={() => {
                pause(!paused)
                write('owq:paused', !paused)
              }}
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              {paused ? t('播放动效', 'Play animations') : t('暂停动效', 'Pause animations')}
            </button>
          )}
          {home.demo && <small>{t('演示环境', 'Demo')}</small>}
        </footer>
        {login && <Login action={login.action} close={() => ask(null)} done={signed} />}
        {message && (
          <div className="toast" role="status">
            {message}
          </div>
        )}
      </div>
    </Context.Provider>
  )
}
function Invite({ token }) {
  const { act, go, t, me } = useApp()
  const [error, set] = useState('')
  const started = useRef(false)
  const join = () =>
    act(async () => {
      started.current = true
      try {
        const r = await api('invite/' + token, {})
        go('/post/' + r.id)
      } catch (e) {
        set(e.message)
      }
    })
  useEffect(() => {
    if (!started.current && me) join()
  }, [me?.id])
  return (
    <>
      <h1>{t('受邀加入私有协作', 'Private collaboration')}</h1>
      {me ? (
        <Status error={error} />
      ) : (
        <button className="primary" onClick={() => act(null)}>
          {t('登录并加入', 'Sign in to join')}
        </button>
      )}
    </>
  )
}
restore().then((resume) => createRoot(document.getElementById('root')).render(<App resume={resume} />))
