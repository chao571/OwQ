import { one, run, atomic, activity } from './store.js'
const requests = [
  [
    '为开源 AI 笔记应用设计一套极简图标',
    '需要 24 枚风格统一的线性图标，适配浅色和深色模式，交付 SVG 源文件。',
    'UI 设计,Figma,图标设计',
    120,
  ],
  [
    '用 Python 构建一个自动整理论文的工具',
    '根据 arXiv 链接自动提取摘要、生成中文要点，并按主题分类保存到 Notion。',
    'Python,自动化,LLM',
    80,
  ],
  [
    '一起翻译开源 AI Agent 实战指南',
    '正在将一份英文教程翻译成中文，欢迎一起校对术语、润色案例和补充实践经验。',
    '翻译,AI Agent,开源',
    0,
  ],
  [
    '制作一段 30 秒的产品发布短片',
    '为独立开发者工具生成简洁的动态演示，希望有流畅的界面过渡和字幕。',
    '视频创作,动效',
    200,
  ],
  [
    '开发一个轻量级的 Markdown 在线编辑器',
    '支持实时预览、快捷键和导出功能，移动端也能轻松编辑。',
    'React,TypeScript,开源',
    150,
  ],
  [
    '整理全球城市开放数据集',
    '收集不同城市的公开交通信息，统一字段并保留每条记录的数据来源。',
    '数据分析,Python',
    0,
  ],
  [
    '为播客生成多语言字幕',
    '提供带时间轴的中英双语字幕，希望能自动识别不同说话人。',
    '翻译,自动化,音频',
    60,
  ],
  [
    '优化本地大模型的检索准确率',
    '通过小规模对照实验比较不同检索方法，输出可复现的测试报告。',
    'LLM,Python,RAG',
    100,
  ],
  ['为独立游戏设计环境音效', '创作森林、溪流和雨天三组可循环使用的背景音。', '游戏,音频', 0],
  ['为开源社区设计首页原型', '面向开发者的简洁主页，适配手机与桌面。', 'UI 设计,Figma,开源', 90],
  ['搭建个人知识库搜索助手', '将本地文本建立索引，并在回答中标记引用位置。', 'AI Agent,LLM', 0],
  ['制作一张 AI 工具全景图', '按用途整理常见 AI 工具，以便新成员快速了解。', '数据分析,设计', 0],
]
export function seed() {
  if (one("select 1 from meta where key='seed'")) return
  atomic(() => {
    const ids = [
      'Alex Chen',
      'Mia Lin',
      'Leo Zhang',
      'Sofia',
      'Ethan Wu',
      'Amara',
      'Kai',
      'Chloe',
      'Noah',
      'Yuki',
      'James Li',
      'Anna',
      'Ryan',
      'Luna',
      'Oliver',
    ].map((name, i) => run('insert into users(name,avatar) values(?,?)', name, i + 1).lastInsertRowid)
    const ago = (m) => Date.now() - 60000 * m
    const posts = requests.map(([title, body, tags, price], i) => {
      const created = ago([6, 18, 32, 55, 74, 95, 130, 210, 340, 540, 660, 740][i])
      const id = run(
        "insert into posts(owner,title,body,tags,price,mode,private,created,link,repo) values(?,?,?,?,?,?,0,?,'','')",
        ids[i],
        title,
        body,
        tags,
        price,
        price ? 'direct' : 'free',
        created,
      ).lastInsertRowid
      activity(id, ids[i], 'post', '', '', null, null, created)
      for (let j = 0; j < [5, 3, 8, 2, 4, 3, 5, 2, 4, 1, 2, 3][i]; j++)
        activity(
          id,
          ids[(i * 3 + j + 7) % 15 === i ? 14 : (i * 3 + j + 7) % 15],
          'join',
          '',
          '',
          null,
          null,
          created + 3000 * (j + 1),
        )
      return id
    })
    const notes = [
      [
        '图标的基础网格尺寸是多少？',
        '按 24 × 24 设计就好，描边用 1.5px。',
        '我可以先做导航相关的图标。',
        '我来负责编辑工具这一组。',
      ],
      ['需要支持批量导入历史链接吗？', '是的，最好能从文本文件逐行读取。'],
      ['我来整理术语对照表。', '可以保留关键术语的英文原文吗？', '可以，首次出现时放在括号里。'],
      ['有品牌色参考吗？'],
      ['我可以做预览部分。'],
      ['我来整理上海的数据。'],
    ]
    notes.forEach((rows, i) =>
      rows.forEach((body, j) =>
        activity(
          posts[i],
          ids[j === 1 ? i : (i + j + 8) % 15],
          'comment',
          body,
          '',
          null,
          null,
          ago([5, 15, 25, 45, 70, 90][i] - j * 0.2),
        ),
      ),
    )
    activity(
      posts[9],
      ids[4],
      'submit',
      '建议将首页按项目、最新动态和贡献指南分区，使用左对齐的双栏布局。',
      '',
      null,
      null,
      ago(40),
    )
    const accepted = one('select max(id) id from events').id
    run("update posts set state='done',accepted=? where id=?", accepted, posts[9])
    activity(posts[9], ids[9], 'accept', '', '', null, null, ago(10))
    activity(posts[6], ids[12], 'join', '', '', null, null, ago(3))
    activity(
      posts[4],
      ids[3],
      'submit',
      '提供基于双栏布局的实现方案。预览区复用 CommonMark 解析器，编辑状态自动保存到 IndexedDB。',
      '',
      null,
      null,
      ago(1),
    )
    run("insert into meta values('seed','1')")
  })
}
