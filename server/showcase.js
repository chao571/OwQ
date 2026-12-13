import sharp from 'sharp'
import { readFileSync } from 'node:fs'
import { prepare } from './storage.js'
import { one, run, activity, atomic } from './store.js'
export async function showcase() {
  if (one("select 1 from meta where key='showcase'")) return
  const photo = readFileSync(new URL('lake.jpg', import.meta.url))
  const layer = Buffer.from(
    `<svg width="1400" height="933" xmlns="http://www.w3.org/2000/svg"><rect width="1400" height="933" fill="#082b36" opacity=".32"/><g fill="#fff9df" font-family="sans-serif"><text x="70" y="94" font-size="26" letter-spacing="5">WALKING CLUB     /     N° 04</text><text x="64" y="265" font-size="142" font-weight="bold" letter-spacing="-7">Somewhere quiet</text><path d="M70 816H1330" stroke="#fff9df" stroke-width="3"/><text x="70" y="877" font-size="35">14 SEP     /     DOLOMITES</text><text x="1240" y="877" font-size="35">04</text></g></svg>`,
  )
  const poster = await sharp(photo)
    .resize(1400, 933)
    .composite([{ input: layer }])
    .jpeg({ quality: 91 })
    .toBuffer()
  const original = await prepare('dolomites.jpg', photo)
  const artwork = await prepare('poster.jpg', poster)
  atomic(() => {
    if (one("select 1 from meta where key='showcase'")) return
    const project = run(
      "insert into posts(owner,title,body,tags,link,mode,price,currency,private,repo,created,terms) values(1,?,?,?,'','direct',120,'CNY',0,'',?,?)",
      '把这张湖边小屋的照片做成旅行海报',
      '请保留清晨的雾和山的轮廓，给徒步社设计一张横版海报。标题 Somewhere quiet，日期 9 月 14 日。',
      '海报,旅行,设计',
      Date.now() - 86400000,
      '提供横版海报与原图对照',
    ).lastInsertRowid
    activity(project, 1, 'post', '', '', null, null, Date.now() - 86400000)
    const work = activity(
      project,
      2,
      'submit',
      '将标题放在山脊上方，底部只保留路线编号。可对比原图检查留白。',
      '',
      null,
      null,
      Date.now() - 3600000,
    )
    for (const [file, event] of [
      [original, null],
      [artwork, work],
    ])
      run(
        'insert into files(post,event,name,data,digest,bytes,mime) values(?,?,?,?,?,?,?)',
        project,
        event,
        file.name,
        file.data,
        file.digest,
        file.bytes,
        file.mime,
      )

    const ago = (m) => Date.now() - 60000 * m
    const samples = [
      [
        '把家乡的群山画成一张旅行海报',
        '尝试用最少的颜色表现日出和雾气，保留清晨的宁静。',
        '山野来信 · 日出海报',
        '将远山分成三层，用冷暖色差表现空气透视。画面留出大片天空，方便后续排入当地地名。',
        'mountains',
      ],
      [
        '为专注播客创作太空主题封面',
        '用抽象的行星表现独处的感受。',
        '星际漫游 · 播客封面',
        '用倾斜的行星环引导视线，深色背景和高亮星点让缩略图也能辨认。',
        'orbit',
      ],
      [
        '为海洋保护组织设计多尺寸物种图标',
        '制作低分辨率海洋物种图标，在单色印刷与小尺寸屏幕上均可识别。',
        '蓝鲸 · 网格规范',
        '用方块拼出鲸鱼轮廓，深色细节在浅蓝背景上仍保留对比度。',
        'whale',
      ],
    ]
    samples.forEach(([title, body, label, description, art], i) => {
      const id = run(
        "insert into posts(owner,title,body,tags,link,mode,price,private,repo,created) values(?,?,?,'插画,设计','','free',0,0,'',?)",
        5 + i,
        title,
        body,
        ago(2500 + i),
      ).lastInsertRowid
      activity(id, 5 + i, 'post', '', '', null, null, ago(2500 + i))
      const e = activity(id, 2 + i, 'submit', label + '\n' + description, '', null, null, ago(20 + i))
      run('insert into recognition(event,at) values(?,?)', e, ago(12 + i))
      activity(id, 5 + i, 'accept', String(e), '', null, null, ago(12 + i))
      run('insert into meta values(?,?)', 'art-' + e, art)
    })
    run("insert into meta values('showcase','1')")
  })
}
