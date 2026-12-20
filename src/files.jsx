import { postImageLimit } from '../shared/image-limits.js'
import React from 'react'
import { createPortal } from 'react-dom'
import { Paperclip, X } from 'lucide-react'
import { useApp } from './common'

// Give each picture a short, unique name so it can be placed in the text as ![name](attachment:name).
function rename(added, existing) {
  const taken = new Set(existing.map((f) => f.name.replace(/\.[^.]+$/, '')))
  return [...added].map((f) => {
    const ext = (f.name.match(/\.[a-z0-9]{1,5}$/i)?.[0] || '.' + f.type.split('/')[1]).toLowerCase()
    const base =
      f.name
        .replace(/\.[^.]+$/, '')
        .replace(/[^\p{L}\p{N}_-]+/gu, '-')
        .slice(0, 40) || 'image'
    let stem = base
    for (let n = 2; taken.has(stem); n++) stem = base + '-' + n
    taken.add(stem)
    return stem + ext === f.name ? f : new File([f], stem + ext, { type: f.type })
  })
}
export const attachmentMarkup = (f) => '![' + f.name + '](attachment:' + encodeURI(f.name) + ')'
// Redraw photos before upload: the picture keeps its rotation, and camera data such as
// location stays on the device. Other formats are sent as they are.
async function redraw(file) {
  if (file.type !== 'image/jpeg' || typeof createImageBitmap !== 'function') return file
  try {
    const bitmap = await createImageBitmap(file)
    const limit = bitmap.height >= bitmap.width * 2 ? 1600 : 2400
    const scale = Math.min(1, limit / bitmap.width)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
    return blob ? new File([blob], file.name, { type: 'image/jpeg' }) : file
  } catch {
    return file
  }
}

export function useFiles(files, setFiles, place, existing = [], isPlaced = () => true) {
  const { t, notify } = useApp()
  return async (selection) => {
    const input = Array.from(selection)
    const available = postImageLimit - files.filter(isPlaced).length - existing.filter(isPlaced).length
    const added = []
    // Decode one image at a time to limit peak memory on phones.
    if (input.length <= available) {
      for (const file of input) added.push(await redraw(file))
    }
    const named = rename(added, [...existing, ...files])
    const next = [...files, ...named]
    // Keep names reserved for undo, but count only pictures still in the draft.
    const active = [...files.filter(isPlaced), ...named]
    if (
      input.length > available ||
      active.reduce((n, f) => n + f.size, 0) > 20 * 1048576 ||
      active.some((f) => !f.size || f.size > 10485760 || !/^image\/(png|jpeg|webp|gif)$/.test(f.type))
    )
      return notify(
        t(
          '仅支持最多 10 张图片，合计 20 MiB，每张 10 MiB。其他文件请添加外链。',
          'Up to 10 images, 20 MiB total, 10 MiB each. Link other files.',
        ),
      )
    setFiles(next)
    place?.(named)
  }
}

export function Files({ files, setFiles, onRemove }) {
  const { t } = useApp()
  if (!files.length) return null
  return (
    <div className="upload-chips wrap">
      {files.map((file, i) => (
        <button
          type="button"
          key={i}
          onClick={() => {
            setFiles(files.filter((_, j) => j !== i))
            onRemove?.(file)
          }}
          title={t('移除图片', 'Remove image') + ' ' + (i + 1)}
        >
          <Paperclip size={14} />
          <span>
            {t('图片', 'Image')} {i + 1}
          </span>
          <X size={14} />
        </button>
      ))}
    </div>
  )
}

// Older attachments have no stored dimensions. Let the browser use the
// intrinsic size in that case, retaining the CSS limits for large images.
export function imageSize(file, limit) {
  if (!(file?.width > 0 && file.height > 0)) return undefined
  const ratio = file.width / file.height
  return {
    width: Math.min(file.width, limit * ratio) + 'px',
    aspectRatio: String(ratio),
    objectFit: 'contain',
  }
}

export function Picture({ file: result, original }) {
  const { t } = useApp(),
    [open, set] = React.useState(false)
  const [before, compare] = React.useState(false)
  const file = before && original ? original : result
  const src = '/api/preview/' + file.id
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
      <button type="button" className="picture" onClick={() => set(true)}>
        <img src={src} loading="lazy" alt={file.name} style={imageSize(file, 290)} />
      </button>
      {open && <ImagePreview src={src} alt={file.name} close={() => set(false)} />}
    </>
  )
}

export function ImagePreview({ src, alt, close }) {
  const { t } = useApp()
  const ref = React.useRef(null)
  const local = src.startsWith('/api/preview/')
  const [full, setFull] = React.useState(local)
  React.useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      className="lightbox"
      aria-label={t('图片预览', 'Image preview')}
      onCancel={close}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) close()
      }}
    >
      <button type="button" aria-label={t('关闭大图', 'Close image')} onClick={close}>
        ×
      </button>
      <img
        src={full ? src + '?full=1' : src}
        referrerPolicy="no-referrer"
        alt={alt}
        onError={() => setFull(false)}
      />
      {local && (
        <a download href={src.replace('/api/preview/', '/api/files/')}>
          {t('下载原图', 'Download original')}
        </a>
      )}
    </dialog>,
    document.body,
  )
}
