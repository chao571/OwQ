import { FaceSwitch } from './face'
import { createPortal } from 'react-dom'
import React, { useState, useLayoutEffect, useRef, useMemo } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { useApp } from './common'
import { LinkCard } from './link-card'
import { readShare } from '../shared/share.js'

// Promote the actual form to the top layer. Moving/remounting the editor would
// reset its history and IME selection and separate it from its submit controls.
export function ExpandWriter() {
  const { t } = useApp()
  const [full, toggle] = useState(false)
  const button = useRef(null)
  const [banner] = useState(() => document.createElement('div'))
  useLayoutEffect(() => {
    if (!full) return
    const root = button.current.closest('.note-card,.edit-box,.dm-compose')
    const input = root.querySelector('.rich-body,textarea')
    const top = root.scrollTop
    banner.className = 'writer-banner'
    root.prepend(banner)
    root.setAttribute('data-expanded-writer', '')
    if (root.showPopover) {
      root.setAttribute('popover', 'manual')
      root.showPopover()
    }
    input?.focus({ preventScroll: true })
    function key(e) {
      if (
        e.key === 'Escape' &&
        !e.isComposing &&
        !e.target.closest('.write-link,dialog,select') &&
        !document.querySelector('dialog[open]')
      ) {
        e.stopPropagation()
        e.preventDefault()
        toggle(false)
      }
    }
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('keydown', key, true)
      if (root.isConnected && root.hidePopover && root.matches(':popover-open')) root.hidePopover()
      banner.remove()
      root.removeAttribute('popover')
      root.removeAttribute('data-expanded-writer')
      root.scrollTop = top
      if (root.isConnected && button.current) button.current.focus({ preventScroll: true })
    }
  }, [full])
  const label = full ? t('退出全屏', 'Exit full screen') : t('全屏编辑', 'Full screen')
  return (
    <>
      {full && createPortal(<FaceSwitch composing expression="rest" />, banner)}
      <button
        type="button"
        ref={button}
        className="expand-writer"
        aria-pressed={full}
        aria-label={label}
        title={label}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => toggle(!full)}
      >
        {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        <span>{label}</span>
      </button>
    </>
  )
}

export function DraftLinks({ doc, text, local }) {
  const urls = useMemo(() => {
    const found = new Set()
    const add = (s) => {
      const url = readShare(s)?.url
      if (url && found.size < 8) found.add(url)
    }
    function scan(s) {
      for (const [raw] of s.matchAll(/https:\/\/[^\s<>"，。！？；、【】（）]+/gi))
        add(raw.replace(/[.,;!?]+$/, '').replace(/\)$/, (m) => (raw.includes('(') ? m : '')))
    }
    if (doc)
      doc.descendants((node) => {
        if (node.type.spec.code || found.size === 8) return false
        if (!node.isText || node.marks.some((m) => m.type.name === 'code')) return
        const link = node.marks.find((m) => m.type.name === 'link')
        if (link) add(link.attrs.href)
        else scan(node.text)
      })
    else if (text) scan(text)
    return [...found]
  }, [doc, text])
  if (!urls.length) return null
  return (
    <div className="draft-links">
      {urls.map((url) => (
        <LinkCard key={url} item={{ url }} local={local} delay={950} />
      ))}
    </div>
  )
}
