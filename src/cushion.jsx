import React from 'react'

// 图集按 scripts/pillow-icons.mjs 的顺序排列，每行四列。
const tiles = [
  'explore',
  'mine',
  'chat',
  'bell',
  'recent',
  'latest',
  'coin',
  'write',
  'gallery',
  'saved',
]
export function Cushion({ name }) {
  const index = tiles.indexOf(name)
  return (
    <span
      className="cushion"
      aria-hidden="true"
      style={{ backgroundPosition: ((index % 4) * 100) / 3 + '% ' + Math.floor(index / 4) * 50 + '%' }}
    />
  )
}
