// Four example requests that show a newcomer how the site works: a round that was accepted
// with an "also helpful" pick, a second round built on an earlier result, an open request
// waiting for help, and a round that ran out and was split. They are marked "demo".
// Runs once, when EXAMPLES=1. The example accounts have no password and cannot sign in.
import { freeze, review, vote, advance, adjust, seed } from './credits.js'
import { one, all, run, atomic, activity } from './store.js'

const people = [
  ['栗子', -1],
  ['Marco_W', -2],
  ['阿卷', -3],
  ['小满', -4],
  ['Tide', -5],
  ['老周', -6],
  ['Nori', -1],
  ['Pixel柚', -2],
  ['Ken', -3],
]
const repo = (name) => [{ url: 'https://github.com/owq-demo/' + name }]

export function examples() {
  if (one("select 1 from meta where key='examples-v1'")) return
  atomic(() => {
    run("insert into meta(key,value) values('examples-v1',?)", String(Date.now()))
    const id = {}
    for (const [name, avatar] of people) {
      // Never post as a real member who already has the name.
      let shown = name
      for (let n = 2; one('select 1 from users where name=?', shown); n++) shown = name + '_' + n
      id[name] = run(
        'insert into users(name,avatar,bio,is_example) values(?,?,?,1)',
        shown,
        avatar,
        'Demo account · 示例账号',
      ).lastInsertRowid
    }
    const hour = 3600000
    let clock = Date.now() - 6 * 24 * hour
    const later = (h = 1) => (clock += h * hour)
    const post = (owner, title, body, tags, bounty) => {
      adjust(id[owner], bounty)
      const created = later(2)
      const p = run(
        "insert into posts(owner,title,body,tags,links,private,repo,project,created,link,example) values(?,?,?,?,'[]',0,'',null,?,'',1)",
        id[owner],
        title,
        body,
        tags,
        created,
      ).lastInsertRowid
      activity(p, id[owner], 'post', '', '', null, null, created)
      freeze(row(p), bounty)
      return p
    }
    const row = (p) => one('select * from posts where id=?', p)
    const say = (p, who, body, replyTo = null) => {
      const e = activity(p, id[who], 'comment', body, '', null, null, later(1.5))
      if (replyTo) run('update events set replyTo=? where id=?', replyTo, e)
      return e
    }
    const submit = (p, who, body, links, parent = null) => {
      const pool = one("select id from pools where post=? and state='open'", p).id
      const e = activity(p, id[who], 'submit', body, '', null, null, later(5))
      run(
        "update events set pool=?,parent=?,stage='solution',links=? where id=?",
        pool,
        parent,
        JSON.stringify(links),
        e,
      )
      if (parent) run('insert into sources values(?,?)', e, parent)
      return e
    }
    const like = (p, who, event, emoji = '👍') => vote(row(p), id[who], event, { emoji })

    // 1. Accepted, with a second result ticked "also helpful".
    const cat = post(
      '栗子',
      '我家猫每天凌晨三点准时跑酷，想知道它到底在干嘛',
      '每天凌晨三点左右，客厅会传来一阵“咚——哒哒哒——哐”，大概五分钟。白天它只会睡觉，一脸无辜。\n\n想要一个便宜、不用整晚开着手机的办法，把这五分钟录下来，最好第二天早上能直接看到一段剪好的视频。\n\n家里有一台吃灰的树莓派 3B 和一部旧安卓手机，不想再买超过 100 块的东西。',
      '硬件,树莓派,猫',
      30,
    )
    const dark = say(cat, '阿卷', '先问一句：客厅晚上有光吗？全黑的话普通摄像头基本什么都拍不到。')
    say(cat, '栗子', '全黑，只有路由器的小绿灯。', dark)
    say(
      cat,
      'Nori',
      '“哐”那一声多半是冰箱顶上的东西被推下去了。我家那位也是这个点，建议先把冰箱顶清空 😂',
    )
    const cam = submit(
      cat,
      'Marco_W',
      '树莓派 3B + 一个 30 块左右的 NoIR 夜视摄像头 + 两颗 850nm 红外灯珠。\n\n用 motion 做移动检测，只在有动静时录像；凌晨 4 点用 ffmpeg 把当晚的片段拼成一条，加上时间戳字幕，早上 8 点发到你的 Telegram。\n\n仓库里有接线图、配置文件和一键安装脚本。我家实测一晚只录了 6 分钟，SD 卡不会被写满。',
      repo('cat-3am-cam'),
    )
    const phone = submit(
      cat,
      '阿卷',
      '不想动手接线的话：旧安卓手机装 IP Webcam，打开它自带的移动检测，片段存在手机里；再用 Tasker 每天早上把最新的片段发到你自己的邮箱。\n\n零成本，缺点是全黑环境下噪点很大，只能看个大概。',
      repo('cat-cam-android-notes'),
    )
    like(cat, 'Nori', cam)
    like(cat, '老周', cam, '❤️')
    like(cat, 'Ken', phone)
    review(row(cat), cam, true, [phone])
    say(
      cat,
      '栗子',
      '第一晚就拍到了：它在追自己的影子，最后从沙发背上一个滑铲，把遥控器铲进了沙发底下。谜底揭晓，谢谢两位！',
    )

    // 2. Accepted, then a new round on the accepted result, still open.
    const book = post(
      '小满',
      '把奶奶手写的 40 道菜谱整理成一本能打印的小册子',
      '奶奶的菜谱写在三个旧笔记本里，有繁体也有简体，好多只写着“盐少许、糖看着办”。\n\n想整理成 A5 大小、字大一点的小册子，过年打印出来给家里每人一本。扫描件放在网盘里了，一共 63 页。\n\n希望保留她的原话，可以在旁边加一栏“换算参考”。',
      '排版,整理,家庭',
      20,
    )
    const ask = say(
      book,
      'Tide',
      '“看着办”这种要不要也保留原话？我倾向保留，再在旁边写我们试出来的大概克数。',
    )
    say(book, '小满', '要保留！那是她说话的语气。', ask)
    const typeset = submit(
      book,
      'Tide',
      '用 Typst 排的版：A5，正文 14pt，一道菜一页。所有原话一字没改，右栏是“换算参考”（比如“盐少许 ≈ 2 g”），是我照着做了 6 道菜试出来的。\n\n附 PDF 预览和源文件。以后要加菜，只要往 recipes 文件夹里放一个文本文件。',
      repo('grandma-recipes'),
    )
    like(book, '栗子', typeset, '❤️')
    like(book, '老周', typeset)
    review(row(book), typeset, true)
    adjust(id['小满'], 15)
    freeze(row(book), 15, typeset)
    activity(book, id['小满'], 'relay', String(typeset), '', null, null, later(3))
    say(
      book,
      '小满',
      '家里人都说好用！再开一回合：想在书末加一个按食材查的索引，比如家里只剩豆腐，能马上翻到能做哪几道。',
    )
    submit(
      book,
      'Ken',
      '在 Tide 的版本上加了按食材查的索引：书末两页，按“猪肉 / 鸡蛋 / 豆腐 / 青菜…”分组，页码在 PDF 里可以点。\n\n顺手发现有三道菜前后写的火候不一样，统一成了奶奶最后一次写的版本，改动都标在页边。',
      repo('grandma-recipes/pull/3'),
      typeset,
    )

    // 3. Open and waiting for help. The asker has high reputation, so it is in the wish ticker.
    seed(id['老周'])
    const team = post(
      '老周',
      '周末野球局每次分队都要吵十分钟，想要一个公平分队的小网页',
      '每周六固定 10 到 14 个人打半场，水平差得挺多。每次分队都靠石头剪刀布加互相嫌弃。\n\n想要：手机打开就能用，勾选今天到场的人，按大家的历史胜率自动分成两队，并且尽量别让同样几个人每周都在一队。\n\n不用登录，数据存在浏览器里就行。',
      '网页,小工具,篮球',
      25,
    )
    const how = say(team, 'Marco_W', '历史胜率怎么录？每场打完手动点一下哪队赢？')
    say(team, '老周', '对，打完点一下就行，比分都不用记。', how)
    say(team, 'Nori', '建议加一个“今天腿伤了”的临时减权开关，我们群里每周都有人用这个理由。')

    // 4. Nobody was accepted in time, so the bounty was split between both results.
    const pod = post(
      'Pixel柚',
      '给我们刚开的播客起个名字：两个程序员聊做饭翻车',
      '两个后端工程师，每期复盘一次做饭翻车现场（上周把电饭煲当成了压力锅）。\n\n想要一个中文名加一句话简介，最好听一遍就记得住，别带“码”“Bug”这种太直白的字。',
      '起名,播客',
      20,
    )
    const a = submit(
      pod,
      '阿卷',
      '1.《锅里有异常》\n2.《热修复》\n3.《回滚到外卖》\n\n我最喜欢《回滚到外卖》，简介：“我们试过了，所以你不用试。”',
      repo('podcast-names'),
    )
    const b = submit(
      pod,
      'Nori',
      '《火候未定义》：菜谱里永远是“少许”“适量”，跟需求文档一模一样。\n\n简介：“两个程序员，用写代码的方式做饭，结果和写代码一样。”',
      repo('podcast-names/blob/main/nori.md'),
    )
    like(pod, 'Ken', a, '❤️')
    like(pod, '栗子', b)
    say(pod, 'Pixel柚', '两个都太好了，我们俩投了一周还是平票……')
    run("update pools set due=? where post=? and state='open'", Date.now() - 1000, pod)
    advance(pod)
    say(pod, 'Pixel柚', '最后决定：节目叫《回滚到外卖》，第一期标题用《火候未定义》。')
  })
  return all('select id from posts where example=1').map((p) => p.id)
}
