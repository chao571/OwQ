import React, { useEffect, useRef, useState } from 'react'
import { Globe, ArrowUpRight } from 'lucide-react'
import { useApp } from './common'

// Free one-step hosting for a finished web page. Nothing is uploaded to OwQ: people upload there,
// claim the site so it stays up, and paste its address back here.
const hosts = (zh) => [
  { name: 'EdgeOne Drop', url: zh ? 'https://pages.edgeone.ai/zh/drop' : 'https://pages.edgeone.ai/drop' },
  { name: 'Vercel Drop', url: 'https://vercel.com/drop' },
  { name: 'Cloudflare Drop', url: 'https://cloudflare.com/drop' },
]
export function ShowcaseButton() {
  const { t, lang } = useApp()
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => !box.current?.contains(e.target) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <span className="site-drop" ref={box}>
      <button
        type="button"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <Globe size={17} />
        {t('网站在线展示', 'Show a website')}
      </button>
      {open && (
        <span className="site-drop-panel" role="dialog" aria-label={t('网站在线展示', 'Show a website')}>
          {hosts(lang?.startsWith('zh')).map((h) => (
            <a key={h.name} href={h.url} target="_blank" rel="noopener noreferrer">
              {h.name}
              <ArrowUpRight size={14} />
            </a>
          ))}
          <small>
            {t(
              '上传后记得点 Claim（认领），网站才会长期保存，再把网址贴回来。',
              'After uploading, click Claim so the site is kept, then paste its address here.',
            )}
          </small>
        </span>
      )}
    </span>
  )
}
