import { freeze } from './credits.js'
import { rules } from './rules.js'
import { one, run, atomic, activity } from './store.js'
const requests = [
  [
    '降低中文检索的首字延迟，保留引用精度',
    '索引有 12 万段技术文档。希望把混合检索的 P95 从 820 ms 降至 400 ms 内，并保留每条引用的原文定位。',
    'RAG,Python,性能',
  ],
  [
    '为古籍扫描件建立可复核的 OCR 校对流程',
    '保留版面坐标、异体字和批注，用 50 页手标样本对比错误率。需要可复用的 CLI 和评测记录。',
    'OCR,文档处理,Python',
  ],
  [
    '把城市热岛数据做成色盲友好的交互地图',
    '有五年的逐小时气温数据。交付一张可按街区筛选的地图和适配印刷的图例，注明哪些站点数据有缺失。',
    '可视化,无障碍,地图',
  ],
  [
    '为语音转写管线添加说话人分离评测',
    '会议中多人交叠时误差明显，需按声学场景统计 DER，并输出时间轴比对。',
    '音频,评测',
  ],
  [
    '定位 WebSocket 重连后消息重复的问题',
    '重放断线前后的事件序列，提交回归用例和最小修复，不能打乱原始顺序。',
    'TypeScript,测试',
  ],
  [
    '为多语种语料库补充授权溯源',
    '按原始来源合并许可证声明并生成机器可读清单，疑似冲突单列。',
    'NLP,数据治理',
  ],
  [
    '将设计系统迁移到语义化颜色变量',
    '保留历史组件兼容层，提供暗色和高对比度主题，提交可运行的迁移脚本。',
    '设计系统,Figma',
  ],
  [
    '对比三种低显存推理配置',
    '在相同量化模型与提示集下对比吞吐、首字延迟和峰值内存，提交脚本和原始数据。',
    'LLM,推理',
  ],
  [
    '设计博物馆展厅的双语导视系统',
    '建立图标网格、视距标准与中英排版规则，交付可编辑的矢量文件。',
    '设计,无障碍',
  ],
  ['为社区 API 文档补齐可执行示例', '让每个示例都能在 CI 里验证返回值并生成双语静态文档。', '文档,开源'],
  [
    '改进离线字幕的断句和时间轴对齐',
    '针对夹杂英文术语的课堂录音，按词对齐字幕并保留专业名词。',
    '音频,LLM',
  ],
  [
    '为无人机影像建立洪水边界标注规范',
    '给出遮挡、阴影和反光区域的处理规则并验证标注者间一致率。',
    '遥感,标注',
  ],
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
    ].map((name, i) => run('insert into users(name,avatar) values(?,?)', name, -1 - (i % 6)).lastInsertRowid)
    const ago = (m) => Date.now() - 60000 * m
    const posts = requests.map(([title, body, tags], i) => {
      const created = ago([6, 18, 32, 55, 74, 95, 130, 210, 340, 540, 660, 740][i])
      const id = run(
        "insert into posts(owner,title,body,tags,private,created,link,repo) values(?,?,?,?,0,?,'','')",
        ids[i],
        title,
        body,
        tags,

        created,
      ).lastInsertRowid
      if (i !== 9 && rules.starter >= rules.minimum)
        freeze({ id, owner: ids[i] }, Math.min(rules.starter, rules.minimum + (i % 3) * 5))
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
    const project = {
      id: 109911,
      name: 'owq-labs/search-kit',
      language: 'Python',
      stars: 386,
      default_branch: 'main',
      private: false,
      demo: true,
    }
    run('update posts set project=?,repo=? where id=?', JSON.stringify(project), project.name, posts[0])
    activity(
      posts[0],
      ids[1],
      'submit',
      '将分词批处理移出查询热路径，增加倒排索引预热。\n\n运行 `pytest -k retrieval`，500 条查询 P95 为 372 ms。',
      '',
      {
        number: 42,
        title: 'Batch tokenization and warm up the lexical index',
        head: { ref: 'perf/batch-tokenize' },
        sha: '8a194eb'.padEnd(40, '0'),
        state: 'open',
        ci: 'success',
        at: ago(4),
        check: { name: 'retrieval · pytest', conclusion: 'success' },
        additions: 126,
        deletions: 38,
        changed_files: 5,
      },
      null,
      ago(4),
    )
    const root = activity(
      posts[0],
      ids[0],
      'comment',
      '能补一组冷启动数据吗？预热时间需要单列。',
      '',
      null,
      null,
      ago(3),
    )
    const followup = activity(
      posts[0],
      ids[1],
      'comment',
      '可以。冷启动首次请求约 610 ms，我会附上完整分位数表。',
      '',
      null,
      null,
      ago(2),
    )
    activity(posts[1], ids[3], 'comment', '能否把竖排双栏作为独立测试集？', '', null, null, ago(10))
    activity(
      posts[9],
      ids[4],
      'submit',
      '增加了 18 个接口的调用样例，CI 会在空库中逐个执行。',
      '',
      null,
      null,
      ago(40),
    )
    const accepted = one('select max(id) id from events').id
    run("update posts set state='done',accepted=? where id=?", accepted, posts[9])
    activity(posts[9], ids[9], 'accept', String(accepted), '', null, null, ago(10))
    activity(
      posts[4],
      ids[3],
      'submit',
      '用最后确认的序号做重连游标。断网重连和重复投递场景均通过。',
      '',
      null,
      null,
      ago(1),
    )
    run('update events set replyTo=? where id=?', root, followup)
    run("update events set pool=(select id from pools where post=events.post) where kind='submit'")
    run("insert into meta values('seed','1')")
  })
}
