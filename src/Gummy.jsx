import React from 'react'

// Each piece fits the same 80 × 80 mould, with room for its outline and shadow.
function Heart() {
  return (
    <g transform="translate(-40 -40)">
      <path
        className="peel"
        d="M40 68C34 65 7 47 7 26C7 8 30 5 40 20C50 5 73 8 73 26C73 47 46 65 40 68Z"
      />
      <path
        className="fruit"
        d="M40 59C31 53 15 39 15 26C15 15 29 12 40 29C51 12 65 15 65 26C65 39 49 53 40 59Z"
      />
      <path
        d="M21 27q0-6 6-6"
        fill="none"
        stroke="white"
        strokeWidth="3.5"
        opacity=".62"
        strokeLinecap="round"
      />
    </g>
  )
}
function Citrus() {
  return (
    <>
      <circle className="peel" r="32" />
      <circle className="flesh" r="27" />
      {Array.from({ length: 8 }, (_, i) => (
        <path
          key={i}
          className="fruit"
          transform={'rotate(' + i * 45 + ')'}
          d="M-1-5Q0-7 1-5L8-21Q0-25-8-21Z"
        />
      ))}
    </>
  )
}
function Layers() {
  return (
    <g transform="rotate(-13)">
      <rect x="-28" y="-28" width="56" height="56" rx="15" className="peel" />
      <path className="fruit" d="M-28-8Q-16-17 0-8T28-8V11Q16 20 0 11T-28 11Z" />
      <path className="flesh" d="M-28-2Q-16-11 0-2T28-2V5Q16 14 0 5T-28 5Z" />
    </g>
  )
}
function Blossom() {
  return (
    <>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} className="fruit" transform={'rotate(' + a + ')'} ry="16" rx="13" cy="-17" />
      ))}
      <circle className="flesh" r="10" />
    </>
  )
}
const sweets = [Heart, Citrus, Layers, Blossom]
function Sweet({ index, x = 40, y = 40, scale = 1, angle = 0 }) {
  const Shape = sweets[index % sweets.length]
  const glaze = React.useId()
  return (
    <g
      className={'cut candy-' + (index % sweets.length)}
      transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ') scale(' + scale + ')'}
    >
      <defs>
        <radialGradient id={glaze} cx="30%" cy="18%" r="86%">
          <stop stopColor="currentColor" stopOpacity=".78" />
          <stop offset=".38" stopColor="currentColor" stopOpacity=".42" />
          <stop offset=".78" stopColor="currentColor" stopOpacity=".24" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".5" />
        </radialGradient>
      </defs>
      <g style={{ '--glaze': 'url(#' + glaze + ')' }}>
        <Shape />
      </g>
    </g>
  )
}
export function GummyLabel({ index }) {
  return (
    <span className="flavour" aria-hidden="true">
      <svg viewBox="0 0 80 80" focusable="false">
        <Sweet index={index} />
      </svg>
    </span>
  )
}

export function SweetEdge({ side }) {
  return (
    <div className={'sweet-edge ' + side} aria-hidden="true">
      <svg viewBox="0 0 200 250" focusable="false">
        {side === 'left' ? (
          <>
            <Sweet index={0} x={66} y={55} scale={1.34} angle={-18} />
            <Sweet index={3} x={145} y={123} scale={0.82} angle={12} />
            <Sweet index={1} x={61} y={192} scale={1.08} angle={16} />
            <circle cx="139" cy="49" r="6" fill="#ffb448" />
            <circle cx="68" cy="126" r="4" fill="#e88584" />
            <circle cx="146" cy="207" r="5" fill="#89ab76" />
          </>
        ) : (
          <>
            <Sweet index={2} x={136} y={60} scale={1.3} angle={34} />
            <Sweet index={1} x={57} y={117} scale={0.78} angle={-14} />
            <Sweet index={3} x={131} y={189} scale={1.26} angle={-12} />
            <circle cx="61" cy="48" r="4" fill="#83ac71" />
            <circle cx="145" cy="121" r="6" fill="#f0a044" />
            <circle cx="54" cy="201" r="5" fill="#ea8289" />
          </>
        )}
      </svg>
    </div>
  )
}
