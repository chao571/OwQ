import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Globe, ArrowUpRight, Info } from 'lucide-react'
import { useApp } from './common'

// Free one-step hosting for a finished web page. Nothing is uploaded to OwQ: people upload there,
// claim the site so it stays up, and paste its address back here.

const CloudflareMark = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <path
      fill="#F38020"
      d="M28.6 27.5H8.9a1 1 0 0 1-.9-1.3 5 5 0 0 1 4.4-3.6 7.6 7.6 0 0 1 14.5-2.9 5.3 5.3 0 0 1 3.6.6 1 1 0 0 1 .4 1.2l-1.4 5.3a1 1 0 0 1-.9.7Z"
    />
    <path
      fill="#FAAE40"
      d="M33.4 27.5h-2.3a.6.6 0 0 1-.6-.8l1-3.7a.6.6 0 0 1 .7-.5 4 4 0 0 1 2.4 1.4 2.6 2.6 0 0 1-1.2 3.6Z"
    />
  </svg>
)
const VercelMark = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <path fill="currentColor" d="M20 10 31 29H9Z" />
  </svg>
)
const EdgeOneMark = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <defs>
      <linearGradient id="eo-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#36C5FF" />
        <stop offset="1" stopColor="#0A5BFF" />
      </linearGradient>
    </defs>
    <path
      fill="none"
      stroke="url(#eo-g)"
      strokeWidth="4.4"
      strokeLinecap="round"
      d="M29 15.5A10 10 0 1 0 29 24.5M12.5 20H29"
    />
  </svg>
)

const hosts = (zh) => [
  {
    key: 'cloudflare',
    name: 'Cloudflare Drop',
    url: 'https://cloudflare.com/drop',
    mark: CloudflareMark,
    note: ['全球访问快，免费', 'Fast worldwide, free'],
  },
  {
    key: 'vercel',
    name: 'Vercel Drop',
    url: 'https://vercel.com/drop',
    mark: VercelMark,
    note: ['拖入文件夹即可上线', 'Drop a folder and it’s live'],
  },
  {
    key: 'edgeone',
    name: 'EdgeOne Drop',
    url: zh ? 'https://pages.edgeone.ai/zh/drop' : 'https://pages.edgeone.ai/drop',
    mark: EdgeOneMark,
    note: ['国内访问更快', 'Faster in mainland China'],
  },
]

export function ShowcaseButton() {
  const { t, lang } = useApp()
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const panel = useRef(null)
  const [shift, setShift] = useState({ x: 0, below: false })
  useEffect(() => {
    if (!open) return
    const close = (e) => !box.current?.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  // Keep the panel on screen: nudge it left if it runs past the right edge, and drop it below the
  // button when there is no room above.
  useLayoutEffect(() => {
    if (!open || !panel.current || !box.current) return
    const b = box.current.getBoundingClientRect()
    const w = panel.current.offsetWidth
    const h = panel.current.offsetHeight
    const x = Math.min(0, window.innerWidth - 12 - (b.left + w)) + Math.max(0, 12 - b.left)
    setShift({ x, below: b.top - h - 10 < 8 })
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
        <span
          ref={panel}
          className="site-drop-panel"
          data-below={shift.below || undefined}
          style={{ '--shift': shift.x + 'px' }}
          role="dialog"
          aria-label={t('网站在线展示', 'Show a website')}
        >
          {hosts(lang?.startsWith('zh')).map((h) => (
            <a key={h.key} href={h.url} target="_blank" rel="noopener noreferrer" data-host={h.key}>
              <span className="site-drop-mark">
                <h.mark />
              </span>
              <span className="site-drop-text">
                <strong>{h.name}</strong>
                <span>{t(...h.note)}</span>
              </span>
              <span className="site-drop-go">
                <ArrowUpRight size={14} />
              </span>
            </a>
          ))}
          <span className="site-drop-note">
            <Info size={14} />
            <span>
              {t(
                '上传后记得点 Claim（认领），网站才会长期保存，再把网址贴回来。',
                'After uploading, click Claim so the site is kept, then paste its address here.',
              )}
            </span>
          </span>
        </span>
      )}
    </span>
  )
}
