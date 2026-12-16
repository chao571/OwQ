# OwQ 信用分重构

## 目标与边界

在当前 Node 24.14、Express、SQLite WAL 和 React 项目内开发。保留现有启动方式、登录、GitHub OAuth、仓库和 PR、私密邀请、讨论、私信与图片预览。移除支付进程、钱包和机器裁判。开发记录放在 UDF，运行代码沿用仓库 server、src、test 入口，避免维护两套应用。无仿真算例或 caseDict。

## 设计与验收

- server/store.js 在启动时按列兼容历史库，保留历史数据，按账户唯一键初始化余额。旧悬赏不兑换，旧帖可查，存量资金需运营方切换前另行核对。新手分不产生声誉。
- server/credits.js 维护独立赏池、有效票快照、账本和双向账户对冷却记录。每笔写操作在 BEGIN IMMEDIATE 中校验状态、余额、权限和唯一业务键，失败整体回滚。网络调用在事务外，提交前复核权限。总分等于余额加冻结，只有发放、销毁、评审奖励和处罚改变总量。
- 原始悬赏和指定父成果的追加分别竞争。没有追加时主动改进可竞争原赏。按整数分计算，先四舍五入销毁费，再四舍五入直接父作者份额，余数给帮助者。只给获胜者记一次有效帮助。公示期锁定候选，净踩拦截优先，其他候选按争议或超时和净赞兜底。定时扫描与重启补偿共用状态机。
- API 使用登录会话和限权 Bearer 凭据。对外只读 Markdown 只分发公开任务。附件只接收校验并重编码的图片，外部 HTTPS 资源只记录和展示。前端复用首页、资料页和详情页面。
- npm test 先构建再运行 Node 测试，npm run e2e 使用 Playwright。覆盖旧库重启、并发、重复请求、积分守恒、时间边界、权限和图片链路。测试使用临时库和模拟服务。真实外部服务及生产数据不在验证范围。

## 进度

- completed 需求与接口边界
- completed 数据迁移与信用机制
- completed 分发和接入协议
- completed 前端交互与旧功能清理
- completed 构建、自动化测试和交付

## 数据与接口

server/rules.js 定义整数参数及建表迁移。users 增加 balance、frozen、reputation，events 增加 pool、method、disputed。pools 的 open、notice、settled、burned、returned 分别表示开放、公示、已结算、销毁和退回（来源失效或正常取消）。votes 以求助、目标、用户为主键。pairs 按无序账号对存最近结算时间。journal 以用户、原因、业务引用唯一，只追加，插入触发器同时更新账户。operations 以用户和请求键绑定摘要及返回值。claims 记录有效期，agent_tokens 只保留密钥摘要及管理信息。

历史有据可查的采纳按同一对账号最多一次回填声誉，排除私密、隐藏和有异常标记的记录。无旧金额兑换。没有胜出成果或达标评审时，赏池继续冻结。公开任务的 AI 直读标记按链接类型推断，服务端不代替用户探测资源权限。

新增接口和重试约定见 [API.md](../API.md)。部署、备份、旧账核对和回滚见 [OPERATIONS.md](../OPERATIONS.md)。代码保持现有 Vite 与 Express 入口。旧支付进程、分配器、签名依赖、自动模型以及相关前端和过期测试已移除。当前的信用回归测试覆盖替换后的规则。

## 基线验收记录

2026-12-16，Node.js 24.14.1，Windows，当前工作区。

| 验证 | 结果 |
|---|---|
| npm test | Vite 生产构建成功，28 项通过，0 失败，0 跳过 |
| npm run e2e -- --evidence | Playwright 本机 Chrome 通过，1440 × 960 桌面、390 × 844 手机视口和第三个新注册账号 |
| 旧库 | owq 与 community 两套 SQL 样本分别连续升级两次，外键和完整性检查通过，无重复赠分 |
| 故障注入 | 结算中途令 earned 流水写入失败，检查冻结额、余额与状态回滚，启动备份副本后仅结算一次 |
| 图片与外部服务 | 私有 R2 签名、图片转码预览、GitHub OAuth、PR、Webhook、邮件均用模拟端验证 |
| git diff --check | 通过 |

