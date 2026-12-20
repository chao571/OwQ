import { enableTicks, tick } from './ticks'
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

// The big OwQ face on the home page opens the same AI client fan as the bottom-right button.
export function FaceSwitch({ expression, composing, disabled }) {
  const { t, paused, faceIndex, setFaceIndex } = useApp()
  const pull = usePull(composing || paused)
  const label =
    'OwQ · ' +
    t(...looks[faceIndex].slice(1)) +
    ' · ' +
    t('切换表情和 AI 菜单', 'Change expression and toggle AI menu')
  return (
    <div className="companion dropdown">
      <button
        {...pull}
        type="button"
        className="face-switch"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          enableTicks()
          tick()
          const next = (faceIndex + 1) % looks.length
          setFaceIndex(next)
          try {
            localStorage.setItem('owq-face', looks[next][0])
          } catch {}
          document.querySelector('.owq-helper .ai-launch')?.click()
        }}
      >
        <OwQ hero look={looks[faceIndex][0]} expression={expression} />
      </button>
    </div>
  )
}

// Keep the interactive eyes in the document so changing the expression
// never waits for the browser to resolve a new external SVG fragment.
function Eyes({ look }) {
  return (
    <g
      className="rings"
      stroke="currentColor"
      strokeWidth={look === 'curious' ? 7 : 8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {look === 'smile' ? (
        <path fill="none" d="M8 40Q28-2 48 40M120 40Q140-2 160 40" />
      ) : (
        <>
          {look === 'wink' ? (
            <path fill="none" d="m14 17 32 16-32 12" />
          ) : look === 'curious' ? (
            <circle cx="33" cy="35" r="16" />
          ) : (
            <circle cx="29" cy="30" r="22.5" />
          )}
          <path d="m154 47 9 11" />
          {look === 'curious' ? (
            <circle cx="137" cy="29" r="24" />
          ) : (
            <circle cx="139" cy="30" r="22.5" />
          )}
        </>
      )}
    </g>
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
        <Eyes look={look} />
        <path
          className="mouth"
          d="M63 34c-1 21 21 21 21 4 0 17 22 17 21-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="blush"
          d="M19 60l-2 5m10-4-2 5m111-6-2 5m10-4-2 5"
          fill="none"
          stroke="#ff95a9"
          strokeLinecap="round"
          strokeWidth="4"
        />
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
