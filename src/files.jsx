import React, { useState, useRef, useEffect } from 'react'
import { Paperclip, ArrowLeftRight, Download, X, Play } from 'lucide-react'
import { marked } from 'marked'
import { CopyButton, useApp, External, api } from './common'

// Render a small allow-list of tokens with React escaping. No HTML or remote image loads.
function render(tokens, depth = 0) {
  if (depth > 16) return null
  return tokens.map((v, i) => {
    const child = v.tokens ? render(v.tokens, depth + 1) : v.text
    switch (v.type) {
      case 'space':
        return null
      case 'paragraph':
        return <p key={i}>{child}</p>
      case 'heading':
        return <h3 key={i}>{child}</h3>
      case 'br':
        return <br key={i} />
      case 'strong':
        return <strong key={i}>{child}</strong>
      case 'em':
        return <em key={i}>{child}</em>
      case 'del':
        return <del key={i}>{child}</del>
      case 'blockquote':
        return <blockquote key={i}>{child}</blockquote>
      case 'list': {
        const List = v.ordered ? 'ol' : 'ul'
        return (
          <List key={i}>
            {v.items.map((a, j) => (
              <li key={j}>{render(a.tokens, depth + 1)}</li>
            ))}
          </List>
        )
      }
      case 'link':
        return /^https:\/\//i.test(v.href) ? (
          <External key={i} url={v.href}>
            {child}
          </External>
        ) : (
          <span key={i}>{child}</span>
        )
      case 'code':
        return (
          <section className="code" key={i}>
            <div className="row">
              <small>{v.lang}</small>
              <CopyButton value={v.text} />
            </div>
            <pre>
              <code>{v.text}</code>
            </pre>
          </section>
        )
      case 'codespan':
        return <code key={i}>{v.text}</code>
      case 'hr':
        return <hr key={i} />
      default:
        return <React.Fragment key={i}>{child ?? v.raw}</React.Fragment>
    }
  })
}
export function Markdown({ body }) {
  let content = body
  try {
    content = render(marked.lexer(body))
  } catch {
    /* Plain text fallback. */
  }
  return <div className="markdown">{content}</div>
}
export function Text({ p, event }) {
  const { t, en, home, act } = useApp()
  const [translation, set] = useState()
  const key = String(en) + ':' + (event || p).updated
  const translated = translation?.key === key
  return (
    <>
      <Markdown body={translated ? translation.text : (event || p).body} />
      {home.ai && !p.private && (
        <button
          className="link"
          onClick={() =>
            translated
              ? set(null)
              : act(async () =>
                  set({
                    key,
                    ...(await api('posts/' + p.id + '/translate', {
                      lang: en ? 'en' : 'zh',
                      event: event?.id,
                    })),
                  }),
                )
          }
        >
          {translated ? t('查看原文', 'Show original') : t('译成中文', 'Translate to English')}
        </button>
      )}
    </>
  )
}
export function useFiles(onChange, initial = []) {
  const [files, set] = useState(initial)
  const { toast, t } = useApp()
  function replace(next) {
    set(next)
    onChange?.(next)
  }
  function add(list) {
    const next = [...files, ...list]
    if (
      next.length > 8 ||
      next.some((f) => !f.size || f.size > 10485760) ||
      next.reduce((n, f) => n + f.size, 0) > 26214400
    )
      return toast(
        t('最多 8 个非空文件，每个 10 MiB，合计 25 MiB', '8 nonempty files, 10 MiB each, 25 MiB total'),
      )
    replace(next)
  }
  const input = useRef()
  return {
    files,
    add,
    clear: () => set([]),
    handlers: {
      onPaste: (e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault()
          add(e.clipboardData.files)
        }
      },
      onDragOver: (e) => e.preventDefault(),
      onDrop: (e) => {
        e.preventDefault()
        add(e.dataTransfer.files)
      },
    },
    picker: (
      <>
        <input
          type="file"
          multiple
          hidden
          ref={input}
          onChange={(e) => {
            add(e.target.files)
            e.target.value = ''
          }}
        />
        <button
          type="button"
          title={t('添加附件', 'Attach files')}
          onClick={() => input.current.click()}
        >
          <Paperclip size={19} />
        </button>
      </>
    ),
    list: files.length > 0 && (
      <div className="row wrap">
        {files.map((f, i) => (
          <button
            type="button"
            className="chip"
            key={i}
            onClick={() => replace(files.filter((_, j) => j !== i))}
          >
            {f.name}
            <X size={14} />
          </button>
        ))}
      </div>
    ),
  }
}
export const preview = (id) => '/api/preview/' + id
export const imageFile = (f) => f.mime === 'image/webp'
function Image({ file, original }) {
  const { t } = useApp()
  const [before, switchTo] = useState(false)
  const [big, zoom] = useState(false)
  const ref = useRef()
  useEffect(() => {
    if (!big) return
    const trigger = ref.current
    return () => trigger?.focus({ preventScroll: true })
  }, [big])
  const f = before ? original : file
  return (
    <>
      {original && (
        <button className="compare" aria-pressed={before} onClick={() => switchTo(!before)}>
          <ArrowLeftRight size={16} />
          {before ? t('查看成果', 'Show result') : t('对比原图', 'Show original')}
        </button>
      )}
      <button className="picture" ref={ref} onClick={() => zoom(true)}>
        <img src={preview(f.id)} alt={f.name} loading="lazy" />
      </button>
      {big && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={f.name}
          onClick={() => zoom(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') zoom(false)
            if (e.key === 'Tab') e.preventDefault()
          }}
        >
          <button autoFocus className="close-image" aria-label={t('关闭大图', 'Close image')}>
            <X size={23} />
          </button>
          <img src={preview(f.id)} alt={f.name} />
        </div>
      )}
    </>
  )
}
function Interactive({ file }) {
  const { t } = useApp()
  const [open, set] = useState(false)
  return (
    <>
      <button className="soft" onClick={() => set(!open)}>
        {open ? <X size={16} /> : <Play size={16} />}
        {open
          ? t('关闭预览', 'Close preview')
          : file.mime === 'image/svg+xml'
            ? t('预览矢量图', 'Preview SVG')
            : t('运行沙盒预览', 'Run sandbox preview')}
      </button>
      {open && (
        <iframe
          sandbox="allow-scripts"
          title={file.name}
          referrerPolicy="no-referrer"
          src={preview(file.id)}
        />
      )}
    </>
  )
}
export function Media({ files, original }) {
  const { t } = useApp()
  return files.map((f) => (
    <figure key={f.id}>
      {imageFile(f) ? (
        <Image file={f} original={original} />
      ) : f.mime?.startsWith('audio/') ? (
        <audio controls preload="metadata" src={preview(f.id)} />
      ) : f.mime?.startsWith('video/') ? (
        <video controls playsInline preload="metadata" src={preview(f.id)} />
      ) : (
        f.mime && <Interactive file={f} />
      )}
      <figcaption>
        <a href={'/api/files/' + f.id} download={f.name}>
          <Download size={14} /> {f.name} · {Math.ceil(f.bytes / 1024)} KB · {t('下载', 'Download')}
        </a>
      </figcaption>
    </figure>
  ))
}
