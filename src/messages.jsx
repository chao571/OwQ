import { Fluid } from './fluid'
import { Cushion } from './cushion'
import React, { useEffect, useState, useRef } from 'react'
import { ArrowLeft, ArrowUp } from 'lucide-react'
import { useApp, useData, api, Avatar, Person, Confirm, Status, When } from './common'
import { Markdown } from './text'
import { Picture } from './files'
import { Editor } from './editor'
import { ExpandWriter } from './write-tools'
import { Links, useScreenshots } from './links'
import './messages.css'

function write(key, value) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
  } catch {}
}
function loadDraft(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || {}
  } catch {
    return {}
  }
}
// On phones the chat fills exactly the visible area, so the box stays above the keyboard.
function useFitScreen(box, key) {
  useEffect(() => {
    const screen = window.visualViewport
    const node = box.current
    if (!screen || !node) return
    let frame
    function fit() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!matchMedia('(max-width: 720px)').matches) return node.style.removeProperty('height')
        const top = node.getBoundingClientRect().top
        const space = screen.offsetTop + screen.height - Math.max(0, top)
        node.style.height = Math.max(240, Math.round(space)) + 'px'
        const flow = node.querySelector('.chat-scroll')
        if (flow && document.activeElement?.closest('.dm-compose')) flow.scrollTop = flow.scrollHeight
      })
    }
    fit()
    screen.addEventListener('resize', fit)
    screen.addEventListener('scroll', fit)
    window.addEventListener('resize', fit)
    node.addEventListener('focusin', fit)
    return () => {
      cancelAnimationFrame(frame)
      screen.removeEventListener('resize', fit)
      screen.removeEventListener('scroll', fit)
      window.removeEventListener('resize', fit)
      node.removeEventListener('focusin', fit)
      node.style.removeProperty('height')
    }
  }, [box, key])
}
export function Messages({ id }) {
  const { t } = useApp()
  const { data, error } = useData('messages')
  const box = useRef(null)
  useFitScreen(box, (id || '') + (data ? '+' : ''))
  if (!id && data?.items.length === 0) {
    return (
      <section className="messages inbox-empty">
        <h1>{t('私聊', 'Messages')}</h1>
        <div>
          <Cushion name="chat" />
          <p>
            {t(
              '还没有会话。打开一条求助，点「私聊」就能联系作者。',
              'Open a request and choose Message to start a chat.',
            )}
          </p>
          <Fluid as="a" className="primary" href="/explore">
            {t('去探索', 'Explore')}
          </Fluid>
        </div>
      </section>
    )
  }
  return (
    <div className="messages" data-chat={!!id} ref={box}>
      <aside>
        <h1>{t('私聊', 'Messages')}</h1>
        {!data ? (
          <Status error={error} />
        ) : !data.items.length ? (
          <p>{t('从需求或个人主页发起私聊。', 'Start a chat from a request or profile.')}</p>
        ) : (
          data.items.map(({ user, body, unread, created }) => (
            <a
              className="row thread"
              key={user.id}
              href={'/messages/' + user.id}
              aria-current={+id === user.id ? 'page' : undefined}
            >
              <Avatar user={user} />
              <div className="grow">
                <div className="row thread-head">
                  <strong>{user.name}</strong>
                  {created && <When at={created} />}
                </div>
                <small>{body?.split('\n')[0] || t('附件', 'Attachment')}</small>
              </div>
              {!!unread && <b>{unread}</b>}
            </a>
          ))
        )}
      </aside>
      {id ? (
        <Chat key={id} peer={id} />
      ) : (
        <div className="no-chat">
          <Cushion name="chat" />
          <p>{t('选择会话，继续交流', 'Choose a conversation')}</p>
        </div>
      )}
    </div>
  )
}
function Origin({ post }) {
  const { t } = useApp()
  return (
    post && (
      <a className="origin" href={'/post/' + post.id}>
        {t('来自需求', 'From request')} · {post.title}
      </a>
    )
  )
}
function Chat({ peer }) {
  const {
    home: { me },
    run: act,
    busy,
    t,
    notify: toast,
    lang,
  } = useApp()
  const path = 'messages/' + peer
  const post = new URLSearchParams(location.search).get('post')
  const { data, error } = useData(path + (/^\d+$/.test(post) ? '?post=' + post : ''))
  const key = 'owq:dm:' + me.id + ':' + peer
  const [draft] = useState(() => loadDraft(key))
  const scheduleRead = useRef(),
    inputRef = useRef()
  const [body, type] = useState(() => [draft.body, ...(draft.links || [])].filter(Boolean).join('\n\n')),
    [context, include] = useState(true)
  useEffect(() => {
    if (post) include(true)
  }, [post])
  useEffect(() => {
    write(key, body ? { body } : null)
  }, [key, body])
  const [older, prepend] = useState([]),
    [more, setMore] = useState(),
    [loadingOlder, setLoadingOlder] = useState(false)
  const f = useScreenshots()
  const flow = useRef(),
    atEnd = useRef(true)
  const last = data?.items.at(-1)
  useEffect(() => {
    if (!last) return
    const node = flow.current
    if (atEnd.current) node.scrollTop = node.scrollHeight
    function read() {
      if (
        !document.hidden &&
        atEnd.current &&
        data.items.some((m) => m.recipient === me.id && !m.read_at)
      )
        api(path + '/read', { id: last.id }).catch((e) => toast(e.message))
    }
    read()
    document.addEventListener('visibilitychange', read)
    let timer
    scheduleRead.current = () => {
      if (!timer)
        timer = setTimeout(() => {
          timer = null
          read()
        }, 160)
    }
    return () => {
      document.removeEventListener('visibilitychange', read)
      clearTimeout(timer)
      scheduleRead.current = null
    }
  }, [data])
  if (!data) return <Status error={error} />
  const { user, blocked, unavailable } = data
  const items = [...older.filter((m) => m.id < (data.items[0]?.id ?? Infinity)), ...data.items]
  async function load() {
    if (loadingOlder || !items.length) return
    setLoadingOlder(true)
    try {
      const node = flow.current,
        before = node.scrollHeight
      const page = await api(path + '?before=' + items[0].id)
      prepend((prev) => [...page.items, ...prev])
      setMore(page.more)
      requestAnimationFrame(() => {
        node.scrollTop = node.scrollHeight - before
      })
    } finally {
      setLoadingOlder(false)
    }
  }
  function send(e) {
    e?.preventDefault()
    if (busy || body.length > 12000 || (!body.trim() && !f.files.length)) return
    act(async () => {
      await api(path, { body, links: [], post: context ? data.context?.id : undefined }, f.files)
      write(key, null)
      type('')

      f.clear()
      include(false)
      atEnd.current = true
      requestAnimationFrame(() => inputRef.current?.querySelector('.rich-body,textarea')?.focus())
    })
  }
  return (
    <section className="chat">
      <div className="row wrap chat-head">
        <a href="/messages" className="back-list" aria-label={t('返回会话', 'Conversations')}>
          <ArrowLeft size={18} />
        </a>
        <Person user={user} />
        {blocked && (
          <div className="push">
            <Confirm onConfirm={() => act(() => api(path + '/unblock', {}))}>
              {t('取消屏蔽私聊', 'Allow DMs')}
            </Confirm>
          </div>
        )}
      </div>
      <div
        className="chat-scroll"
        ref={flow}
        onScroll={(e) => {
          const n = e.currentTarget
          atEnd.current = n.scrollHeight - n.scrollTop - n.clientHeight < 64
          if (atEnd.current) scheduleRead.current?.()
        }}
      >
        {(more ?? data.more) && (
          <button
            className="load-older"
            disabled={loadingOlder}
            onClick={() => load().catch((e) => toast(e.message))}
          >
            {loadingOlder ? t('正在加载…', 'Loading…') : t('更早的消息', 'Older messages')}
          </button>
        )}
        {!items.length && (
          <p className="empty">
            {t(
              '发一条消息开始交流，支持粘贴截图和网盘链接。',
              'Send a message to start talking. Paste screenshots or cloud links.',
            )}
          </p>
        )}
        {items.map((m) => (
          <article key={m.id} className={'bubble ' + (m.sender === me.id ? 'out' : '')}>
            <Origin post={m.post} />
            {m.body && <Markdown local body={m.body} />}
            {m.files.map((f) => (
              <Picture key={f.id} file={f} />
            ))}
            <Links items={m.links} />
            <div className="row">
              {m.sender === me.id && (
                <Confirm
                  className="link bubble-delete"
                  question={t('删除这条消息？', 'Delete this message?')}
                  onConfirm={() => act(() => api(path + '/delete', { id: m.id }))}
                >
                  {t('删除', 'Delete')}
                </Confirm>
              )}
              <small title={new Date(m.created).toLocaleString(lang)}>
                <time dateTime={new Date(m.created).toISOString()}>
                  {new Intl.DateTimeFormat(lang, {
                    ...(new Date(m.created).toDateString() !== new Date().toDateString()
                      ? { month: 'short', day: 'numeric' }
                      : {}),
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }).format(m.created)}
                </time>
              </small>
            </div>
          </article>
        ))}
      </div>
      {blocked || unavailable ? (
        <p className="empty">{t('当前无法发送消息', 'Messaging unavailable')}</p>
      ) : (
        <Fluid as="form" effect="static" className="dm-compose fields" {...f.handlers} onSubmit={send}>
          {context && data.context && (
            <div className="row">
              <Origin post={data.context} />
              <button type="button" onClick={() => include(false)}>
                ×
              </button>
            </div>
          )}
          <div ref={inputRef}>
            <Editor
              local
              value={body}
              change={type}
              disabled={busy}
              limit={12000}
              pasteImages={f.add}
              send={send}
              placeholder={t('写私聊消息…', 'Write a private message…')}
            />
          </div>
          {f.list}
          <div className="row wrap accessories">
            <ExpandWriter />
            {f.picker}

            <span className="row push">
              <small className="shortcut">Ctrl / ⌘ + Enter</small>
              <Fluid
                className="primary"
                disabled={busy || body.length > 12000 || (!body.trim() && !f.files.length)}
                aria-label={t('发送', 'Send')}
              >
                <ArrowUp size={17} />
              </Fluid>
            </span>
          </div>
        </Fluid>
      )}
    </section>
  )
}
