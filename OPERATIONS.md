# OwQ 运行与升级

## 服务

单个 Node.js 服务同时提供 API、静态页面、GitHub Webhook 与定时结算。默认监听 127.0.0.1:3000，健康检查为 GET /health。反向代理要保留原始 Origin 和请求头、关闭 SSE 缓冲，允许最多 21 MiB 的图片表单。PUBLIC_URL 与 ORIGIN 请填站点根地址，不带路径。配置可信代理层数 PROXY_HOPS：前面每有一层反向代理就加 1，compose 默认 1。若服务收到 X-Forwarded-For 而 PROXY_HOPS 为 0，会在日志里提示一次，此时所有访客共用一个 IP，限流会互相影响。生产使用 HTTPS。

可用 Compose 的 web 服务构建和运行。保留 site 卷，默认映射到容器 /data。直接运行 Node 时通过启动环境或 Node 的 --env-file 参数载入配置，npm start 本身不会解析 .env。生产使用 NODE_ENV=production，禁止在公网开启 DEMO。配置样例见 [.env.example](.env.example)。

## 迁移顺序

1. 确认数据库选择，停止旧服务写入。对站点库做 SQLite 一致性备份，单独保留对象存储、旧服务配置和历史账目。核对历史未完结订单，先用旧系统处理。新版不再提供旧结算接口，也不会折算历史金额。切换时停用旧支付进程和回调，保留原有卷。
2. 用备份副本和隔离 DATA_DIR 验证。常规升级直接启动，server/store.js 在事务中补齐缺列、索引、数据和触发器。单库自动选择 owq.sqlite 或 community.sqlite。两个库均有数据时建议显式设置 OWQ_DATABASE=owq 或 community。保留原有已完成快照识别与中断导入保护。npm run migrate 只用于离线创建 community 快照，无需为本次升级执行。演示环境选用 demo.sqlite 或 community-demo.sqlite。
3. 首次迁移记录 meta.credit-v1。每位已有用户发一次初始分，公开、未隐藏、已采纳、无异常标记的历史成果按无序账号对最多回填一次声誉。旧帖保留内容、讨论和历史成果，不自动冻结或追发旧悬赏。可在既有成果下新开接力。旧文件不会从磁盘或 R2 删除。历史非图片不再提供下载，只有缩略图的历史图片提供预览版本。
4. 检查 PRAGMA integrity_check 和 PRAGMA foreign_key_check。核对 journal 按用户汇总的 delta、held、rep 与 users 的 balance、frozen、reputation 一致。每位发布者冻结额应等于其 open 和 notice 赏池金额之和。验证新登录、私密权限、R2 上传预览及任务源后再开放流量。
5. 回滚前停止新版写入并另存新库。恢复升级前的数据库、配置和相应版本，谨慎核对切换后新增记录。旧版无法理解新流水，不应直接打开升级后的库。

## 配置

- R2_ENDPOINT 填 https://<account-id>.r2.cloudflarestorage.com，不含桶名。另配 R2_BUCKET、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY。私有桶凭据只授权该桶读取、写入和删除对象。OwQ 校验访问权限后签名读取 owq/ 下的随机对象并校验摘要。生产未配置 R2 时拒绝新图片。开发可用 SQLite。R2 默认启动时和每小时检查 pending_objects，每轮最多清理 20 个超过 24 小时且没有 files 引用的对象。S3_CLEANUP=no 关闭，兼容 S3 需设 yes 开启。切换桶前同步历史对象与待清理记录。
- 三方登录按 .env.example 成对配置 CLIENT_ID 和 CLIENT_SECRET，回调域名必须对应 ORIGIN。GitHub 使用 GITHUB_CLIENT_ID 和 GITHUB_CLIENT_SECRET，兼容 GH_CLIENT 和 GH_SECRET，回调 /api/github/callback。保留既有 GH_TOKEN_KEY（32 字节密钥的十六进制）、GH_INSTALL、GH_WEBHOOK_SECRET 和 /hooks/github。Google 使用 GOOGLE_CLIENT_ID 和 GOOGLE_CLIENT_SECRET，回调 /api/oauth/google/callback。Linux DO 使用 LINUXDO_CLIENT_ID 和 LINUXDO_CLIENT_SECRET，回调 /api/oauth/linuxdo/callback。SMTP_URL 与 SMTP_FROM 用于可选邮件通知。
- 升级前备份 SQLite 和对象，先在副本上检查启动迁移。新增 link_cards、translations、oauth_accounts、oauth_flows，按 GitHub ID 回填，不按邮箱合并。meta 中的 images-original-v1 记录升级前附件边界。保留此记录，避免改变历史文件可见范围。
- GITHUB_TOKEN 仅用于公开卡片，建议留空或配置无私库访问权的只读令牌。公开网页链接会触发服务端 HTTPS 访问，浏览器可能访问外部图片、推文服务以及点播的 B 站播放器。避免在链接中携带秘密。
- 翻译优先浏览器端。云端默认关闭。仅在接受内容发送给 Google 和可能的计费时设置 GOOGLE_TRANSLATE_ENABLED=1 和 GOOGLE_TRANSLATE_API_KEY。启用 Cloud Translation Basic v2，并在 Google Cloud 限制密钥、配额与预算。私帖获授权读者主动翻译也可能触发云请求。缓存按正文哈希和语言隔离，保护数据库备份。
- 信用、声誉、窗口和认领参数见 server/rules.js 与 .env.example。所有时间参数用毫秒。变更配置需重启。已开启公示使用入库的截止时间，已投票保留资格快照。结算费率、冷却、兜底超时和净票门槛按处理时配置生效。
- 定时器每秒检查到期赏池，启动也执行一次，单轮最多 100 个求助。每条求助使用独立事务。故障日志中的 Settlement deferred 带求助 ID，修复后下轮重试。GitHub 后台同步独立运行。所有投票及积分判断均在本地完成。若没有满足条件的成果，赏池保持冻结，不会自动退款。
- 声誉即信任分，只来自不同可信者的背书，小号互相结算不会产生声誉。新库没有可信者，上线前用 `node server/moderate.js seed 用户ID` 把几位创始成员设为可信者（声誉补到 REVIEW_REPUTATION）。可信者串通仍可为小号背书，受 VOUCH_LIMIT、VOUCH_WINDOW_MS 限速，并在恶意终判时连带扣分，生产仍需关注异常注册和集中重复合作。日志、分析系统和反向代理应隐藏 Authorization、Cookie和敏感请求体。

