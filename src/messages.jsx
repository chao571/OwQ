import { Fluid } from './fluid'
import React, { useEffect, useState, useRef } from 'react'
import { ArrowLeft, ArrowUp, MessageCircle } from 'lucide-react'
import { useApp, useData, api, Avatar, Person, Confirm, Status, When } from './common'
import { Markdown } from './text'
import { Picture } from './files'
import { LinkEditor, Links, useScreenshots } from './links'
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
export function Messages({ id }) {
  const { t } = useApp()
  const { data, error } = useData('messages')
  if (!id && data?.items.length === 0) {
    return (
      <section className="messages inbox-empty">
        <h1>{t('私聊', 'Messages')}</h1>
        <div>
          <MessageCircle size={64} strokeWidth={2.5} aria-hidden="true" />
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
    <div className="messages" data-chat={!!id}>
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
          <MessageCircle />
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
        {t('来自需求', 'From request')} #{post.id} · {post.title}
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
    en,
  } = useApp()
  const path = 'messages/' + peer
  const post = new URLSearchParams(location.search).get('post')
  const { data, error } = useData(path + (/^\d+$/.test(post) ? '?post=' + post : ''))
  const key = 'owq:dm:' + me.id + ':' + peer
  const [draft] = useState(() => loadDraft(key))
  const linkEditor = useRef(),
    scheduleRead = useRef(),
    inputRef = useRef()
  const [body, type] = useState(draft.body || ''),
    [links, attach] = useState(draft.links || []),
    [context, include] = useState(true)
  useEffect(() => {
    if (post) include(true)
  }, [post])
  useEffect(() => {
    write(key, body || links.some(Boolean) ? { body, links } : null)
  }, [key, body, links])
  const [older, prepend] = useState([]),
    [more, setMore] = useState(),
    [loadingOlder, setLoadingOlder] = useState(false),
    [report, select] = useState(null)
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
    e.preventDefault()
    const clean = linkEditor.current.collect()
    if (!clean || (!body.trim() && !clean.length && !f.files.length)) return
    act(async () => {
      await api(path, { body, links: clean, post: context ? data.context?.id : undefined }, f.files)
      write(key, null)
      type('')
      attach([])
      f.clear()
      include(false)
      atEnd.current = true
      requestAnimationFrame(() => inputRef.current?.focus())
    })
  }
  return (
    <section className="chat">
      <div className="row wrap chat-head">
        <a href="/messages" className="back-list" aria-label={t('返回会话', 'Conversations')}>
          <ArrowLeft size={18} />
        </a>
        <Person user={user} />
        <div className="push">
          <Confirm onConfirm={() => act(() => api(path + (blocked ? '/unblock' : '/block'), {}))}>
            {blocked ? t('取消拉黑', 'Unblock') : t('拉黑', 'Block')}
          </Confirm>
        </div>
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
            {m.body && <Markdown body={m.body} />}
            {m.files.map((f) => (
              <React.Fragment key={f.id}>
                <Picture file={f} />
                <a className="link" download href={'/api/files/' + f.id}>
                  {f.name}
                </a>
              </React.Fragment>
            ))}
            <Links items={m.links} />
            <div className="row">
              <small title={new Date(m.created).toLocaleString(en ? 'en' : 'zh-CN')}>
                <time dateTime={new Date(m.created).toISOString()}>
                  {new Intl.DateTimeFormat(en ? 'en' : 'zh-CN', {
                    ...(new Date(m.created).toDateString() !== new Date().toDateString()
                      ? { month: 'short', day: 'numeric' }
                      : {}),
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }).format(m.created)}
                </time>
              </small>
              {m.sender !== me.id && <button onClick={() => select(m.id)}>{t('举报', 'Report')}</button>}
            </div>
            {report === m.id && (
              <form
                className="fields"
                onSubmit={(ev) => {
                  ev.preventDefault()
                  const reason = ev.currentTarget.reason.value
                  act(async () => {
                    await api(path + '/report', { id: m.id, reason })
                    select(null)
                    toast(t('举报已提交', 'Report sent'))
                  })
                }}
              >
                <input name="reason" required maxLength={500} placeholder={t('举报原因', 'Reason')} />
                <div className="row">
                  <button>{t('提交举报', 'Send report')}</button>
                  <button type="button" onClick={() => select(null)}>
                    {t('取消', 'Cancel')}
                  </button>
                </div>
              </form>
            )}
          </article>
        ))}
      </div>
      {blocked || unavailable ? (
        <p className="empty">{t('当前无法发送消息', 'Messaging unavailable')}</p>
      ) : (
        <Fluid as="form" effect="field" className="dm-compose fields" {...f.handlers} onSubmit={send}>
          {context && data.context && (
            <div className="row">
              <Origin post={data.context} />
              <button type="button" onClick={() => include(false)}>
                ×
              </button>
            </div>
          )}
          <textarea
            ref={inputRef}
            rows={2}
            readOnly={busy}
            maxLength={12000}
            value={body}
            placeholder={t('写私聊消息…', 'Write a private message…')}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) send(e)
            }}
          />
          {f.list}
          <div className="row wrap accessories">
            {f.picker}
            <LinkEditor ref={linkEditor} value={links} onChange={attach} />
            <span className="row push">
              <small className="shortcut">Ctrl / ⌘ + Enter</small>
              <Fluid
                className="primary"
                disabled={busy || (!body.trim() && !links.some(Boolean) && !f.files.length)}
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
