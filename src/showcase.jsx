import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Globe, ArrowUpRight, ArrowLeft, Info } from 'lucide-react'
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

// A pasted address, made into a full https address, or null if it isn't one.
function siteAddress(raw) {
  let text = raw.trim()
  if (!text) return null
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) text = 'https://' + text
  try {
    const u = new URL(text)
    if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password) return null
    return u.href
  } catch {
    return null
  }
}

export function ShowcaseButton({ onAdd }) {
  const { t, lang } = useApp()
  const [open, setOpen] = useState(false)
  // After someone opens a host, the panel asks for the address of the site they put there.
  const [host, pick] = useState(null)
  const [address, type] = useState('')
  const [wrong, setWrong] = useState(false)
  const box = useRef(null)
  const panel = useRef(null)
  const field = useRef(null)
  const [shift, setShift] = useState({ x: 0, below: false })
  function close() {
    setOpen(false)
    pick(null)
    type('')
    setWrong(false)
  }
  useEffect(() => {
    if (!open) return
    const away = (e) => {
      if (box.current?.contains(e.target)) return
      if (panel.current?.hasAttribute('popover')) {
        e.preventDefault()
        e.stopPropagation()
      }
      close()
    }
    const esc = (e) => e.key === 'Escape' && close()
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  // Keep the panel on screen: nudge it left if it runs past the right edge, and drop it below the
  // button when there is no room above.
  useLayoutEffect(() => {
    if (!open || !panel.current || !box.current) return
    const el = panel.current
    if (window.matchMedia('(max-width: 760px)').matches && el.showPopover) {
      // Keep the menu above the animated face and inside the visible area above the keyboard.
      const viewport = window.visualViewport
      function position() {
        const height = viewport?.height ?? window.innerHeight
        el.style.setProperty('--drop-center', (viewport?.offsetTop ?? 0) + height / 2 + 'px')
        el.style.setProperty('--drop-height', Math.max(0,height - 32) + 'px')
      }
      position()
      el.setAttribute('popover', 'manual')
      el.showPopover()
      viewport?.addEventListener('resize', position)
      viewport?.addEventListener('scroll', position)
      return () => {
        viewport?.removeEventListener('resize', position)
        viewport?.removeEventListener('scroll', position)
        el.hidePopover()
        el.removeAttribute('popover')
      }
    }
    const b = box.current.getBoundingClientRect()
    const w = panel.current.offsetWidth
    const h = panel.current.offsetHeight
    const x = Math.min(0, window.innerWidth - 12 - (b.left + w)) + Math.max(0, 12 - b.left)
    setShift({ x, below: b.top - h - 10 < 8 })
  }, [open, host])
  useEffect(() => {
    if (host) field.current?.focus({ preventScroll: true })
  }, [host])
  function add() {
    const url = siteAddress(address)
    if (!url) return setWrong(true)
    onAdd?.(url)
    close()
  }
  const list = hosts(lang?.startsWith('zh'))
  const own = {
    key: 'own',
    name: t('自己部署的网站', 'A site you deployed'),
    mark: () => <Globe size={20} strokeWidth={1.8} />,
  }
  const chosen = host === 'own' ? own : list.find((h) => h.key === host)
  const claim = (
    <span className="site-drop-note">
      <Info size={14} />
      <span>
        {t(
          '上传后记得点 Claim（认领），网站才会长期保存，再把网址贴回来。',
          'After uploading, click Claim so the site is kept, then paste its address here.',
        )}
      </span>
    </span>
  )
  return (
    <span className="site-drop" ref={box}>
      <button
        type="button"
        aria-expanded={open}
        onClick={(e) => {
          if (open) return close()
          // Android draws native selection handles above even top-layer popovers.
          e.currentTarget.focus({ preventScroll: true })
          const selection = window.getSelection()
          if (selection?.anchorNode?.parentElement?.isContentEditable) selection.removeAllRanges()
          setOpen(true)
        }}
      >
        <Globe size={17} />
        {t('网站在线展示', 'Show a website')}
      </button>
      {open && (
        <span
          ref={panel}
          onClick={(e) => {
            if (e.target !== e.currentTarget) return
            const r = e.currentTarget.getBoundingClientRect()
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
              close()
          }}
          className="site-drop-panel"
          data-below={shift.below || undefined}
          data-step={chosen ? 'address' : undefined}
          style={{ '--shift': shift.x + 'px' }}
          role="dialog"
          aria-label={t('网站在线展示', 'Show a website')}
        >
          {chosen ? (
            <>
              <span className="site-drop-head">
                <button
                  type="button"
                  className="site-drop-back"
                  aria-label={t('返回', 'Back')}
                  onClick={() => {
                    pick(null)
                    setWrong(false)
                  }}
                >
                  <ArrowLeft size={15} />
                </button>
                <span className="site-drop-mark compact">
                  <chosen.mark />
                </span>
                <strong>{chosen.name}</strong>
                {chosen.url && (
                  <a
                    className="site-drop-go"
                    href={chosen.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ArrowUpRight size={14} />
                  </a>
                )}
              </span>
              <span className="site-drop-field" data-wrong={wrong || undefined}>
                <input
                  ref={field}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={t('部署后的网址', 'Address of the deployed site')}
                  placeholder={t('粘贴部署后的网址', 'Paste the deployed site’s address')}
                  value={address}
                  onChange={(e) => {
                    type(e.target.value)
                    setWrong(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    add()
                  }}
                />
                <button type="button" className="site-drop-add" disabled={!address.trim()} onClick={add}>
                  {t('添加', 'Add')}
                </button>
              </span>
              {wrong && (
                <span className="site-drop-wrong" role="alert">
                  {t('请填写以 https:// 开头的网址', 'Enter an address that starts with https://')}
                </span>
              )}
              {chosen.key !== 'own' && claim}
            </>
          ) : (
            <>
              {list.map((h) => (
                <a
                  key={h.key}
                  href={h.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-host={h.key}
                  onClick={() => pick(h.key)}
                >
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
              {claim}
              <button type="button" className="site-drop-own" onClick={() => pick('own')}>
                <span className="site-drop-mark">
                  <own.mark />
                </span>
                <span className="site-drop-text">
                  <strong>{t('已经部署好了', 'Already deployed')}</strong>
                  <span>{t('直接填自己网站的网址', 'Enter your own site’s address')}</span>
                </span>
              </button>
            </>
          )}
        </span>
      )}
    </span>
  )
}
