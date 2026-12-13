import React, { useState, useRef, useEffect } from 'react'
import { useApp } from './common'

const looks = [
  ['frame', '圈圈', 'Round'],
  ['curious', '好奇', 'Curious'],
  ['smile', '笑弯', 'Smile'],
  ['wink', '眨眼', 'Wink'],
]

function savedLook() {
  try {
    const id = localStorage.getItem('owq-face')
    return Math.max(
      0,
      looks.findIndex(([key]) => key === id),
    )
  } catch {
    return 0
  }
}

export function FaceSwitch({ expression, composing, filled, inspire, polish, disabled, onDismiss }) {
  const { t } = useApp()
  const [index, setIndex] = useState(savedLook)
  const [look, zh, en] = looks[index]
  const [menu, open] = useState(false)
  const anchor = useRef()
  const label =
    'OwQ · ' +
    t(zh, en) +
    ' · ' +
    (!composing
      ? t('切换表情', 'Change expression')
      : filled
        ? t('创作选项', 'Writing options')
        : t('给我灵感', 'Inspire me'))
  useEffect(() => {
    if (!menu) return
    function outside(e) {
      if (!anchor.current?.contains(e.target)) open(false)
    }
    function escape(e) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        open(false)
        onDismiss()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [menu, onDismiss])
  function cycle() {
    const next = (index + 1) % looks.length
    setIndex(next)
    try {
      localStorage.setItem('owq-face', looks[next][0])
    } catch {
      // The selection still works with storage disabled.
    }
  }
  return (
    <div className="companion" ref={anchor}>
      <button
        type="button"
        className="face-switch"
        title={label}
        aria-label={label}
        aria-expanded={composing && filled ? menu : undefined}
        disabled={disabled}
        onClick={() => {
          if (!composing) cycle()
          else if (!filled) inspire()
          else open(!menu)
        }}
      >
        <OwQ hero look={look} expression={expression} />
      </button>
      {menu && composing && filled && (
        <div className="face-menu">
          <button
            onClick={() => {
              cycle()
              open(false)
              onDismiss()
            }}
          >
            {t('切换 OwQ 表情', 'Change OwQ expression')}
          </button>
          {polish && (
            <button
              onClick={() => {
                open(false)
                polish()
              }}
            >
              {t('帮我润色清楚', 'Polish my request')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function OwQ({ look = 'frame', expression = 'rest', hero = false }) {
  return (
    <svg
      className={hero ? 'owq-face hero-face' : 'owq-face'}
      viewBox="0 0 168 72"
      aria-hidden="true"
      data-look={look}
      data-expression={expression}
    >
      {hero && (
        <defs>
          {/* The inner bevel faces away from the raised rim. Light catches its lower edge. */}
          <linearGradient id="owq-bevel" x1=".2" y1=".09" x2=".75" y2=".92">
            <stop stopColor="white" stopOpacity=".14" />
            <stop offset="1" stopColor="white" stopOpacity=".82" />
          </linearGradient>
          <radialGradient id="owq-lip">
            <stop offset=".92" stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" />
          </radialGradient>
          <radialGradient id="owq-white" cx=".59" cy=".66" r=".636">
            <stop offset=".33" stopColor="white" />
            <stop offset=".52" stopColor="#fcfdff" />
            <stop offset=".68" stopColor="#f1f3fe" />
            <stop offset=".83" stopColor="#ccd2ed" />
            <stop offset="1" stopColor="#a3abd5" />
          </radialGradient>
          <pattern id="owq-inset" width="1" height="1" viewBox="0 0 100 100">
            <rect width="100" height="100" fill="currentColor" />
            <rect width="100" height="100" fill="url(#owq-bevel)" />
            <rect width="100" height="100" fill="url(#owq-lip)" />
            <circle cx="50" cy="51" r="41" fill="url(#owq-white) white" />
          </pattern>
          <filter id="owq-relief" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="1.35" result="soft" />
            <feOffset in="soft" dx="1.35" dy="1.65" result="lower" />
            <feComposite in="SourceAlpha" in2="lower" operator="out" result="rim" />
            <feFlood floodColor="white" floodOpacity=".76" />
            <feComposite in2="rim" operator="in" result="light" />
            <feOffset in="soft" dx="-1" dy="-1.7" result="upper" />
            <feComposite in="SourceAlpha" in2="upper" operator="out" result="edge" />
            <feFlood floodColor="#131543" floodOpacity=".24" />
            <feComposite in2="edge" operator="in" result="shade" />
            <feMerge>
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="shade" />
              <feMergeNode in="light" />
            </feMerge>
          </filter>
        </defs>
      )}
      <g className="features" key={look}>
        <use className="rings" href={'/mark.svg#' + look} />
        <use className="mouth" href="/mark.svg#mouth" />
        <use className="blush" href="/mark.svg#blush" />
        <path
          className="lids"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          d="M10 32q19 19 38 0m72 0q19 19 38 0"
        />
      </g>
    </svg>
  )
}
