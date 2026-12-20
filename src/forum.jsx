import { MessagesSquare } from 'lucide-react'
import React, { useState, useEffect } from 'react'
import { useApp } from './common'
import { read, store } from './session'
import './forum.css'

export function Discussion({ expanded, p, comments, render, jump }) {
  const { home, t } = useApp()
  const key = 'owq:reading:' + (home.me?.id ?? 'guest') + ':' + p.id
  const [saved] = useState(() => read(key))
  const [query, search] = useState('')
  const [author, only] = useState(false)
  const [reverse, sort] = useState(false)
  const term = query.trim().toLowerCase()
  const list = comments.filter(
    (e) =>
      (!author || e.user.id === p.owner.id) &&
      (!term || (!e.redacted && (e.user.name + ' ' + e.body).toLowerCase().includes(term))),
  )
  if (reverse) list.reverse()
  const last = comments.findIndex((e) => e.id === saved)
  useEffect(() => {
    if (term || author || reverse || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting)
        if (visible.length) store(key, Number(visible.at(-1).target.id.slice(6)))
      },
      {
        rootMargin: `-${Math.floor(innerHeight * 0.25)}px 0px -${Math.floor(innerHeight * 0.35)}px 0px`,
      },
    )
    document.querySelectorAll('.reply-card[id^="event-"]').forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [key, term, author, reverse, comments.length])
  return (
    <>
      {(expanded || !list.length) && (
        <section className="forum-tools flow compact">
          {expanded && comments.length > 1 && (
            <>
              <div className="wrap">
                <input
                  type="search"
                  aria-label={t('搜索讨论', 'Search discussion')}
                  placeholder={t('搜索正文或作者', 'Search replies or authors')}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <button aria-pressed={author} onClick={() => only(!author)}>
                  {t('只看楼主', 'Author only')}
                </button>
                <button onClick={() => sort(!reverse)}>
                  {reverse ? t('最新在前', 'Newest first') : t('最早在前', 'Oldest first')}
                </button>
              </div>
              <form
                className="wrap"
                onSubmit={(e) => {
                  e.preventDefault()
                  jump(comments[Number(e.currentTarget.elements.floor.value) - 1].id)
                }}
              >
                {(term || author) && (
                  <small>
                    {list.length} / {comments.length} {t('条回复', 'replies')}
                  </small>
                )}
                {(term || author) && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      search('')
                      only(false)
                    }}
                  >
                    {t('清除筛选', 'Clear filters')}
                  </button>
                )}
                {last >= 0 && (
                  <button type="button" className="link" onClick={() => jump(saved)}>
                    {t('继续阅读', 'Resume')} #{last + 1}
                  </button>
                )}
                <div className="floor-jump">
                  <input
                    name="floor"
                    type="number"
                    min="1"
                    max={comments.length}
                    required
                    aria-label={t('楼层', 'Floor')}
                    placeholder="#"
                  />
                  <button>{t('跳转', 'Go')}</button>
                  <button type="button" onClick={() => jump(comments.at(-1).id)}>
                    {t('末楼', 'Last')}
                  </button>
                </div>
              </form>
            </>
          )}
          {!list.length && (
            <p className="response-empty">
              <MessagesSquare aria-hidden="true" size={26} strokeWidth={1.5} />
              {comments.length
                ? t('未找到匹配的回复，试试其他关键词或清除筛选。', 'No matches. Try clearing filters.')
                : t('还没有回复，来聊聊你的想法吧。', 'Start the discussion.')}
            </p>
          )}
        </section>
      )}
      {list.map(render)}
    </>
  )
}
