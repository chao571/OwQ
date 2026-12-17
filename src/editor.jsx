import React, { useEffect, useRef, useState } from 'react'
import { Eye, FilePenLine, PanelsTopLeft } from 'lucide-react'
import { useApp } from './common'
import { Markdown } from './text'
import './flarum.css'
import './editor.css'

export function Editor({
  value,
  change,
  placeholder,
  limit,
  autoFocus = false,
  send,
  reply = false,
  disabled = false,
}) {
  const { t, en } = useApp()
  const host = useRef(null),
    instance = useRef(null),
    latest = useRef(),
    fallback = useRef(null)
  const [ready, setReady] = useState(false),
    [preview, toggle] = useState(false)
  latest.current = { value, change }
  useEffect(() => {
    let cancelled = false
    const container = document.createElement('div')
    host.current.append(container)
    async function init() {
      const [{ default: Vditor }] = await Promise.all([
        import('vditor'),
        import('vditor/dist/index.css'),
        import('vditor/dist/js/icons/ant.js'),
      ])
      if (cancelled) return
      const editor = new Vditor(container, {
        cdn: '/vditor',
        lang: en ? 'en_US' : 'zh_CN',
        icon: '',
        mode: 'sv',
        value: latest.current.value,
        placeholder,
        cache: { enable: false },
        preview: { mode: 'editor' },
        toolbarConfig: { pin: false },
        toolbar: [
          'headings',
          'bold',
          'italic',
          'strike',
          'quote',
          'list',
          'ordered-list',
          'check',
          'inline-code',
          'code',
          'link',
          'table',
          'undo',
          'redo',
        ],
        hint: { emoji: {} },
        resize: { enable: false },
        minHeight: 90,
        after() {
          if (cancelled) {
            editor.destroy()
            return
          }
          instance.current = editor
          for (const button of container.querySelectorAll('button')) button.type = 'button'
          if (editor.getValue().trimEnd() !== latest.current.value.trimEnd())
            editor.setValue(latest.current.value, true)
          const area = container.querySelector('.vditor-sv')
          area.setAttribute('aria-label', placeholder)
          area.setAttribute('role', 'textbox')
          const focus = document.activeElement === fallback.current
          setReady(true)
          if (focus) editor.focus()
        },
        input(md) {
          if (!cancelled && instance.current) latest.current.change(md.replace(/\n$/, ''))
        },
      })
    }
    init().catch(() => {
      container.hidden = true
    })
    return () => {
      cancelled = true
      instance.current?.destroy()
      instance.current = null
      container.remove()
    }
  }, [])
  useEffect(() => {
    const ed = instance.current
    if (ed && ed.getValue().trimEnd() !== value.trimEnd()) ed.setValue(value, true)
    if (!value) toggle(false)
  }, [value])
  return (
    <div
      className="owq-editor"
      data-preview={preview}
      inert={disabled}
      onKeyDownCapture={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          send()
        }
      }}
    >
      {!ready && (
        <textarea
          ref={fallback}
          rows={3}
          autoFocus={autoFocus}
          maxLength={limit}
          placeholder={placeholder}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      )}
      <div ref={host} className="editor-mount" />
      <div className="editor-head">
        <span>
          <FilePenLine size={16} />
          {t('正文', 'Body')}
        </span>
        <small>
          {value.length} / {limit}
        </small>
      </div>
      <div className="preview-head">
        <span>
          <Eye size={16} />
          {t('实时预览', 'Live preview')}
        </span>
        <button
          type="button"
          className="link end"
          title={preview ? t('显示预览', 'Show preview') : t('收起预览', 'Hide preview')}
          aria-pressed={preview}
          onClick={() => toggle(!preview)}
        >
          <span className="wide-label">
            {preview ? t('显示预览', 'Show preview') : t('收起预览', 'Hide preview')}
          </span>
          <span className="compact-label">
            {preview
              ? t('返回编辑', 'Edit')
              : reply
                ? t('预览回复', 'Preview reply')
                : t('预览', 'Preview')}
          </span>
        </button>
      </div>
      <div className="editor-preview Post-body" aria-label={t('实时预览', 'Live preview')}>
        {value.trim() ? (
          <Markdown body={value} />
        ) : (
          <div className="preview-empty">
            <PanelsTopLeft size={32} strokeWidth={1.5} />
            {t('输入正文后，排版效果会显示在这里', 'Start writing to preview')}
          </div>
        )}
      </div>
    </div>
  )
}
