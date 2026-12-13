# OwQ.ai

A place where anyone can ask for anything, and people use AI to make it happen.

写下想法，找人一起实现。可以免费互助，也可以写明预算和验收条件。每份成果都有自己的页面，能直接看图、试听、运行单文件小工具，也能分享提示词和方法，接着别人的方案继续做。

![首页和社区动态](docs/home.png)

点输入框、选示例、拖入文件或按 `/` 进入[专注创作](docs/compose.png)。空白时按 Esc 或点空白处即可返回。写了内容或加了附件后，只有「返回社区」会收起画布，点「继续未完成的草稿」可接着写。用 Ctrl / ⌘ + Enter 发布。

浏览时点 OwQ 切换表情。创作时点它可以获得灵感，已有文字时会打开小菜单。私有需求会让 OwQ 闭眼。页脚可暂停动效，系统的减少动态效果设置也会生效。点社区里的标签可筛选同类需求与成果。

## 在本机试用

安装 Node.js 24.14 或更高的 24.x 版本，在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

打开 [localhost:3000](http://localhost:3000)。启动时构建前端并生成 7 条演示需求。无需配置外部服务。演示数据保存在 `data/community-demo.sqlite`，重启后保留。修改源码后重新运行命令。

1. 在首页写一段需求，附上照片，刷新验证文字草稿。重新选中照片，点发送，再选「使用临时体验账号」。登录成功后会直接进入新需求页。草稿只存在当前浏览器，文件需在刷新后重选。
2. 在[旅行海报](http://localhost:3000/post/1)下找到成果，点「对比原图」，再点图片放大。在[番茄钟](http://localhost:3000/work/3)点「运行沙盒预览」，试一下 Start、Pause 和 Reset。
3. 在[章节整理](http://localhost:3000/post/4)展开方法，复制代码，点「接着完善」。从「探索」也能搜到公开成果和提示词。
4. 复制自己发布的链接，在隐私窗口使用第二个临时账号交稿。回到原窗口刷新，采纳一份或多份成果。贡献者可在设置中添加打赏链接，双方自行在站外结算并各自确认。OwQ 只记录双方声明。
5. 另发一条私有需求，生成邀请链接。朋友登录后自动加入。重置会使旧链接失效，已加入的成员不受影响。

[手机首页](docs/mobile.png) · [手机创作](docs/compose-mobile.png) · [手机试玩页](docs/timer.png) · [动态字标](docs/faces.gif)

## 运行与验证

```sh
npm run build
npm test
npx playwright install chromium
npm run e2e
```

已安装系统 Chromium 时可跳过下载，用 `CHROMIUM=/path/to/chromium npm run e2e` 指定路径。测试使用临时数据库，模拟外部服务，在 1440 和 390 像素宽度检查交互、控制台和页面溢出。

全新安装可用 `docker compose up -d --build`，或在构建后执行 `npm start`。正式库为 `community.sqlite`，默认为空。**已有 owq.sqlite 时先停站、备份并按[升级说明](OPERATIONS.md#从旧版升级)导入。**

## 代码地图

- React、Vite、Lucide 和手写 CSS。入口与路由在 `src/main.jsx`，字标在 `src/face.jsx`，发布、社区、附件与账户分别在 `composer`、`community`、`files`、`account`。
- 单个 Express 进程提供网页与 API。Node 原生 SQLite 使用 WAL 和 FTS5。数据与权限在 `server/store.js`，协作接口在 `server/community.js`，公开页面与分享图在 `server/public.js`。
- 登录与 GitHub、附件、通知、可选 AI 分模块实现。没有 AI Key 时仍可完成整个协作流程。

[接口](API.md) · [部署、升级与备份](OPERATIONS.md) · [素材许可](ASSETS.md)
