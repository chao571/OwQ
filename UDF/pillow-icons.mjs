// 以灰度蒙版计算鼓面法线。先画底层，接触阴影只落在已有的形状上。
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'
const path = (d) => '<path d="' + d + '"/>'
const circle = (x, y, r) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '"/>'
const rect = (x, y, w, h, r) =>
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + r + '"/>'
const rotate = (shape, angle) => '<g transform="rotate(' + angle + ',50,50)">' + shape + '</g>'
const gold = 'ffbf36',
  cream = 'fff4ce',
  coral = 'ff7659',
  blue = '5289ed',
  navy = '474e9d',
  mint = '4fbfaa'
const star = path(
  'M43 12Q50 -1 58 13L67 30 86 33Q101 36 90 48L77 61 79 82Q80 95 66 89L49 80 31 89Q18 94 21 79L23 60 9 45Q0 34 16 32L34 30Z',
)
const chat = path(
  'M10 43Q10 14 42 13L60 13Q91 13 91 44L91 51Q90 78 59 78L49 78 29 91Q21 94 23 83L25 74Q9 69 10 43Z',
)
const folder = path('M7 29Q7 12 22 12H36Q43 12 50 23H78Q93 23 93 38V71Q93 87 76 87H24Q7 87 7 71Z')
const dots = [31, 50, 69].map((x) => circle(x, 46, 5.8)).join('')
const icons = [
  [
    [blue, circle(50, 50, 45)],
    ['ecf5ff', circle(50, 50, 34)],
    [navy, path('M37 40L64 60 24 78Q19 80 22 74Z')],
    [coral, path('M37 40L76 21Q82 19 79 26L64 60Z')],
    [cream, circle(50, 50, 7)],
  ],
  [
    ['e27644', folder],
    [cream, rotate(rect(17, 24, 68, 49, 8), -6)],
    ['ffad51', rect(6, 34, 88, 55, 14)],
    [cream, rect(37, 44, 26, 9, 4)],
  ],
  [
    ['7890ef', chat],
    [cream, dots],
  ],
  [
    ['e88932', circle(49, 80, 13)],
    [gold, circle(50, 16, 10)],
    [gold, path('M22 42C23 9 77 9 78 42Q79 58 88 67Q96 81 75 81H24Q4 81 13 67Q22 58 22 42')],
  ],
  [[gold, rotate(star, 9)]],
  [
    [mint, chat],
    [cream, dots],
  ],
  [
    ['e6951d', circle(50, 51, 44)],
    ['ffd755', circle(50, 47, 42)],
    ['ee9e1c', circle(50, 47, 31)],
    ['ffde66', '<g transform="translate(22 19) scale(.56)">' + star + '</g>'],
  ],
  [
    [cream, rotate(path('M36 39H64V75L55 95Q50 102 45 95L36 75Z'), 43)],
    [navy, rotate(path('M42 88H58L54 97Q50 102 46 97Z'), 43)],
    [gold, rotate(rect(35, 18, 30, 59, 5), 43)],
    [coral, rotate(rect(35, 3, 30, 23, 8), 43)],
    [cream, rotate(rect(34, 19, 32, 10, 3), 43)],
  ],
  [
    [blue, rect(6, 10, 88, 80, 17)],
    ['ffd762', circle(66, 34, 11)],
    [mint, path('M10 69L31 43Q37 37 43 44L56 59 66 51Q70 47 75 52L90 70Q92 86 76 86H24Q8 85 10 69')],
  ],
  [
    ['f57892', path('M17 23Q17 8 34 8H66Q83 8 83 23V84Q83 98 71 90L50 74 28 90Q17 97 17 83Z')],
    [cream, rect(33, 25, 34, 10, 5)],
  ],
  [
    [navy, rect(10, 12, 80, 76, 16)],
    [cream, rect(42, 23, 16, 54, 8) + rect(23, 42, 54, 16, 8)],
  ],
  [[coral, path('M50 90Q7 62 7 33C7 8 36 4 50 23C65 3 93 11 93 34Q93 62 50 90')]],
]
const n = 300,
  size = 120
const clamp = (v) => Math.min(255, Math.max(0, Math.round(v)))
async function render(parts) {
  const pixels = Buffer.alloc(n * n * 4)
  for (const [hex, shape] of parts) {
    const rgb = hex.match(/../g).map((v) => parseInt(v, 16))
    const mask = sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 100 100"><g fill="white">' +
          shape +
          '</g></svg>',
      ),
    ).extractChannel('alpha')
    const blur = (s) => mask.clone().blur(s).raw().toBuffer()
    const [a, edge, h, broad] = await Promise.all([blur(1.5), blur(6), blur(15), blur(30)])
    for (let i = n; i < n * n - n; i++) {
      const j = i * 4,
        alpha = a[i] / 255
      const occlusion = (0.42 * h[i - n * 6]) / 255 + (0.38 * edge[i - 2 * n]) / 255
      if (!alpha && !occlusion) continue
      const gradient = (d) =>
        0.12 * (edge[i + d] - edge[i - d]) +
        0.32 * (h[i + d] - h[i - d]) +
        0.24 * (broad[i + d] - broad[i - d])
      const x = gradient(1),
        y = gradient(n),
        l = Math.hypot(x, y, 1)
      const light = (0.36 * x + 0.72 * y + 0.72) / l
      const shine = Math.pow(Math.max(0, (0.23 * x + 0.45 * y + 0.86) / l), 6)
      const rim = (1 - edge[i] / 255) * 0.38
      const old = (pixels[j + 3] / 255) * (1 - alpha),
        total = old + alpha
      for (let k = 0; k < 3; k++) {
        const color = rgb[k] * (0.73 + 0.32 * light - rim) + shine * 48 + (k === 2 ? 9 : 0)
        pixels[j + k] = clamp((pixels[j + k] * old * (1 - occlusion) + alpha * color) / total)
      }
      pixels[j + 3] = clamp(total * 255)
    }
  }
  return sharp(pixels, { raw: { width: n, height: n, channels: 4 } })
    .resize(size)
    .png()
    .toBuffer()
}
const tiles = []
for (const [i, icon] of icons.entries())
  tiles.push({ input: await render(icon), left: (i % 4) * size, top: Math.floor(i / 4) * size })
await sharp({ create: { width: size * 4, height: size * 3, channels: 4, background: '#00000000' } })
  .composite(tiles)
  .webp({ lossless: true })
  .toFile(fileURLToPath(new URL('../public/pillow.webp', import.meta.url)))
