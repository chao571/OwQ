import React, { useState } from 'react'
import { ImagePreview, imageSize } from './files'
import { LinkCard } from './link-card'
import { marked } from 'marked'
import { cjkEmphasis } from '../shared/cjk-strong.js'
import { Copy, Check } from 'lucide-react'
import { useApp } from './common'
marked.use(cjkEmphasis)
// Images placed in the text as ![name](attachment:name) are looked up here by file name.
export const InlineImages = React.createContext({})
// The server may convert an image (for example to WebP), so files are matched by name without extension.
export const imageKey = (name = '') => name.replace(/\.[^.]+$/, '')
export const attachmentNames = (body = '') =>
  new Set(
    [...body.matchAll(/!\[[^\]]*\]\(attachment:([^)\s]+)\)/g)].map((m) => {
      try {
        return imageKey(decodeURI(m[1]))
      } catch {
        return m[1]
      }
    }),
  )
function Inline({ token }) {
  const images = React.useContext(InlineImages)
  const [open, setOpen] = useState(false)
  let name = ''
  if (token.href.startsWith('attachment:')) {
    try {
      name = decodeURI(token.href.slice(11))
    } catch {
      return <span>{token.text}</span>
    }
  }
  const file = name && images[imageKey(name)]
  const src = name
    ? file
      ? '/api/preview/' + file.id
      : null
    : /^https:\/\/[^\s\\]+$/i.test(token.href)
      ? token.href
      : ''
  if (!src) return <span className="missing-image">{token.text || name}</span>
  return (
    <>
      <img
        className="inline-image"
        style={imageSize(file, 520)}
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            setOpen(true)
          }
        }}
        src={src}
        alt={token.text || name}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
      {open && <ImagePreview src={src} alt={token.text || name} close={() => setOpen(false)} />}
    </>
  )
}
export function CopyText({ text, children, compact = false }) {
  const { t } = useApp(),
    [state, set] = useState('')
  return (
    <>
      <button
        type="button"
        className={compact ? 'link copy-short' : 'link'}
        aria-label={compact ? (state === 'ok' ? t('已复制', 'Copied') : children) : undefined}
        title={compact ? children : undefined}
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
        {!compact && (state === 'ok' ? t('已复制', 'Copied') : children)}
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
              embed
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
          { key: i, className: x.items.some((li) => li.task) ? 'task-list' : undefined },
          x.items.map((li, j) => (
            <li key={j}>
              {li.task && <input type="checkbox" checked={!!li.checked} disabled readOnly />}
              {render(
                li.tokens.filter((y) => y.type !== 'checkbox'),
                level + 1,
                local,
              )}
            </li>
          )),
        )
      case 'checkbox':
        return null
      case 'image':
        return <Inline key={i} token={x} />
      case 'table':
        return (
          <div className="table-scroll" key={i}>
            <table>
              <thead>
                <tr>
                  {x.header.map((c, j) => (
                    <th key={j} style={{ textAlign: x.align[j] || undefined }}>
                      {render(c.tokens, level + 1, local)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {x.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((c, j) => (
                      <td key={j} style={{ textAlign: x.align[j] || undefined }}>
                        {render(c.tokens, level + 1, local)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
              {x.text
                .replace(/&nbsp;/g, '\u00a0')
                .split(/(@[\p{L}\p{N}_-]{2,30})/gu)
                .map((s, j) =>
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
    // Each new line in the editor is a line break, as people expect when they type.
    content = render(marked.lexer(body, { ...marked.defaults, gfm: true, breaks: true }), 0, local)
  } catch {}
  return <div className="markdown">{content}</div>
}
