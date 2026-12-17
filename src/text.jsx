import React, { useState } from 'react'
import { LinkCard } from './link-card'
import { marked } from 'marked'
import { Copy, Check } from 'lucide-react'
import { useApp } from './common'
export function CopyText({ text, children }) {
  const { t } = useApp(),
    [state, set] = useState('')
  return (
    <>
      <button
        type="button"
        className="link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            set('ok')
            setTimeout(() => set(''), 1700)
          } catch {
            set('manual')
          }
        }}
      >
        {state === 'ok' ? <Check size={15} /> : <Copy size={15} />}
        {state === 'ok' ? t('已复制', 'Copied') : children}
      </button>
      {state === 'manual' && (
        <textarea readOnly autoFocus onFocus={(e) => e.target.select()} value={text} />
      )}
    </>
  )
}
function Code({ token }) {
  const { t } = useApp()
  const pieces = token.text.split(
    /(\/\/[^\n]*|#[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b(?:const|class|let|function|return|import|from|as|if|else|def|export|async|await|true|false|null|for|while|int|new|in|var|yield|SELECT|WHERE|FROM|\d+)\b)/g,
  )
  return (
    <div className="snippet">
      <div className="row">
        <small>{token.lang || 'text'}</small>
        <CopyText text={token.text}>{t('复制代码', 'Copy code')}</CopyText>
      </div>
      <pre>
        <code>
          {pieces.map((part, i) =>
            i % 2 ? (
              <span
                key={i}
                className={/^[#/]/.test(part) ? 'note' : /^['"]/.test(part) ? 'literal' : 'keyword'}
              >
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </code>
      </pre>
    </div>
  )
}
function render(tokens, level = 0, local = false) {
  if (level > 18) return null
  return tokens.map((x, i) => {
    if (x.type === 'paragraph' && x.tokens.some((y) => y.type === 'link')) {
      const parts = [],
        group = []
      const flush = () => {
        const nodes = group.splice(0)
        const empty = (y) => y.type === 'br' || !y.raw.trim()
        while (nodes.length && empty(nodes.at(-1))) nodes.pop()
        const start = nodes.findIndex((y) => !empty(y))
        if (start >= 0)
          parts.push(<p key={parts.length}>{render(nodes.slice(start), level + 1, local)}</p>)
      }
      for (const [n, y] of x.tokens.entries()) {
        const before = x.tokens[n - 1],
          after = x.tokens[n + 1]
        if (
          y.type === 'link' &&
          /^https:\/\//i.test(y.href) &&
          (!before || before.type === 'br' || /\n\s*$/.test(before.raw)) &&
          (!after || after.type === 'br' || /^\s*\n/.test(after.raw))
        ) {
          flush()
          parts.push(
            <LinkCard
              key={parts.length + ':' + y.href}
              item={{ url: y.href, note: y.text !== y.href ? y.text : '' }}
              local={local}
            />,
          )
        } else group.push(y)
      }
      if (parts.length) {
        flush()
        return <React.Fragment key={i}>{parts}</React.Fragment>
      }
    }
    const children = x.tokens ? render(x.tokens, level + 1, local) : x.text
    switch (x.type) {
      case 'space':
        return null
      case 'hr':
        return <hr key={i} />
      case 'br':
        return <br key={i} />
      case 'code':
        return <Code key={i} token={x} />
      case 'codespan':
        return <code key={i}>{x.text}</code>
      case 'list':
        return React.createElement(
          x.ordered ? 'ol' : 'ul',
          { key: i },
          x.items.map((li, j) => <li key={j}>{render(li.tokens, level + 1, local)}</li>),
        )
      case 'link':
        return /^https:\/\/[^\s\\]+$/i.test(x.href) ? (
          <a className="link" target="_blank" rel="noreferrer nofollow ugc" key={i} href={x.href}>
            {children}
          </a>
        ) : (
          <span key={i}>{children}</span>
        )
      case 'paragraph':
      case 'heading':
      case 'strong':
      case 'em':
      case 'del':
      case 'blockquote':
        return React.createElement(
          { paragraph: 'p', heading: 'h3' }[x.type] || x.type,
          { key: i },
          children,
        )
      case 'text':
        if (!x.tokens)
          return (
            <React.Fragment key={i}>
              {x.text.split(/(@[\p{L}\p{N}_-]{2,30})/gu).map((s, j) =>
                j % 2 ? (
                  <b key={j} className="mention">
                    {s}
                  </b>
                ) : (
                  s
                ),
              )}
            </React.Fragment>
          )
        return <React.Fragment key={i}>{children}</React.Fragment>
      default:
        return <React.Fragment key={i}>{x.raw}</React.Fragment>
    }
  })
}
export function Markdown({ body, local }) {
  let content = body
  try {
    content = render(marked.lexer(body), 0, local)
  } catch {}
  return <div className="markdown">{content}</div>
}
