import React, { useState, useRef, useLayoutEffect } from 'react'
import {
  Bold,
  Italic,
  Strikethrough,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Code,
  SquareCode,
  Table2,
  Undo2,
  Redo2,
  ImagePlus,
  ChevronDown,
} from 'lucide-react'
import { useApp } from './common'
import { driveShare, readShare } from '../shared/share.js'
import { createPortal } from 'react-dom'
import { LinkCard } from './link-card'
import { ExpandWriter } from './write-tools'
import { ShowcaseButton } from './showcase'
import './flarum.css'
import './editor.css'
import './writing.css'

let ready
export function warmEditor() {
  return import('./rich').then((module) => (ready = module))
}

function Toolbar({ ed, t }) {
  function tool(Icon, label, action, mark, disabled = false) {
    return (
      <button
        type="button"
        title={label}
        aria-label={label}
        disabled={!ed || disabled}
        aria-pressed={mark ? ed?.isActive(mark) : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={action}
      >
        <Icon size={17} />
      </button>
    )
  }
  const level = ed?.getAttributes('heading').level || 0
  const table = ed?.isActive('table')
  return (
    <>
      <div className="format-bar" role="group" aria-label={t('文本格式', 'Formatting')}>
        <label className="block-style">
          {level ? 'H' + level : t('正文', 'Text')}
          <ChevronDown size={13} />
          <select
            disabled={!ed}
            aria-label={t('段落样式', 'Paragraph style')}
            value={level}
            onChange={(e) => {
              const n = Number(e.target.value)
              const c = ed.chain().focus()
              if (n) c.setHeading({ level: n }).run()
              else c.setParagraph().run()
            }}
          >
            <option value="0">{t('正文', 'Text')}</option>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {t('标题', 'Heading')} {n}
              </option>
            ))}
          </select>
        </label>
        <i />
        {tool(
          Bold,
          t('加粗', 'Bold') + ' (Ctrl+B)',
          () => ed.chain().focus().toggleBold().run(),
          'bold',
        )}
        {tool(
          Italic,
          t('斜体', 'Italic') + ' (Ctrl+I)',
          () => ed.chain().focus().toggleItalic().run(),
          'italic',
        )}
        {tool(
          Strikethrough,
          t('删除线', 'Strikethrough'),
          () => ed.chain().focus().toggleStrike().run(),
          'strike',
        )}
        <i />
        {tool(
          List,
          t('项目列表', 'Bullet list'),
          () => ed.chain().focus().toggleBulletList().run(),
          'bulletList',
        )}
        {tool(
          ListOrdered,
          t('有序列表', 'Ordered list'),
          () => ed.chain().focus().toggleOrderedList().run(),
          'orderedList',
        )}
        {tool(
          ListChecks,
          t('任务列表', 'Task list'),
          () => ed.chain().focus().toggleTaskList().run(),
          'taskList',
        )}
        {tool(
          Quote,
          t('引用', 'Quote'),
          () => ed.chain().focus().toggleBlockquote().run(),
          'blockquote',
        )}
        {tool(Code, t('行内代码', 'Inline code'), () => ed.chain().focus().toggleCode().run(), 'code')}
        {tool(
          SquareCode,
          t('代码块', 'Code block'),
          () => ed.chain().focus().toggleCodeBlock().run(),
          'codeBlock',
        )}
        {tool(
          Table2,
          t('插入表格', 'Insert table'),
          () => ed.chain().focus().insertTable({ rows: 3, cols: 3 }).run(),
          'table',
          table,
        )}
        <i />
        {tool(Undo2, t('撤销', 'Undo'), () => ed.chain().focus().undo().run(), null, !ed?.can().undo())}
        {tool(Redo2, t('重做', 'Redo'), () => ed.chain().focus().redo().run(), null, !ed?.can().redo())}
      </div>
      {table && (
        <div className="table-tools">
          {[
            ['addRowAfter', t('加行', 'Add row')],
            ['addColumnAfter', t('加列', 'Add column')],
            ['deleteRow', t('删行', 'Delete row')],
            ['deleteColumn', t('删列', 'Delete column')],
            ['deleteTable', t('删除表格', 'Delete table')],
          ].map(([op, label]) => (
            <button key={op} type="button" onClick={() => ed.chain().focus()[op]().run()}>
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

export function Editor({
  value,
  change,
  placeholder,
  limit,
  onShare,
  collectLinks,
  files = [],
  existing = [],
  addImages,
  showcase,
  pasteImages = addImages,
  autoFocus = false,
  send,
  local = false,
  expandable = false,
  disabled = false,
  insert,
  mentions,
}) {
  const { t } = useApp()
  const host = useRef(null),
    fallback = useRef(null),
    picker = useRef(null),
    latest = useRef(),
    urls = useRef(new Map())
  const cards = useRef(new Map())
  const [ed, set] = useState(null)
  const [module, loaded] = useState(() => ready)
  const [converting, setConverting] = useState(false)
  const [failed, setFailed] = useState(false)
  const richDraft = useRef(!!value && /!\[|https?:\/\/|&nbsp;|^#{1,6} |\*\*/m.test(value))
  // Keep standalone links visible as cards even when the editor chunk is slow or unavailable.
  const plainLinks = !ed && (!richDraft.current || failed) && !converting
    ? value.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    : []
  const previewPlain = plainLinks.length > 0 && plainLinks.length <= 8 &&
    plainLinks.every((url) => /^https:\/\/\S+$/i.test(url) && readShare(url))
  const [, refresh] = React.useReducer((n) => n + 1, 0)
  const last = useRef(value)
  latest.current = { value, change }
  function register(file) {
    if (!urls.current.has(file))
      urls.current.set(file, file.id ? '/api/preview/' + file.id : URL.createObjectURL(file))
  }
  function source(src) {
    if (/^https:\/\//i.test(src)) return src
    if (!src?.startsWith('attachment:')) return
    try {
      const stem = decodeURI(src.slice(11)).replace(/\.[^.]+$/, '')
      for (const [file, url] of urls.current) if (file.name.replace(/\.[^.]+$/, '') === stem) return url
    } catch {}
  }
  useLayoutEffect(() => {
    for (const file of [...existing, ...files]) register(file)
    for (const [file, url] of urls.current)
      if (!files.includes(file) && !existing.includes(file)) {
        if (!file.id) URL.revokeObjectURL(url)
        urls.current.delete(file)
      }
  }, [files, existing])
  useLayoutEffect(() => {
    if (module) return
    let cancelled = false
    warmEditor().then(
      (value) => {
        if (!cancelled) loaded(value)
      },
      () => {
        if (!cancelled) setFailed(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [module])
  // Install the view and remove the native field in a single paint.
  useLayoutEffect(() => {
    if (!module || converting) return
    let editor,
      cancelled = false
    try {
      const { createEditor } = module
      const area = fallback.current
      const focus =
        area === document.activeElement ||
        (area.hidden && autoFocus && document.activeElement === document.body)
      last.current = latest.current.value
      editor = createEditor(
        host.current,
        last.current,
        source,
        (md) => {
          if (cancelled) return
          last.current = md
          latest.current.change(md)
        },
        () => {
          if (!cancelled) refresh()
        },
        (dom, url) => {
          cards.current.set(dom, url)
          return () => cards.current.delete(dom)
        },
      )
      set(editor)
      if (focus) {
        // For plain text the first paragraph starts at document position 1.
        const doc = editor.state.doc
        if (doc.childCount === 1 && doc.firstChild.isTextblock && doc.textContent === area.value) {
          editor.commands.setTextSelection({
            from: area.selectionStart + 1,
            to: area.selectionEnd + 1,
          })
        } else editor.commands.setTextSelection(doc.content.size - 1)
        editor.view.focus()
      }
    } catch {
      setFailed(true)
    }
    return () => {
      cancelled = true
      editor?.destroy()
      for (const [file, url] of urls.current) if (!file.id) URL.revokeObjectURL(url)
      urls.current.clear()
    }
  }, [module, converting])
  useLayoutEffect(() => {
    if (!ed) return
    ed.view.dom.setAttribute('aria-label', placeholder || t('正文', 'Body'))
    if (last.current !== value) {
      last.current = value
      ed.chain()
        .setMeta('addToHistory', false)
        .setContent(value, { contentType: 'markdown', emitUpdate: false })
        .run()
    }
  }, [ed, value, placeholder, t])
  if (insert)
    insert.current = (added) => {
      if (!ed || ed.isDestroyed) return false
      added.forEach(register)
      // Re-selecting a file after a reload should restore its original location.
      const restored = new Set()
      ed.view.dom.querySelectorAll('img[data-attachment]').forEach((img) => {
        const url = source(img.dataset.attachment)
        if (!url) return
        img.src = url
        restored.add(url)
        delete img.dataset.missing
      })
      added = added.filter((file) => !restored.has(urls.current.get(file)))
      if (!added.length) return true
      return ed
        .chain()
        .focus()
        .insertContent(
          added.map((file) => ({
            type: 'image',
            attrs: { alt: file.name, src: 'attachment:' + encodeURI(file.name) },
          })),
        )
        .run()
    }
  const cursor =
    mentions && ed && !ed.isDestroyed && ed.state.selection.empty ? ed.state.selection.$from : null
  const prefix =
    cursor && !cursor.parent.type.spec.code
      ? cursor.parent.textBetween(0, cursor.parentOffset, ' ', ' ')
      : ''
  const query = prefix.match(/(?:^|[^\p{L}\p{N}_.@-])@([\p{L}\p{N}_-]{0,30})$/u)?.[1]
  const matches =
    query == null
      ? []
      : mentions.filter((name) => name.toLowerCase().startsWith(query.toLowerCase())).slice(0, 6)
  function mention(name) {
    const start = cursor.pos - (query == null ? 0 : query.length + 1)
    const space = query == null && /[\p{L}\p{N}_.@-]$/u.test(prefix) ? ' ' : ''
    ed.chain()
      .focus()
      .insertContentAt(
        { from: start, to: cursor.pos },
        { type: 'text', text: space + '@' + (name ? name + ' ' : '') },
      )
      .run()
  }
  return (
    <div
      className="writing"
      inert={disabled}
      onPasteCapture={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault()
          e.stopPropagation()
          pasteImages?.(e.clipboardData.files)
          return
        }
        const text = e.clipboardData.getData('text/plain')
        const standalone = /^https:\/\/\S+$/.test(text.trim())
        const item = onShare && (collectLinks && standalone ? readShare(text.trim()) : driveShare(text))
        if (item && (collectLinks || !standalone)) {
          e.preventDefault()
          e.stopPropagation()
          onShare(text, item)
        }
      }}
      onKeyDownCapture={(e) => {
        if (
          e.key === 'Enter' &&
          (e.ctrlKey || e.metaKey) &&
          !e.nativeEvent.isComposing &&
          !ed?.view.composing
        ) {
          e.preventDefault()
          e.stopPropagation()
          send()
        }
      }}
    >
      <div className="write-sheet" aria-busy={!ed && !failed}>
        <Toolbar ed={ed} t={t} />
        {!ed && (
          <textarea
            ref={fallback}
            hidden={richDraft.current && !failed}
            aria-label={placeholder || t('正文', 'Body')}
            onCompositionStart={() => {
              setConverting(true)
            }}
            onCompositionEnd={() => {
              setConverting(false)
            }}
            rows={5}
            autoFocus={autoFocus}
            maxLength={limit}
            placeholder={placeholder}
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        )}
        {previewPlain && (
          <div className="plain-previews">
            {plainLinks.map((url, i) => (
              <LinkCard key={i + ':' + url} item={{ url }} local={local} delay={650} />
            ))}
          </div>
        )}
        {!ed && !failed && richDraft.current && (
          <div className="editor-pending" role="status" aria-label={t('正在加载…', 'Loading…')} />
        )}
        <div
          ref={host}
          className="write-page"
          data-empty={(ed?.isEmpty && !ed.isActive('heading') && !ed.isFocused) || undefined}
          data-hint={placeholder}
        />
        {Array.from(cards.current, ([dom, url]) =>
          createPortal(<LinkCard item={{ url }} local={local} delay={650} />, dom),
        )}
      </div>
      {matches.length > 0 && (
        <div className="wrap mention-options" role="group" aria-label={t('本帖参与者', 'Participants')}>
          {matches.map((name) => (
            <button
              type="button"
              key={name}
              className="outline small"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mention(name)}
            >
              @{name}
            </button>
          ))}
        </div>
      )}
      <div className="write-bottom">
        {expandable && <ExpandWriter />}
        {addImages && (
          <>
            <input
              hidden
              type="file"
              ref={picker}
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              onChange={(e) => {
                addImages(e.target.files)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => picker.current.click()}
            >
              <ImagePlus size={17} />
              {t('插入图片', 'Insert image')}
            </button>
          </>
        )}
        {showcase && (
          <ShowcaseButton
            onAdd={(url) => {
              // The site goes after the text, where it is shown live.
              if (ed && !ed.isDestroyed)
                return ed
                  .chain()
                  .insertContentAt(ed.state.doc.content.size, {
                    type: 'paragraph',
                    content: [{ type: 'urlCard', attrs: { url } }],
                  })
                  .run()
              change((value.trim() ? value.trimEnd() + '\n\n' : '') + url)
            }}
          />
        )}
        {mentions && (
          <button
            type="button"
            aria-label={t('提及用户', 'Mention user')}
            disabled={!cursor}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => mention('')}
          >
            @
          </button>
        )}
        <small data-over={value.length > limit || undefined}>
          {value.length} / {limit}
        </small>
      </div>
    </div>
  )
}
