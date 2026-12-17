import React, { useState, useRef } from 'react'
import { Link2, X, Paperclip } from 'lucide-react'
import { useApp } from './common'
function External({ url, children }) {
  if (!validLink(url)) return null
  return (
    <a className="link" href={url} rel="noreferrer" target="_blank">
      {children}
    </a>
  )
}
export function useScreenshots() {
  const [files, set] = useState([])
  const { notify: toast, t } = useApp()
  function replace(next) {
    set(next)
  }
  function add(list) {
    const incoming = Array.from(list)
    const next = [...files, ...incoming]
    if (
      next.length > 4 ||
      next.reduce((n, f) => n + f.size, 0) > 20 * 1048576 ||
      next.some(
        (f) =>
          !f.size ||
          f.size > 10 * 1024 ** 2 ||
          (!f.type?.startsWith('image/') && !/\.(png|jpe?g|gif|webp)$/i.test(f.name)),
      )
    )
      return toast(
        t(
          '最多 4 张 PNG、JPEG、GIF 或 WebP，合计 20 MiB，每张不超过 10 MiB。代码请附 GitHub，大文件或源稿请附网盘链接。',
          'Up to 4 PNG, JPEG, GIF or WebP images, 20 MiB total, 10 MiB each. Link code on GitHub and large files on cloud storage.',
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
            '粘贴或上传截图，最多 4 张，合计 20 MiB，每张 10 MiB',
            'Paste or upload up to 4 screenshots, 10 MiB each',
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
            {f.name}
            <X size={14} />
          </button>
        ))}
      </div>
    ),
  }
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
