# OwQ 信用分重构

## 本地回退与手动协作

以 1b42b65 的 goopUI 版本为基线，保留首页、社区、私信、GitHub、软认领、接力、信用规则和手写草稿。移除 AI 任务分发、设备配对、外部令牌、预填链接和代交确认。删除对应服务端模块，只保留浏览器会话鉴权。已有数据库不删表，新库不再创建这三类表。

验收使用隔离临时库运行 npm test 与 npm run e2e，确认旧接口不可用，手动发布、认领、提交、讨论与退款正常。下方为基线记录。

## 目标与边界

在当前 Node 24.14、Express、SQLite WAL 和 React 项目内开发。保留现有启动方式、登录、GitHub OAuth、仓库和 PR、私密邀请、讨论、私信与图片预览。移除支付进程、钱包和机器裁判。开发记录放在 UDF，运行代码沿用仓库 server、src、test 入口，避免维护两套应用。无仿真算例或 caseDict。

## 设计与验收

- server/store.js 在启动时按列兼容历史库，保留历史数据，按账户唯一键初始化余额。旧悬赏不兑换，旧帖可查，存量资金需运营方切换前另行核对。新手分不产生声誉。
- server/credits.js 维护独立赏池、有效票快照、账本和双向账户对冷却记录。每笔写操作在 BEGIN IMMEDIATE 中校验状态、余额、权限和唯一业务键，失败整体回滚。网络调用在事务外，提交前复核权限。总分等于余额加冻结，只有发放、销毁、评审奖励和处罚改变总量。
- 原始悬赏和指定父成果的追加分别竞争。没有追加时主动改进可竞争原赏。按整数分计算，先四舍五入销毁费，再四舍五入直接父作者份额，余数给帮助者。只给获胜者记一次有效帮助。公示期锁定候选，净踩拦截优先，其他候选按争议或超时和净赞兜底。定时扫描与重启补偿共用状态机。
- API 只使用网页登录会话。图片校验并重编码，外部 HTTPS 资源只记录和展示。
- npm test 先构建再运行 Node 测试，npm run e2e 使用 Playwright。覆盖旧库重启、并发、重复请求、积分守恒、时间边界、权限和图片链路。测试使用临时库和模拟服务。真实外部服务及生产数据不在验证范围。

## 进度

- completed 需求与接口边界
- completed 数据迁移与信用机制
- completed 前端交互与旧功能清理
- completed 构建、自动化测试和交付

## 数据与接口

server/rules.js 定义整数参数及建表迁移。users 增加 balance、frozen、reputation，events 增加 pool、method、disputed。pools 的 open、notice、settled、burned、returned 分别表示开放、公示、已结算、销毁和退回（来源失效或正常取消）。votes 以求助、目标、用户为主键。pairs 按无序账号对存最近结算时间。journal 以用户、原因、业务引用唯一，只追加，插入触发器同时更新账户。operations 以用户和请求键绑定摘要及返回值。claims 记录有效期。

历史有据可查的采纳按同一对账号最多一次回填声誉，排除私密、隐藏和有异常标记的记录。无旧金额兑换。没有胜出成果或达标评审时，赏池继续冻结。服务端不代替用户探测资源权限。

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

[接力详情](relay.png) · [个人账本](account.png)

未迁移工作区现有 data，未使用线上数据库、真实 R2 或 GitHub 授权。正式切换须先核对旧系统待处理订单和备份。此基线已在 PR #1 提交，未部署。

## 成果卡与协作视图

