import React from 'react'
import { Paperclip, X } from 'lucide-react'
import { useApp } from './common'

export function useFiles(files, setFiles) {
  const { t, notify } = useApp()
  return (added) => {
    const next = [...files, ...added]
    if (
      next.length > 8 ||
      next.some((f) => !f.size || f.size > 10485760) ||
      next.reduce((n, f) => n + f.size, 0) > 26214400
    )
      return notify(
        t(
          '最多 8 个非空文件，每个 10 MiB，合计 25 MiB',
          'Up to 8 non-empty files, 10 MiB each, 25 MiB combined',
        ),
      )
    setFiles(next)
  }
}

export function Files({ files, setFiles }) {
  const { t } = useApp()
  return files.map((file, i) => (
    <button
      type="button"
      key={i}
      onClick={() => setFiles(files.filter((_, j) => j !== i))}
      title={t('移除附件', 'Remove attachment') + ' · ' + file.name}
    >
      <Paperclip size={14} />
      <span>{file.name}</span>
      <X size={14} />
    </button>
  ))
}

export function Picture({ file: result, original }) {
  const { t } = useApp(),
    [open, set] = React.useState(false)
  const [before, compare] = React.useState(false)
  const file = before && original ? original : result
  const ref = React.useRef()
  const src = '/api/preview/' + file.id
  React.useEffect(() => {
    if (!open) return
    const close = (e) => {
      if (e.key === 'Escape') set(false)
    }
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('keydown', close)
      ref.current?.focus({ preventScroll: true })
    }
  }, [open])
  return (
    <>
      {original && (
        <button
          type="button"
          className="link compare"
          aria-pressed={before}
          onClick={() => compare(!before)}
        >
          {before ? t('查看成果', 'Show result') : t('对比原图', 'Show original')}
        </button>
      )}
      <button ref={ref} className="picture" onClick={() => set(true)}>
        <img src={src} loading="lazy" alt={file.name} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={file.name}
          className="lightbox"
          onClick={() => set(false)}
          onKeyDown={(e) => {
            if (e.key === 'Tab') e.preventDefault()
          }}
        >
          <button autoFocus aria-label={t('关闭大图', 'Close image')}>
            ×
          </button>
          <img src={src} alt={file.name} onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </>
  )
}
