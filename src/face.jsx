import React, { useState } from 'react'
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

export function FaceSwitch({ expression }) {
  const { t } = useApp()
  const [index, setIndex] = useState(savedLook)
  const [look, zh, en] = looks[index]
  const label = 'OwQ · ' + t(zh, en) + ' · ' + t('切换表情', 'Change expression')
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
    <button type="button" className="face-switch" title={label} aria-label={label} onClick={cycle}>
      <OwQ hero look={look} expression={expression} />
    </button>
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
          {/* Clip the lit and shaded edges to the lettering, leaving eye centres white. */}
          <filter id="owq-relief" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="1.35" result="soft" />
            <feOffset in="soft" dx="1.35" dy="1.65" result="lower" />
            <feComposite in="SourceAlpha" in2="lower" operator="out" result="rim" />
            <feFlood floodColor="white" floodOpacity=".76" />
            <feComposite in2="rim" operator="in" result="light" />
            <feOffset in="soft" dx="-1" dy="-1.7" result="upper" />
            <feComposite in="SourceAlpha" in2="upper" operator="out" result="edge" />
            <feFlood floodColor="#131543" floodOpacity=".48" />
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