保留原站导航、OwQ 表情与输入框结构。参考 [Tier](https://github.com/sti348/Tier) 的分区与封面浏览，从现有 gallery 接口取成果，独立展示成果与求助。真实预览优先，无图时用 CSS、字体与图标排版。用渐变、星轨、细线与星形吊饰增强装饰，不使用生成图片。

在 src/main.jsx、community.jsx、delivery.jsx 中接入卡片与单输入卡。成果与讨论通过标签切换，共用紧凑的编辑布局，保留独立草稿和直达链接。复用现有接口和权限。运行 npm test 与 npm run e2e -- --evidence，验收窄屏布局、详情跳转和接力操作。

- 参考。浏览 [Neocities kawaii](https://neocities.org/browse?tag=kawaii)、[Webcore](https://neocities.org/browse?tag=webcore)、[Sakura Dreams](https://sakuradreams.neocities.org/) 与 [Pinku Kingdom](https://pinkukingdom.neocities.org/) 的站点导航、更新栏与小站按钮。[FOOL LOVERS](https://foollovers.com/) 和 [do](https://do.gt-gt.org/) 提供日系装饰和同人站结构参考。

### 验证记录

- 回复与成果在网页中手动编辑，切换标签保留当前页输入。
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

## 长讨论阅读与回复

参考 [NodeBB 的帖子操作](https://github.com/NodeBB/NodeBB/blob/master/public/src/client/topic/postTools.js)（GPLv3）与 [Flarum 的阅读导航](https://github.com/flarum/framework/blob/main/framework/core/js/src/forum/components/PostStreamScrubber.tsx)（MIT）。用 React 独立实现交互，不复制上游代码。复用详情接口已授权的事件及引用摘要，按讨论顺序编号，搜索与排序不改变楼层。浏览器按账号与帖子保存阅读事件编号，不缓存正文。通过 npm test 和 npm run e2e 验证引用、筛选、定位及原有交付流程。
验证结果：npm test 构建成功，34 项全部通过。npm run e2e -- --evidence 在隔离库通过桌面 1440 和手机 390 像素双账号测试，包括引用回复、预览、快捷发送、排序、只看楼主、搜索、跳楼、直达与继续阅读。截图见 [forum.png](forum.png)。

## GitHub 登录与首页许愿

沿用 GitHub OAuth 和登录会话，在访客导航、登录及注册界面提供入口。配置 GH_CLIENT、GH_SECRET 与站点根地址 ORIGIN，回调为 /api/github/callback。无凭据时保留普通登录，测试使用模拟授权。首页与 /recent 使用同一个公开许愿查询，按开放积分池的最高分降序、同分按新发布优先，每页十项。没有开放积分池时撤下，接力重新开放。保留最新发布列表和求助框动效，停用卡片边缘形变。用浏览器测试验证授权、排序、撤下及悬停。

验证完成。npm test 通过 34 项，npm run e2e -- --evidence 通过手机同页回调和桌面弹窗回调、许愿排序、采纳撤下、接力恢复、卡片无形变图层和输入框动效检查。[首页](home.png) · [模拟 GitHub 登录](github-login.png)

正式接入时，GitHub 应用的回调地址填写站点根地址加 /api/github/callback。将 GH_CLIENT、GH_SECRET 和 ORIGIN 写入本地未跟踪的 .env，使用 Docker Compose 或 node --env-file=.env server/web.js 启动已构建的应用。未配置时隐藏 GitHub 入口。不要把 Secret 放进前端配置。
许愿卡按展示顺序循环原有粉、紫、蓝、绿四种配色。鼠标悬停恢复原版整体上浮 4 像素，边缘保持固定。验证滚动副本配色一致、悬停与移出归位。
首页许愿使用完整积分降序队列，最低分后回到最高分，同分新帖在前。两条起循环，单条静止。全部页保留分页。浏览器对照跨页数据和首尾衔接。

## 需求双栏与社区编辑器

桌面端左栏展示需求，右栏展示成果、讨论和提交，手机纵向排列。采用 [Vditor](https://github.com/Vanessa219/vditor)（MIT）Markdown 源码编辑器，本地提供依赖，禁用第三方草稿存储，图片仍使用站内上传，以站内 Markdown 渲染预览。验证桌面与窄屏布局、草稿保持、格式工具和完整发帖回复路径。

### 论坛界面集成与验收

src/flarum.css 直接移植 Flarum 的 Composer.less 和 Post.less 片段，改用原生 CSS 嵌套。源文件头记录上游 blob 和 MIT 授权，部署包的 /forum-licenses.txt 包含 Flarum 和 Vditor 授权。src/editor.jsx 在用户展开时加载 Vditor 3.11.2。左边输入 Markdown，右边用站内组件预览，窄屏可切换。标题和正文分开填写。需求页左侧原文、右侧成果与讨论，撰写时横跨两栏。

「我来帮忙」保留原认领规则。隐藏零人数，展示剩余分钟和取消操作。服务端以最早到期时间提示页面刷新。在隔离库用两人先后认领并以 1200 毫秒模拟到期，核对人数 2、1、0。npm test 通过 34 项，npm run e2e -- --evidence 通过桌面和手机浏览器测试。实测 320、390 和 1024 像素宽度无横向溢出，验证了工具栏加粗、预览、认领与取消、交付及回复。截图见 [编辑器](editor.png) 和 [详情](detail.png)。
需求详情排版使用本地分片的思源黑体系列 Noto Sans SC 可变字体，增强正文和标签字重。详情信用分收为可聚焦的金币图标，悬停、点击或键盘聚焦可查看分值。保留首页排序所需的数值。
发需求时恢复 OwQ 互动标识。附件面板收为单个链接输入框，粘贴即提取 HTTPS 地址和分享码，保留站内草稿、原有权限和服务端链接校验。
首页和写需求时只保留中央 OwQ，内页保留返回首页标识。右下角导航气泡支持再次点击、点外部或 Escape 收起，不读取草稿或调用模型。
助理改用同款 OwQ 颜文字与导航气泡。发需求去掉标签，成果支持多选实际使用的模型，数据保存到 events.knowledge.models，不迁移历史工具或旧分类。

本地验证使用 npm run build、npm test（34 项通过）和 npm run e2e -- --evidence（桌面与移动端通过）。在隔离预览库逐个点击许愿、探索、成果展厅和我的协作，确认跳转。核对模型多选、去重、评论限制和按成果独立筛选。见[桌面导航](assistant.png)与[手机导航](assistant-mobile.png)。

两处 OwQ 均可开关导航气泡，仅输入框上方的按钮可切换表情，保留首页拖动效果。验证编辑时点击不改正文，拖拽不触发导航。

npm run build 通过。修正测试变量重名后，帖子反应模拟失败用例一次超时，重跑 npm run e2e 桌面和移动端通过。390 像素宽度交替点击两处按钮，确认右下角仅开关气泡。

## 枕头柔软新拟态

以参考图的柔和顶光、圆鼓边缘与内凹底座为准。保持现有栏目、透明 OwQ 助理、轮播、卡片上浮和编辑交互，移除表面滴落绘制。src/pillow.css 统一页面表面、按钮、输入区与工具栏。UDF/pillow-icons.mjs 通过项目已有的 sharp 将自绘路径烘焙成静态透明图集，浏览器只需加载一张图片。根目录运行 node UDF/pillow-icons.mjs 可重建。用 npm run build 和 npm run e2e 验证交互，并核对桌面和手机的首页、探索、编辑、帖子、展厅。保持正文高对比度，检查小屏触控与焦点。

本地构建和 npm test 的 34 项测试通过。npm run e2e -- --evidence 桌面与移动端均通过。Chrome 视口检查覆盖 320、360、390、1280、1440 像素。修复了窄屏顶部导航重叠与图集相邻图案溢出。小屏内页仅显示导航文字。表情与导航继续沿用上一节交互。使用隔离演示库，未在实体手机或 Safari 上验证。

[桌面首页](pillow-home.png) · [手机首页](pillow-mobile.png) · [气泡](pillow-bubbles.png) · [撰写](pillow-editor.png) · [探索](pillow-explore.png) · [帖子](pillow-detail.png) · [提交成果](pillow-submit.png) · [展厅](pillow-gallery.png) · [账户](pillow-account.png)

## 四项定向升级
在现有 Express、SQLite 与 React 上增加链接预览、图片保真处理、按需翻译与三方授权。server/store.js 的迁移增加 link_cards、translations、oauth_accounts、oauth_flows，复用 files 和 pending_objects。server/public-fetch.js 校验 DNS 并固定地址，linkpeek 只解析已下载的 HTML。server/images.js 按内容与宽度选择输出，私有存储经授权代理。shared/translation.js 保护 Markdown，server/translate.js 按原文权限与哈希缓存。server/oauth.js 与 oauth-providers.js 分离流程和提供商，兼容 GitHub。UI 复用 mochi 变量与深色模式。不得改动信用与结算。验收运行 npm test、npm run e2e，使用临时库和模拟服务，检查重定向、缓存、上传、绑定、回放与权限。

### 集成与验证记录

基于 48d7343 的高清软瓷图标及交互修复，使用 linkpeek 3.6.7 与 react-tweet 3.3.1。安装依赖后执行 npm run build。配置见 ../.env.example 和 ../OPERATIONS.md，接口见 ../API.md。新增共享模块随 Docker 构建和运行镜像一起复制，Compose 传递环境配置。

- npm test（含生产构建）40 项全部通过。隔离 SQLite 覆盖迁移和旧 GitHub 身份回填、三平台注册登录和绑定、state 防重放、私有附件和历史预览限制、模拟 R2 签名读写清理、链接重定向与超时、翻译缓存及 Markdown 保护，含原有信用分回归。
- npm run e2e 桌面和移动端通过。Chrome 另检暗色 1200 和 360 像素布局、B 站展开与收起、推文加载失败回退。修复登录标题和卡片文字对比度、连续卡片间空白。见 [登录](up-login.png)、[帖子](up-post.png)、[窄屏](up-small.png)。
- 外部服务和端侧翻译使用模拟，未连接正式库、真实 OAuth 应用、付费翻译和 R2 桶。当前环境没有 Docker CLI，未构建容器镜像。

## 多语言与系统偏好
简体、繁体中文、英语、日语、韩语、西班牙语和法语共用语言表。按 navigator.languages、navigator.language 匹配，自动模式监听 languagechange。手动选择单独保存，忽略旧版自动写入的 lang。同步界面、日期、编辑器和翻译目标。使用离线语言表、隔离库、模拟浏览器语言切换和 Google 请求验证，不改信用规则或表结构。

## 发布前预览
公开编辑器按独立行的 URL 防抖请求，和已发布内容复用 LinkCard。私有请求和私聊只用本地识别。预览标题、Markdown、图片和资源，支持放大查看。模拟推文、仓库、视频、失败重试和私有请求隔离，核对明暗与手机布局。

### 多语言与预览验收

基于 48d7343。在仓库根目录运行 npm test（包含 npm run build）共 43 项通过，npm run e2e 桌面、移动端通过。node test/preview.js --evidence 模拟法语地区、日语固定偏好、香港繁中、简中、韩语切换及草稿保留，并检查私有链接不解析、推文失败重试、仓库统计、B 站封面与播放器、放大及移动端。7 种语言的首页在 360 像素宽度下无横向溢出，导航与账户按钮未重叠。

多行替换选区时绕过编辑器自动包裹链接，避免多条资料被拼成单一网址。多语言接口测试独立运行，避免密集请求触发生产限流。第三方平台测试采用本地模拟数据，真实可用性取决于目标站点与网络。第三方嵌入自带按钮和服务端原有报错未全部翻译。

[编辑器](preview-editor.png) · [放大预览](preview-large.png) · [手机](preview-mobile.png) · [法语首页](preview-fr.png)

## 合入 PR #2 的信任分与投票奖励
经确认合入 1504193，沿用 48d7343 的界面。信任分由不同可信者背书，替代此前结算自动增加声誉的规则。Compose 透传背书窗口和限额，投票奖励默认每日上限 3 分，显式设为 0 可关闭。新库的初始可信者设置见 OPERATIONS.md。未更改实际数据库。

合并后 npm test 含生产构建和 45 项测试全部通过。npm run e2e 与 node test/preview.js --evidence 均通过。另用隔离库将窗口设为 5 天、背书限额 6 人、每日奖励上限 9 分，检查七种语言的 /help 均正确显示自定义参数。
