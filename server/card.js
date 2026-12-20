import sharp from 'sharp'
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
export const siteCardText = [['OwQ'], '开放协作社区', '发布需求 · 提交成果 · 评审结算']
let assets
export async function drawCard(lines, label, footer) {
  const heading = lines
    .map(
      (line, i) =>
        `<text x="68" y="${(lines.length === 1 ? 332 : 297) + i * 72}" font-size="51" font-weight="bold">${esc(line)}</text>`,
    )
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#fafaf9"/>
    <g font-family="sans-serif" fill="#1c1c1e">
      <text x="1130" y="94" font-size="28" text-anchor="end" fill="#646467">${esc(label)}</text>
      ${heading}
      <path stroke="#dededc" d="M70 496H1130"/>
      <text x="70" y="563" font-size="27" fill="#646467">${esc(footer)}</text>
    </g>
  </svg>`
  assets ??= sharp('dist/mark.svg').resize(165).png().toBuffer()
  return sharp(Buffer.from(svg))
    .composite([{ input: await assets, left: 66, top: 48 }])
    .png()
    .toBuffer()
}

// node server/card.js writes dist/og.png, the site card for builds without an image library.
if (process.argv[1]?.endsWith('server/card.js')) {
  const { writeFile } = await import('node:fs/promises')
  await writeFile('dist/og.png', await drawCard(...siteCardText))
}
