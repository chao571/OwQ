import React, { useState, useRef, useEffect, useMemo } from 'react'
import { Paperclip, ArrowLeftRight, Download, X, Link2 } from 'lucide-react'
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
              <li key={j} className={a.task ? 'task-item' : undefined}>
                {a.task && (
                  <span className="task-box" aria-hidden="true">
                    {a.checked ? '✓' : ''}
                  </span>
                )}
                {render(a.tokens, depth + 1)}
              </li>
            ))}
          </List>
        )
      }
      case 'table':
        return (
          <div className="table-wrap" key={i}>
            <table>
              <thead>
                <tr>
                  {v.header.map((cell, j) => (
                    <th key={j} style={v.align[j] ? { textAlign: v.align[j] } : undefined}>
                      {render(cell.tokens, depth + 1)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {v.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, j) => (
                      <td key={j} style={v.align[j] ? { textAlign: v.align[j] } : undefined}>
                        {render(cell.tokens, depth + 1)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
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
  const content = useMemo(() => {
    try {
      return render(marked.lexer(body))
    } catch {
      return body
    }
  }, [body])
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
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])
  function replace(next) {
    set(next)
    onChange?.(next)
  }
  function add(list) {
    const incoming = Array.from(list)
    const next = [...files, ...incoming]
    if (
      next.length > 4 ||
      next.some(
        (f) =>
          !f.size ||
          f.size > 2 * 1024 ** 2 ||
          (!f.type?.startsWith('image/') && !/\.(png|jpe?g|gif|webp)$/i.test(f.name)),
      )
    )
      return toast(
        t(
          '最多 4 张 PNG、JPEG、GIF 或 WebP，每张不超过 2 MiB。代码请附 GitHub，大文件或源稿请附网盘链接。',
          'Up to 4 PNG, JPEG, GIF or WebP images, 2 MiB each. Link code on GitHub and large files on cloud storage.',
        ),
      )
    replace(
      next.map((f) =>
        /\.[^.]+$/.test(f.name || '')
          ? f
          : new File([f], 'screenshot.png', { type: f.type, lastModified: f.lastModified }),
      ),
    )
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
          accept="image/png,image/jpeg,image/gif,image/webp"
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
          title={t(
            '粘贴或上传截图，最多 4 张，每张 2 MiB',
            'Paste or upload up to 4 screenshots, 2 MiB each',
          )}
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
            <img
              className="chip-thumb"
              src={previews[i]}
              alt=""
              onError={(e) => {
                e.currentTarget.hidden = true
              }}
            />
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
export function Media({ files, original }) {
  const { t } = useApp()
  return files.filter(imageFile).map((f) => (
    <figure key={f.id}>
      <Image file={f} original={original} />
      <figcaption>
        <a href={'/api/files/' + f.id} download={f.name}>
          <Download size={14} /> {f.name} · {Math.ceil(f.bytes / 1024)} KB · {t('下载', 'Download')}
        </a>
      </figcaption>
    </figure>
  ))
}

const sources = {
  'github.com': 'GitHub',
  'drive.google.com': 'Google Drive',
  'pan.baidu.com': '百度网盘',
  'pan.quark.cn': '夸克网盘',
  'aliyundrive.com': '阿里云盘',
  'alipan.com': '阿里云盘',
  'dropbox.com': 'Dropbox',
  'figma.com': 'Figma',
  'notion.so': 'Notion',
  'notion.site': 'Notion',
}
function source(url) {
  try {
    const u = new URL(url)
    const host = u.hostname
    if (host === 'github.com') {
      const parts = u.pathname.split('/').filter(Boolean)
      if (parts.length >= 2) {
        const base = parts[0] + '/' + parts[1]
        const tail =
          parts[2] === 'pull' && parts[3]
            ? ' #' + parts[3]
            : parts[2] === 'issues'
              ? parts[3]
                ? ' #' + parts[3]
                : '/issues'
              : ''
        return 'GitHub · ' + base + tail
      }
      return 'GitHub'
    }
    return Object.entries(sources).find(([key]) => host === key || host.endsWith('.' + key))?.[1] || host
  } catch {
    return url
  }
}
export function Links({ items = [] }) {
  if (!items.length) return null
  return (
    <div className="row wrap sources">
      {items.map((url) => (
        <External key={url} url={url}>
          <Link2 size={14} />
          <span title={url}>{source(url)}</span>
        </External>
      ))}
    </div>
  )
}
function validLink(value) {
  const s = value.trim()
  if (!s) return true
  try {
    const u = new URL(s)
    return (
      s.length <= 800 && /^https:\/\/[^\s\\]+$/i.test(s) && !!u.hostname && !u.username && !u.password
    )
  } catch {
    return false
  }
}
export function LinkEditor({ value = [], onChange, ref }) {
  const { t } = useApp()
  const [open, set] = useState(false)
  const inputs = useRef([])
  const [warn, warning] = useState(false)
  const invalid = value.findIndex((v) => !validLink(v))
  function showError() {
    set(true)
    warning(true)
    requestAnimationFrame(() => inputs.current[invalid]?.focus())
  }
  React.useImperativeHandle(ref, () => ({
    collect() {
      if (invalid !== -1) {
        showError()
        return null
      }
      return value.map((v) => v.trim()).filter(Boolean)
    },
  }))
  const remove = (i) => onChange(value.filter((_, j) => j !== i))
  return (
    <div className="link-editor">
      <button
        type="button"
        title={t('附加链接', 'Add links')}
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        <Link2 size={18} />
      </button>
      {!open && value.some((v) => v.trim()) && (
        <div className="row wrap link-chips">
          {value.map(
            (v, i) =>
              v.trim() && (
                <button
                  type="button"
                  className="chip"
                  key={i}
                  title={v}
                  aria-label={t('移除链接', 'Remove link') + ' ' + v}
                  onClick={() => remove(i)}
                >
                  <span>{source(v)}</span>
                  <X size={14} />
                </button>
              ),
          )}
        </div>
      )}
      {open && (
        <div className="fields">
          <small>
            {t(
              '代码请附 GitHub，大文件或源稿请附网盘链接。最多 8 条。',
              'Use GitHub for code and cloud links for large files. Up to 8 links.',
            )}
          </small>
          {warn && invalid !== -1 && (
            <small role="alert" className="danger">
              {t(
                '请填写以 https:// 开头的有效链接，不能包含账号或密码。',
                'Use a valid https:// link without credentials.',
              )}
            </small>
          )}
          {[...value, ...(value.length < 8 ? [''] : [])].map((url, i) => (
            <div key={i} className="row">
              <input
                type="url"
                maxLength={800}
                ref={(node) => {
                  inputs.current[i] = node
                }}
                onInvalid={(ev) => {
                  ev.preventDefault()
                  showError()
                }}
                aria-invalid={warn && !validLink(url)}
                placeholder="https://"
                value={url}
                onPaste={(e) => {
                  const urls = e.clipboardData.getData('text').trim().split(/\s+/)
                  if (
                    urls.length > 1 &&
                    urls.every((x) => x.startsWith('https://')) &&
                    urls.length + value.length <= 8
                  ) {
                    e.preventDefault()
                    onChange([...value, ...urls])
                  }
                }}
                onChange={(e) => {
                  const list = value.slice()
                  list[i] = e.target.value
                  onChange(list)
                }}
              />
              {i < value.length && (
                <button
                  type="button"
                  aria-label={t('移除链接', 'Remove link') + ' ' + (i + 1)}
                  onClick={() => remove(i)}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