默认 REVIEW_DAILY_CAP=3：可信者的有效票与最终结果一致时得 1 信用分，每人每 UTC 日最多 3 分，求助者采纳后才投的票不得分。设为 0 关闭。密码注册每 IP 每小时最多 8 次尝试，每个 /24（IPv4）或 /48（IPv6）网段每小时最多 SIGNUP_SUBNET_HOURLY 次（默认 20），可选 SIGNUP_HOURLY 全站上限（默认关闭）。限流器驻留在单个服务进程，反向代理必须正确设置 PROXY_HOPS。三方登录注册不经过这些限流。

小号刷分防护：注册未满 NEWCOMER_MS 且未获信任的账户发出的悬赏，结算后进入暂存（holds 表），HOLD_MS 后由定时器发放；恶意终判或 `ban` 会作废双方相关的暂存。社区投票选出的成果同样进入 NOTICE_MS 公示，求助者在公示期内举报该成果即暂停结算。共享出口可能受限，耐心的分布式注册和多账号共谋仍需运营观察。

## 管理员

管理员账户可在网页 /admin（头像菜单里的“管理后台”）处理复核队列、举报、申诉、私信举报，搜索用户并封禁、解封、设为创始成员、设为或撤销管理员，按 ID 下架求助或交付、退回悬赏。每次操作写入 admin_log 表，页面底部可查看。管理员不能处理自己的内容，不能封禁或撤销自己，系统至少保留一名管理员。

- 首个管理员：在 .env 设 ADMIN_NAME 和 ADMIN_PASSWORD（至少 12 个字符）后启动，日志出现“已创建管理员”。之后这两项不再起作用，可以删掉密码。用户名已被普通账户占用时只打印警告，不会自动提升。
- 命令行：`node server/moderate.js create-admin 用户名`（密码取 ADMIN_PASSWORD，否则交互输入），`admin 用户ID` 提升现有账户，`unadmin 用户ID` 撤销。Compose 下在前面加 `docker compose exec web`。
- 仓库里没有任何默认密码。管理员用普通登录页登录，建议在账户设置里生成恢复码。

## 人工复核

在使用同一 DATA_DIR 和数据库选择的受信任服务环境运行以下命令。不要把含申诉和原文的输出贴到公开日志。数字为报告 ID。

1. `node server/moderate.js list` 查看 pendingCredits 与 appeals。有效净踩达标后，内容暂时折叠，对应求助暂停分发、提交、取消和结算。定期检查队列，系统不会自行裁定恶意。
2. `node server/moderate.js inspect 42` 阅读原文、投票和申诉。误判用 `clear 42` 恢复。低质量用 `quality 42`，不扣分、不销毁。低质量求助恢复可见，低质量交付保持折叠，若是公示候选则重新开放该池。后文命令均使用同一 node server/moderate.js 前缀。
3. 有恶意证据才执行 `propose 42`。作者在账户设置查看拟处罚，72 小时内可申诉一次。未决案即使超过 72 小时也接受申诉，直至人工定案。申诉后再次 inspect，由复核人员决定 clear、quality 或 penalize。无申诉时，提出处罚满 72 小时才能执行 `penalize 42`。
4. 最终判恶意才在一个事务内扣罚和销毁，拒绝重复处理。申诉发生在扣罚之前，终判后没有在线冲正入口。解除暂停后会补处理到期公示，原截止时间不顺延。取消退款独立记录为 journal.cancel，赏池进入 returned，禁止手改账本。
5. 处置违规账号和内容：`ban 用户ID` 封号（注销会话、作废该用户在未结算求助上的投票和认领、作废暂存奖励），`unban 用户ID` 解封。`refund 求助ID` 把该求助仍冻结的赏池全部退回发布者并关闭求助。`takedown 求助ID [交付ID]` 立即下架求助或某个交付（原文留存在 meta，生成一条运营举报记录）；若下架的交付是公示候选，该池重新开放。有赏池的内容也可以 `redact`。
