import React from 'react'

// Artwork uses the same 144 × 72 die line, cropped at the edges of the paper label.
// The type and time are separate HTML, so they remain legible at any zoom.
function Berry() {
  return (
    <>
      <g transform="translate(45 46) rotate(-21)">
        <path className="fruit" d="M-34 0a34 34 0 1 1 68 0h-14a20 20 0 0 0-40 0Z" />
        <path className="flesh" d="M-16 0a16 16 0 0 1 32 0Z" />
        <path className="peel" d="M-34 4h68a34 34 0 0 1-68 0Z" />
      </g>
      <g transform="translate(105 7) rotate(26)">
        <rect className="peel" x="-23" y="-24" width="46" height="48" rx="11" />
        <path className="fruit" d="M-23 2H23V13q0 11-11 11h-24q-11 0-11-11Z" />
      </g>
      <circle className="fruit" cx="119" cy="68" r="30" />
      <circle className="flesh" cx="119" cy="68" r="19" />
      <circle className="fruit" cx="119" cy="68" r="10" />
    </>
  )
}

function Citrus() {
  return (
    <>
      <g transform="translate(48 18) rotate(18)">
        <path className="peel" d="M-40 0a40 40 0 0 0 80 0Z" />
        <path className="flesh" d="M-34 0a34 34 0 0 0 68 0Z" />
        {[-72, -36, 0, 36, 72].map((angle) => (
          <path
            key={angle}
            className="fruit"
            transform={'rotate(' + angle + ')'}
            d="M-1 8q1-2 2 0l6 18q1 4-7 4t-7-4Z"
          />
        ))}
      </g>
      <g transform="translate(107 15) rotate(-30)">
        <rect className="fruit" x="-17" y="-38" width="34" height="60" rx="16" />
        <path className="flesh" d="M-17-10h34V0h-34Z" />
      </g>
      <path className="peel" d="M65 86Q76 34 144 41V86Z" />
      <path className="fruit" d="M79 86Q90 46 144 51V86Z" />
      <circle className="flesh" cx="26" cy="77" r="16" />
    </>
  )
}

function Blossom() {
  return (
    <>
      <g transform="translate(54 35) rotate(11)">
        {[0, 72, 144, 216, 288].map((angle) => (
          <path
            key={angle}
            className="fruit"
            transform={'rotate(' + angle + ')'}
            d="M0-6C-35-28-6-46 0-33C8-46 34-28 0-6Z"
          />
        ))}
        <circle className="flesh" r="10" />
      </g>
      <g transform="translate(121 32) rotate(-28)">
        <path className="peel" d="M-24-56H5V48H-24Q2 0-24-56Z" />
        <path className="flesh" d="M8-56H28V48H8Z" />
      </g>
    </>
  )
}

function Layers() {
  return (
    <>
      <g transform="translate(23 -10) rotate(12 54 30)">
        {['peel', 'fruit', 'flesh', 'fruit', 'peel'].map((tone, i) => (
          <path
            key={i}
            className={tone}
            transform={'translate(0 ' + i * 19 + ')'}
            d="M0 10Q15-5 43 5T94 3T140 5V21Q115 13 94 21T43 22T0 27Z"
          />
        ))}
      </g>
      <circle className="fruit" cx="30" cy="55" r="19" />
      <path className="flesh" d="M17 58Q29 71 42 57Q29 77 17 58Z" />
    </>
  )
}

const cuts = [Berry, Citrus, Layers, Blossom]
export function GummyLabel({ index }) {
  const Cut = cuts[index % cuts.length]
  const flipped = Math.floor(index / cuts.length) % 2
  return (
    <span className="flavour" aria-hidden="true">
      <svg viewBox="0 0 144 72" preserveAspectRatio="xMaxYMid slice" focusable="false">
        <g className="cut" transform={flipped ? 'translate(0 72) scale(1 -1)' : undefined}>
          <Cut />
        </g>
      </svg>
    </span>
  )
}

export function Gummy({ id, children }) {
  return (
    <span className="winegum" data-cut={Number(id || 0) % 4}>
      {children}
    </span>
  )
}

// The two trims frame the composer without occupying its editable area.
export function SweetEdge({ side }) {
  return (
    <div className={'sweet-edge ' + side} aria-hidden="true">
      <svg
        viewBox="0 0 240 280"
        preserveAspectRatio={side === 'left' ? 'xMinYMid slice' : 'xMaxYMid slice'}
        focusable="false"
      >
        {side === 'left' ? (
          <>
            <g transform="translate(-54 -23) rotate(-19 106 48) scale(1.42)" className="cut raspberry">
              <Berry />
            </g>
            <g transform="translate(-60 197) rotate(20 90 36) scale(1.43)" className="cut citrus lower">
              <Citrus />
            </g>
            <g transform="translate(104 145) rotate(18) scale(.79)" className="cut leaf">
              <path className="fruit" d="M-25 0C-23-14-14-22 6-19L24-17C26 0 18 14 0 17L-21 17Z" />
              <path className="peel" d="M-21 17Q-3-5 24-17C17 5 11 18-21 17Z" />
            </g>
            <circle cx="37" cy="122" r="7" fill="#fbb352" />
            <circle className="lower" cx="158" cy="213" r="5" fill="#de6770" />
          </>
        ) : (
          <>
            <g transform="translate(105 -12) rotate(18 88 40) scale(1.36)" className="cut leaf">
              <Blossom />
            </g>
            <g
              transform="translate(123 198) rotate(-29 62 60) scale(1.42)"
              className="cut raspberry lower"
            >
              <Layers />
            </g>
            <g transform="translate(95 110) rotate(25)" className="cut citrus">
              <path className="peel" d="M-30 0a30 30 0 0 0 60 0Z" />
              <path className="flesh" d="M-26 0a26 26 0 0 0 52 0Z" />
              {[-67.5, -22.5, 22.5, 67.5].map((a) => (
                <path
                  className="fruit"
                  key={a}
                  transform={'rotate(' + a + ')'}
                  d="M0 4L7 20Q0 24-7 20Z"
                />
              ))}
            </g>
            <circle cx="197" cy="132" r="8" fill="#f79886" />
            <circle className="lower" cx="91" cy="208" r="5" fill="#658862" />
          </>
        )}
      </svg>
    </div>
  )
}
