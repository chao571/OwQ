import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { one, run, atomic } from './store.js'
import { attach, prepare } from './storage.js'
const requests = [
  [
    '把这张湖边小屋的照片做成旅行海报',
    '请保留清晨的雾和山的轮廓，给徒步社设计一张横版海报。\n\n- 标题 **Somewhere quiet**\n- 日期 9 月 14 日\n- 地点 Dolomites',
    '海报,旅行,设计',
    '把标题放在山脊上方，底部只保留路线编号。试试切换原图。',
    'Set an oversized editorial headline against a dark sky. Keep the lake visible.',
  ],
  [
    'Reproduce missing subtitles on Android after resuming playback',
    'Our field interviews use bilingual subtitles. They drift after airplane mode and resuming at 1.5×. Compare two Android versions, narrow down the media3 release and share a reproducible trace with personal details removed.',
    'Android,无障碍,字幕',
    'The drift only appears after a network switch. I added the playback speed, device and buffer position to the test matrix. Can someone verify on Android 15?',
    'Compare playback traces after seeking and reconnecting.',
  ],
  [
    '山野播客的封面缩成小图后看不清，能帮忙调一版吗？',
    '现有封面在车机的深色模式下看不清山脊，印刷又偏红。请保留品牌暖色，交付亮暗两种背景的小图，并附实机和打样对照。',
    '插画,SVG',
    '用三个层次的山形表现黄昏，导出为矢量图和 PNG。',
    '三层剪影，落日，保留大面积负空间。',
  ],
  [
    'Reconcile bilingual interview transcripts across three edits',
    'We have overlapping timecodes, edits and dialect names. Match the audio cuts to the approved glossary, flag uncertain speakers and keep a diff for our editor.',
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
    '帮社区花园校对双语导览，带孩子实地走一遍',
    '上周两组小朋友在堆肥区迷路了。需要对照现场照片调整指示牌，用孩子听得懂的中英文讲清堆肥和雨水收集，再根据周日试走的反馈修订。',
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
    return [await prepare(name + '.png', await sharp(svg, { density: 216 }).png().toBuffer())]
  }
  const assets = [
    [await prepare('poster.jpg', poster)],
    [],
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
      if (i === 1)
        run(
          'update posts set links=? where id=?',
          JSON.stringify([
            'https://github.com/androidx/media',
            'https://github.com/androidx/media/issues',
          ]),
          post,
        )
      if (!answer) return
      const work = run(
        "insert into events(post,user,kind,body,knowledge,stage,created) values(?,?,'submit',?,?,'solution',?)",
        post,
        users[(i + 1) % 7],
        answer,
        JSON.stringify({ tools: [i === 3 ? 'Python' : i === 1 ? 'JavaScript' : 'SVG'], prompt }),
        at + 180000,
      ).lastInsertRowid
      if (i === 1) {
        const project = { id: 0, name: 'androidx/media', language: 'Java', private: false, demo: true }
        const pr = {
          demo: true,
          number: 42,
          title: 'Re-sync subtitle cues after reconnect',
          branch: 'fix/subtitle-clock',
          files: 3,
          additions: 42,
          deletions: 7,
          ci: 'success',
          state: 'open',
          sha: 'b'.repeat(40),
          at: at + 195000,
        }
        run('update posts set repo=?,project=? where id=?', project.name, JSON.stringify(project), post)
        run('update events set pr=? where id=?', JSON.stringify(pr), work)
        run(
          "insert into pr_history values(?,?,'open','pending',?),(?,?,'open','success',?)",
          work,
          'a'.repeat(40),
          at + 180000,
          work,
          pr.sha,
          pr.at,
        )
      }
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
