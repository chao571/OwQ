import { usePull } from './motion'
import React from 'react'
import { useApp } from './common'

const looks = [
  ['frame', '圈圈', 'Round'],
  ['curious', '好奇', 'Curious'],
  ['smile', '笑弯', 'Smile'],
  ['wink', '眨眼', 'Wink'],
]

export function savedLook() {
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

export function FaceButton({ expression = 'idle', shared = false, changeLook = false, ...props }) {
  const { t, faceIndex: index, setFaceIndex: setIndex } = useApp()

  const [look, zh, en] = looks[index]
  const label =
    t('OwQ 助理', 'OwQ helper') +
    ' · ' +
    t(zh, en) +
    ' · ' +
    (changeLook
      ? t('切换表情与快捷导航', 'Change expression and toggle navigation')
      : t('快捷导航', 'Toggle navigation'))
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
    <button
      {...props}
      type="button"
      title={label}
      aria-label={label}
      popoverTarget="owq-tip"
      onClick={changeLook ? cycle : undefined}
    >
      <OwQ hero shared={shared} look={look} expression={expression} />
    </button>
  )
}
export function FaceSwitch({ expression, composing, disabled }) {
  const { paused } = useApp()
  const pull = usePull(composing || paused)
  return (
    <div className="companion dropdown">
      <FaceButton
        changeLook
        {...pull}
        className="face-switch"
        expression={expression}
        disabled={disabled}
      />
    </div>
  )
}

export function OwQ({ look = 'frame', expression = 'rest', hero = false, shared = false }) {
  return (
    <svg
      className={hero ? 'owq-face hero-face' : 'owq-face'}
      viewBox="0 0 168 72"
      aria-hidden="true"
      data-look={look}
      data-expression={expression}
    >
      {hero && !shared && (
        <defs>
          {/* The inner bevel faces away from the raised rim. Light catches its lower edge. */}
          <linearGradient id="owq-bevel" x1=".2" y1=".09" x2=".75" y2=".92">
            <stop
              style={{
                stopColor: 'var(--owq-bevel-color, #ffffff)',
                stopOpacity: 'var(--owq-bevel-start, 0.14)',
              }}
            />
            <stop
              offset="1"
              style={{
                stopColor: 'var(--owq-bevel-color, #ffffff)',
                stopOpacity: 'var(--owq-bevel-end, 0.82)',
              }}
            />
          </linearGradient>
          <radialGradient id="owq-lip">
            <stop offset=".92" stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" />
          </radialGradient>
          <radialGradient id="owq-white" cx=".59" cy=".66" r=".636">
            <stop offset=".33" style={{ stopColor: 'var(--owq-eye-1, #ffffff)' }} />
            <stop offset=".52" style={{ stopColor: 'var(--owq-eye-2, #fcfdff)' }} />
            <stop offset=".68" style={{ stopColor: 'var(--owq-eye-3, #f1f3fe)' }} />
            <stop offset=".83" style={{ stopColor: 'var(--owq-eye-4, #ccd2ed)' }} />
            <stop offset="1" style={{ stopColor: 'var(--owq-eye-5, #a3abd5)' }} />
          </radialGradient>
          <pattern id="owq-inset" width="1" height="1" viewBox="0 0 100 100">
            <rect width="100" height="100" fill="currentColor" />
            <rect width="100" height="100" fill="url(#owq-bevel)" />
            <rect width="100" height="100" fill="url(#owq-lip)" />
            <circle cx="50" cy="51" r="41" fill="url(#owq-white)" />
          </pattern>
          <filter id="owq-relief" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="1.35" result="soft" />
            <feOffset in="soft" dx="1.35" dy="1.65" result="lower" />
            <feComposite in="SourceAlpha" in2="lower" operator="out" result="rim" />
            <feFlood
              style={{
                floodColor: 'var(--owq-relief-light, #ffffff)',
                floodOpacity: 'var(--owq-relief-light-op, 0.76)',
              }}
            />
            <feComposite in2="rim" operator="in" result="light" />
            <feOffset in="soft" dx="-1" dy="-1.7" result="upper" />
            <feComposite in="SourceAlpha" in2="upper" operator="out" result="edge" />
            <feFlood
              style={{
                floodColor: 'var(--owq-relief-shade, #131543)',
                floodOpacity: 'var(--owq-relief-shade-op, 0.24)',
              }}
            />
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
