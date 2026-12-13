import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { one, run, atomic } from './store.js'
import { attach, prepare } from './storage.js'
const timer = `<!doctype html><html lang="en"><meta charset=utf-8><style>
body{background:#e1f2de;color:#184d38;text-align:center;margin:0;padding:32px;font:15px system-ui}
time{display:block;font:660 clamp(56px,15vw,100px) system-ui;letter-spacing:-.05em}
button{cursor:pointer;background:#184d38;border:0;padding:10px 24px;border-radius:32px;color:white;margin:12px 3px}button+button{background:white;color:#184d38}
</style>FOCUS · 25 MIN<time>25:00</time><button id="play">Start</button><button id="reset">Reset</button><script>
let left=1500,end=0
function draw(){if(end)left=Math.max(0,Math.ceil((end-Date.now())/1000));if(!left)end=0
document.querySelector('time').textContent=[Math.floor(left/60),left%60].map(x=>String(x).padStart(2,'0')).join(':')
play.textContent=end?'Pause':'Start'}
play.onclick=()=>{end=end?0:Date.now()+(left||1500)*1000;draw()}
reset.onclick=()=>{end=0;left=1500;draw()}
setInterval(draw,200)
</script></html>`
const requests = [
  [
    '把这张湖边小屋的照片做成旅行海报',
    '请保留清晨的雾和山的轮廓，给徒步社设计一张横版海报。\n\n- 标题 **Somewhere quiet**\n- 日期 9 月 14 日\n- 地点 Dolomites',
    '海报,旅行,设计',
    '把标题放在山脊上方，底部只保留路线编号。试试切换原图。',
    'Set an oversized editorial headline against a dark sky. Keep the lake visible.',
  ],
  [
    'Build a quiet focus timer I can use offline',
    'One HTML file, no sign-in. **25 minutes**, pause and reset. A soft green palette would be lovely.',
    'HTML,JavaScript,专注',
    'Try Start, Pause and Reset below. Download the HTML to use it offline.',
    'Use the end time rather than counting ticks so the timer survives background tabs.',
  ],
  [
    '为山野播客设计日落封面',
    '想要暖色调的矢量封面，能做成小尺寸贴纸。',
    '插画,SVG',
    '用三个层次的山形表现黄昏，导出为矢量图和 PNG。',
    '三层剪影，落日，保留大面积负空间。',
  ],
  [
    'Turn an interview into Markdown chapters',
    'The transcript has timestamps like 02:15. Give me a small reusable function.',
    'Python,Markdown',
    'Convert timestamps to headings.\n\n```python\nimport re\ndef chapters(text):\n    return re.sub(r"(?m)^([0-9]{2}:[0-9]{2}) ", r"## \\1 ", text)\n```',
    'Use stdlib only and show a runnable example.',
  ],
  [
    '帮我画一只在夜空里游泳的鲸',
    '孩子睡前故事的扉页，横构图，希望宁静、梦幻。',
    '故事,插画',
    '让鲸鱼和月亮在同一个画面里相遇。',
    '蓝色夜空，极少的星星，圆润的鲸鱼。',
  ],
  [
    'What does a planet sound like?',
    'Design a tiny orbital animation or a still for a science club.',
    'Science,SVG',
    'A still for the club newsletter, built with ellipses and a limited palette.',
    'Show movement using only a few orbital paths.',
  ],
  [
    '给社区花园做一份双语导览',
    '周日来访的小朋友大多第一次接触种植。请用简单的中英文介绍堆肥和雨水收集。',
    '双语,教育,园艺',
  ],
]
export async function seed() {
  if (one('select 1 from users')) return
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
  const art = async (name) => {
    const svg = readFileSync('dist/' + name + '.svg')
    return [
      await prepare(name + '.png', await sharp(svg, { density: 216 }).png().toBuffer()),
      await prepare(name + '.svg', svg),
    ]
  }
  const assets = [
    [await prepare('poster.jpg', poster)],
    [await prepare('focus.html', Buffer.from(timer))],
    await art('mountains'),
    [],
    await art('whale'),
    await art('orbit'),
  ]
  atomic(() => {
    const users = ['June', '树里', 'Ana', 'Noah', '小溪', 'Milo', 'Luna'].map(
      (name, i) => run('insert into users(name,avatar) values(?,?)', name, i + 1).lastInsertRowid,
    )
    requests.forEach(([title, body, tags, answer, prompt], i) => {
      const at = Date.now() - (i + 1) * 3600000
      const post = run(
        'insert into posts(owner,title,body,tags,created,price,currency,terms) values(?,?,?,?,?,?,?,?)',
        users[i],
        title,
        body,
        tags,
        at,
        i === 0 ? 100 : i === 1 ? 20 : 0,
        i === 0 ? 'CNY' : 'USD',
        i < 2 ? '交付可直接使用的文件 / Ready-to-use file' : '',
      ).lastInsertRowid
      if (!i) attach(post, null, [original])
      if (!answer) return
      const work = run(
        "insert into events(post,user,kind,body,knowledge,stage,created) values(?,?,'submit',?,?,'solution',?)",
        post,
        users[(i + 1) % 7],
        answer,
        JSON.stringify({ tools: [i === 3 ? 'Python' : i === 1 ? 'JavaScript' : 'SVG'], prompt }),
        at + 180000,
      ).lastInsertRowid
      attach(post, work, assets[i])
      run('insert into recognition(event,at) values(?,?)', work, at + 200000)
      if (i === 3) {
        const child = run(
          "insert into events(post,user,kind,body,created) values(?,?,'submit',?,?)",
          post,
          users[1],
          '补充小时格式。\n\n```python\nimport re\ndef chapters(text):\n    return re.sub(r"(?m)^((?:\\d+:)?\\d{2}:\\d{2}) ", r"## \\1 ", text)\n```',
          at + 500000,
        ).lastInsertRowid
        run('insert into sources values(?,?)', child, work)
      }
      if (!i)
        run(
          "insert into events(post,user,kind,body,created) values(?,?,'comment',?,?)",
          post,
          users[0],
          '谢谢！可以再试一版竖排标题吗？',
          at + 600000,
        )
    })
  })
}