回归期间修复了部分编辑重置标签、普通提交意外锁定仓库、私信图片载荷兼容和 Windows 临时数据库句柄释放顺序。测试日志中的 ERR_SQLITE_ERROR 由故障注入用例主动触发。最终本地日志为 full.log 和 e2e.log，受仓库日志忽略规则约束。

[接力详情](relay.png) · [移动端接入面板](connect.png) · [个人账本](account.png)

未迁移工作区现有 data，未使用线上数据库、真实 R2 或 GitHub 授权。正式切换须先核对旧系统待处理订单和备份。此基线已在 PR #1 提交，未部署。

## PR #1 增量设计 · Agent 授权与信用保护

本轮保留首页、任务分发 SQL、GitHub、R2 和账本。新增两按钮入口、按部署域名输出的 /agent.md、设备配对以及账户内的审批页。不开发插件、独立任务源或模型评判。

1. server/dispatch.js 和设备授权模块复用 agent_tokens。短码与设备密钥分离，审批依赖登录会话，限速轮询只能兑换一次。密码更换与主动撤销使关联草稿失效。客户端凭据必须隔离于聊天和项目目录。
2. server/web.js 复用现有贡献校验、图片转码和提交事务。绑定本人、原凭据、赏池和内容的短时草稿只能通过网页确认。受限查询只覆盖本人参与的公开任务。
3. server/credits.js 在同一写事务内核验无人认领、无成果或争议才可退回对应赏池。净踩触发现有 reports 和 appeals 流程，先暂停，区分低质量、误判和恶意，拟处罚可申诉，最终执行由本地人工完成。默认关闭评审奖励。
4. 验收使用临时库、Node 全套测试、Playwright 桌面与移动浏览器、git diff --check。按本轮范围跳过真实 AI 客户端，不改现有 data，不部署。设计、实现与隔离验证均已完成。

### 增量实现与验证记录

- server/rules.js 增量创建 devices、drafts、到期与复核索引。设备和短码只存摘要。会话删除级联清除未兑换授权，原凭据删除级联清除关联草稿。沿用 reports.status、appeals 和原账本，不重发赠分。
- server/device.js、server/agent.md 和 server/agent.mjs 提供统一说明和设备授权。src/credits.jsx 仅显示两个接入操作，src/approval.jsx 使用账户登录态审批配对和确认草稿。服务器从草稿取原文并复核目标池。任务详情的网页手动提交保留，所有 Bearer 凭据的直接提交权限已移除。
- server/credits.js 将取消和新流水放在同一事务，短期重复账户对沿用原冷却。直接利益相关方和近期交易对的投票仅展示，评审者参赛时重新计算其尚未结算的有效票。server/moderate.js 增加拟处罚、申诉复查与终判，详见[操作说明](../OPERATIONS.md)。
- Windows、Node.js 24.14.1，npm test 完成生产构建和 34 项测试，0 失败，0 跳过。原两种库样本重复升级，配对超时、退避和重放，撤销、跨账户、原文及 R2 图片，接力赏池变化，退款并发、注入故障回滚，人工复核、申诉和反互刷均通过。故障注入会有两条预期的 SQLite 错误日志。修复了首次构建发现的 JSX 括号问题，以及容器白名单漏收接入资源的问题。
- npm run e2e -- --evidence 通过。Playwright 使用 Chrome 桌面及移动视口，独立测试用户和临时主目录运行本站 Node 助手，验证首次登录批准、Windows DPAPI 持久化复用、分发、软认领、详情、讨论、生成草稿、网页确认、验收状态和取消退款。截图见[两按钮入口](connect.png)、[确认页](draft.png)、[账本](account.png)和[接力](relay.png)。
- 按要求不启动 Codex、Claude Code 或 Antigravity。仅校验 Deep Link 的协议、地址和任务编号。未验证外部应用唤起、模型执行、非 Windows 助手、容器构建与真实 R2。未修改生产或本地存量数据。

### Windows 配对兼容修复

继承 Codex 的 PSModulePath 时，旧助手调用 Windows PowerShell 的 ConvertTo-SecureString 失败。助手现在按 $PSHOME 下的绝对路径导入系统安全模块，保持现有 DPAPI 密文格式，失败时停止并输出不含凭据的诊断。无需修改系统模块路径。

Windows 验证通过。禁用模块自动加载后，用测试字符串验证了旧密文读取、新密文往返和损坏密文拒绝。npm test 通过 34 项，npm run e2e 继承宿主模块路径，浏览器配对、凭据复用、草稿和确认均通过。未启动外部 AI 客户端。

