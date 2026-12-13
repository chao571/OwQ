# OwQ.ai

把一轮 AI 解决不了的问题，交给擅长用 AI 的人一起做。任何人都能发布、讨论、提交不同方案、接着他人的成果完善。采纳可以有多份，奖励分配和结束需求分别操作。

![首页和社区动态](docs/home.png)

点输入框、选示例、拖入截图或按 `/` 进入[专注创作](docs/compose.png)。空白时按 Esc 或点空白处即可返回。写了内容或加了附件后，只有「返回社区」会收起画布，点「继续未完成的草稿」可接着写。用 Ctrl / ⌘ + Enter 发布。

浏览时点 OwQ 切换表情。创作时点它可以获得灵感，已有文字时会打开小菜单。私有需求会让 OwQ 闭眼。页脚可暂停动效，系统的减少动态效果设置也会生效。点社区里的标签可筛选同类需求与成果。

## 在本机试用

安装 Node.js 24.14 或更高的 24.x 版本，在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

打开 [localhost:3000](http://localhost:3000)。启动时构建前端并生成 7 条演示需求。无需外部服务。开发命令启动本机网页和独立沙盒账本，绝不转入真实资金。演示数据保存在 `data/community-demo.sqlite`，重启后保留。修改源码后重新运行命令。

1. 在首页写一段需求，附上照片，刷新验证文字草稿。重新选中照片，点发送，再选「使用临时体验账号」。登录成功后会直接进入新需求页。草稿只存在当前浏览器，文件需在刷新后重选。
2. 在[旅行海报](http://localhost:3000/post/1)下对比原图，点开大图后按 Esc 或右上角 × 关闭。四种输入区都能粘贴、拖入或选择截图，每条最多 4 张，每张不超过 2 MiB。用链接按钮附网盘、GitHub 等 HTTPS 地址，源码和原件留在原平台。
3. 用隐私窗口注册第二个账号。打开需求，点「复制给我的 AI」，处理后在单框中提交成果。双方可在讨论中回复、@用户名，或从用户名旁发起一对一私聊。私聊中的网盘提取码不会进入公开讨论。私聊没有端到端加密。
4. 采纳成果，自主结算时可通过私聊协商、站外支付并分别确认。另开一条测试悬赏，选 SHKeeper 沙盒，创建账单、模拟注资、采纳后分配。未分配的余额退回。免费及自主结算不使用账本。
5. 另发私有需求，生成邀请链接，朋友登录后加入。重置链接不会移除现有成员。点用户名查看信用构成，规则详见 /about。分数不限制协作。
6. 关联 GitHub 并授权仓库后，粘贴 Issue 链接预填需求。投稿可选择自己的开放 PR，或在正文粘贴 PR 链接。PR 卡片显示检查状态、变更量、历史及 Files 评审入口。

[私聊页面](docs/messages.png) · [手机私聊](docs/messages-mobile.png) · [手机首页](docs/mobile.png) · [手机创作](docs/compose-mobile.png) · [动态字标](docs/faces.gif)

## 运行与验证

```sh
npm run build
npm test
npx playwright install chromium
npm run e2e
```

已安装系统 Chromium 时可跳过下载，用 `CHROMIUM=/path/to/chromium npm run e2e` 指定路径。测试使用临时数据库，模拟外部服务，在 1440 和 390 像素宽度检查交互、控制台和页面溢出。

全新安装先按[部署文档](OPERATIONS.md)生成 PAY_SECRET，再运行 `docker compose up -d --build`，或在构建后执行 `npm start`。正式库为 `community.sqlite`，默认为空。**已有 owq.sqlite 时先停站、备份并按[升级说明](OPERATIONS.md#从旧版升级)导入。**

## 代码地图

- React、Vite、Lucide 和手写 CSS。入口与路由在 `src/main.jsx`，字标在 `src/face.jsx`，发布、社区、附件与账户分别在 `composer`、`community`、`files`、`account`。
- Express 提供网页与 API，SSE 按会话和需求同步。独立支付进程只在需要托管时接入。Node 原生 SQLite 使用 WAL 和 FTS5。数据与权限在 `server/store.js`，协作接口在 `server/community.js`，公开页面与分享图在 `server/public.js`。
- 登录与 GitHub、附件、通知、可选 AI 分模块实现。没有 AI Key 时仍可完成整个协作流程。

[接口](API.md) · [部署、升级与备份](OPERATIONS.md) · [素材许可](ASSETS.md)
