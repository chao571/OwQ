import { one, run, activity, atomic } from './store.js'
export function showcase() {
  if (one("select 1 from meta where key='showcase'")) return
  atomic(() => {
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
      run('insert into recognition values(?,?)', e, ago(12 + i))
      activity(id, 5 + i, 'accept', String(e), '', null, null, ago(12 + i))
      run('insert into meta values(?,?)', 'art-' + e, art)
    })
    run("insert into meta values('showcase','1')")
  })
}