## 成果卡与协作视图

保留原站导航、OwQ 表情与输入框结构。参考 [Tier](https://github.com/sti348/Tier) 的分区与封面浏览，从现有 gallery 接口取成果，独立展示成果与求助。真实预览优先，无图时用 CSS、字体与图标排版。用渐变、星轨、细线与星形吊饰增强装饰，不使用生成图片。

在 src/main.jsx、community.jsx、delivery.jsx 中接入卡片与单输入卡。成果与讨论通过标签切换，共用紧凑的编辑布局，保留独立草稿和直达链接。复用现有接口和权限。运行 npm test 与 npm run e2e -- --evidence，验收窄屏布局、详情跳转和接力操作。

- 参考。浏览 [Neocities kawaii](https://neocities.org/browse?tag=kawaii)、[Webcore](https://neocities.org/browse?tag=webcore)、[Sakura Dreams](https://sakuradreams.neocities.org/) 与 [Pinku Kingdom](https://pinkukingdom.neocities.org/) 的站点导航、更新栏与小站按钮。[FOOL LOVERS](https://foollovers.com/) 和 [do](https://do.gt-gt.org/) 提供日系装饰和同人站结构参考。

### 验证记录

- npm test 构建成功，34 项全部通过。npm run e2e -- --evidence 在独立演示库通过桌面及手机 Chrome 验证，覆盖首页卡片、单份成果、讨论切换、草稿保留、结构化粘贴、提交、采纳、接力、配对与退款。未启动外部 AI 客户端。
- 空白成果卡可直接粘贴 API.md 中的 JSON。做法合并在同一文本框内，保留二级标题会在提交时还原 method 字段。普通正文保持原文。切换标签保留当前页输入，刷新不保证保留。
- 本地构建后，旧进程缓存了带过期资源路径的 HTML。server/public.js 改为异步读取当前构建入口，重新构建后复查任务与成果直达链接正常。
- [桌面首页](home.png) · [手机首页](mobile.png) · [求助详情](detail.png) · [成果卡](work.png) · [讨论](discuss.png) · [窄屏写作](compose-mobile.png)

## 首页最新进展

参考 [Tier RecentMarquee](https://github.com/sti348/Tier/blob/main/src/components/RecentMarquee.tsx)，首页改用 home.recent 的公开事件时间序列。跳过加入动态，同一求助的连续讨论只保留最新一条，保留不同成果。用现有 gallery 匹配成果封面。全部链接进入 /recent，展厅和验收语义保持原样。

在 community.jsx 和 showcase.css 实现双份卡带、无缝左移和触屏手动滚动。至少五条才自动播放，支持暂停、悬停、键盘焦点、减少动效及全局暂停。采用分色标题栏与紧凑的进展卡。保留原输入区，使用 npm test 与 npm run e2e -- --evidence 验收。

### 最新进展验证

npm test 通过 34 项。npm run e2e -- --evidence 通过，实测滚动位置变化、暂停保持、循环回绕、悬停与焦点暂停、减少动效、跳转到全部进展及单份成果。首次新增跳转测试后遗漏了返回首页的步骤，已修正测试并完整重跑。Chrome 320、390、1280 和 1440 像素视口未见页面横向溢出。

[首页](home.png) · [手机首页](mobile.png) · [全部进展](recent.png)

数据范围为 home.recent 返回的最近 24 条公开记录，排除加入事件。提交与采纳在首批展厅记录中匹配到对应成果时优先显示摘要和实图。动效使用原生水平滚动，速度约 35 CSS 像素每秒。未使用生成图片。

## 卡框与表情互动

按最新要求撤掉网页壁纸、吊饰和无图封面。仅通过框线、标题栏、角标、标签和按钮呈现少女站风格。保留输入区和横向进展。参考 [Tier 表情组件](https://github.com/sti348/Tier/blob/main/src/components/ResourceReactions.tsx)，在求助卡和成果详情提供表情选择、跟选、切换和撤回，只展示表情和数量。

复用 /posts/:id/vote 和 votes 主键。server/rules.js 幂等新增 emoji 列，旧记录按方向显示。server/reactions.js 共享正负表情列表，server/credits.js 在原事务内按服务端映射重新计算方向，保留声誉门槛、利害关系排除、复核及结算限制。兼容旧 direction 请求。通过 npm test、npm run e2e -- --evidence 验证迁移、方向、撤回、结算、复核与移动端交互。

卡框使用更大的连续圆角、内侧高光与下沿厚度。按下时轻压，松开短暂回弹。动效仅改变视觉变换，不更改元素占位。尊重系统减少动效与站内暂停开关。

### 本轮验证记录

- npm test 完成构建，36 项通过。旧票表连续升级两次，方向、评审快照和数量不变。覆盖八种表情、同一表情重放、撤回、互斥、非法参数、禁止自评、争议结算、负向复核和结算锁定。
- npm run e2e -- --evidence 在独立测试库通过。Chrome 完成选择、Esc 关闭、刷新保留、跨方向切换、撤回和成果回应。手动检查 320 至 1440 像素视口。逐帧采样按钮按下、松开与站内暂停状态，纵向缩放先到 0.85，再弹到约 1.11，回到悬停值 1.07。
- [桌面表情菜单](picker.png) · [手机表情菜单](reactions.png)。菜单使用原生 Popover API，需要支持该接口的现代浏览器。用户的系统字体决定表情外观。

## 全站弹性界面与 goopUI

保留 OwQ 原字形与表情、提问框和「最新进展」的顺序。首页和任务页以可直接操作的卡片为主，不增加角色外形、壁纸或生成图片。本轮只涉及浏览器界面与交互，数据模型、API、结算和授权规则保持不变。

### 实现

- 使用 [goopUI](https://github.com/Tmmcmasters/goopui) 官方核心包 `@goopui/core@0.1.0-alpha.0`。在 `src/fluid.jsx` 中对接原生 HTML 控件。React 挂载时创建绘制层，卸载和暂停时销毁。保留语义、键盘焦点和可访问名称。Vite 将引擎单独打包以便缓存。
- `attachGoop` 绘制导航、提问框边缘和主要操作按钮。提问区首次输入产生一滴液体。液滴的 length 和 size 是基础参数的倍数，白色输入面位于液体层之上。搜索、讨论和私聊输入使用 `attachInput`。进展、求助、成果和个人记录使用 `attachCard` 跟随指针改变边缘。
- 菜单与分段选择器用 `attachMenuHighlight`。选择器使用 `TABS_FEEL`，保留原有 aria-pressed 按钮。拖动只预览目标，松手才切换，取消手势时还原。支持方向键、Home 和 End。
- `src/motion.js` 管理字形拉伸和进展横向拖动。桌面松手后速度逐渐衰减，手机使用原生横滑，滚动停止 600 毫秒后继续轮播。拖动不触发点击。页脚「暂停动效」与系统减少动态效果设置均可停用引擎和自动轮播。
- `src/mochi.css` 统一全站配色、轮廓和交互状态，`src/showcase.css` 保留布局与表情菜单。表情回应先显示选择，失败恢复服务器记录。褒贬方向不变。

### 验证与限制

使用 Node 24.14.1，在仓库根目录按锁文件安装依赖。执行 `npm run build` 构建，`npm test` 重新构建并运行测试，`npm run e2e -- --evidence` 使用临时演示库和 Chrome 验证。开发预览沿用原启动流程。

- 构建通过，独立引擎包 gzip 后约 55 KB。36 项测试全部通过，零跳过。
- 浏览器测试通过。覆盖实际引擎绘制层、卡片路径变化、拖动不误点、触摸滑动筛选、键盘切换、搜索框与菜单、暂停和恢复、表情请求中断回滚、提问、成果、接力、授权和结算流程。
- 检查 320 至 1440 像素视口，修正窄屏导航和发布按钮、搜索框双重轮廓、卡片绘制层边框偏移。移动端使用 Chrome 视口和触摸事件模拟，尚未在实体手机或 Safari 检验。goopUI 仍是预发布版本，升级需复测绘制层和输入焦点。未启动外部 AI 客户端。
- [桌面首页](home.png) · [手机首页](mobile.png) · [编辑](compose-mobile.png) · [探索](explore.png) · [最新进展](recent.png) · [详情](detail.png) · [讨论](discuss.png) · [成果](work.png) · [私聊](messages.png) · [账户](account.png) · [表情](reactions.png)
