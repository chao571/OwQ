# OwQ 运行与升级

## 服务

单个 Node.js 服务同时提供 API、静态页面、GitHub Webhook 与定时结算。默认监听 127.0.0.1:3000，健康检查为 GET /health。反向代理要保留原始 Origin 和请求头、关闭 SSE 缓冲，允许最多 9 MiB 的图片表单。PUBLIC_URL 与 ORIGIN 请填站点根地址，不带路径。配置可信代理层数 PROXY_HOPS，生产使用 HTTPS。

可用 Compose 的 web 服务构建和运行。保留 site 卷，默认映射到容器 /data。直接运行 Node 时通过启动环境或 Node 的 --env-file 参数载入配置，npm start 本身不会解析 .env。生产使用 NODE_ENV=production，禁止在公网开启 DEMO。配置样例见 [.env.example](.env.example)。

## 迁移顺序

1. 确认数据库选择，停止旧服务写入。对站点库做 SQLite 一致性备份，单独保留对象存储、旧服务配置和历史账目。核对历史未完结订单，先用旧系统处理。新版不再提供旧结算接口，也不会折算历史金额。切换时停用旧支付进程和回调，保留原有卷。
2. 用备份副本和隔离 DATA_DIR 验证。常规升级直接启动，server/store.js 在事务中补齐缺列、索引、数据和触发器。单库自动选择 owq.sqlite 或 community.sqlite。两个库均有数据时建议显式设置 OWQ_DATABASE=owq 或 community。保留原有已完成快照识别与中断导入保护。npm run migrate 只用于离线创建 community 快照，无需为本次升级执行。演示环境选用 demo.sqlite 或 community-demo.sqlite。
3. 首次迁移记录 meta.credit-v1。每位已有用户发一次初始分，公开、未隐藏、已采纳、无异常标记的历史成果按无序账号对最多回填一次声誉。旧帖保留内容、讨论和历史成果，不自动冻结或追发旧悬赏。可在既有成果下新开接力。旧文件不会从磁盘或 R2 删除。历史非图片不再提供下载，只有缩略图的历史图片提供预览版本。
4. 检查 PRAGMA integrity_check 和 PRAGMA foreign_key_check。核对 journal 按用户汇总的 delta、held、rep 与 users 的 balance、frozen、reputation 一致。每位发布者冻结额应等于其 open 和 notice 赏池金额之和。验证新登录、私密权限、R2 上传预览及任务源后再开放流量。
5. 回滚前停止新版写入并另存新库。恢复升级前的数据库、配置和相应版本，谨慎核对切换后新增记录。旧版无法理解新流水，不应直接打开升级后的库。

## 配置

- R2_ENDPOINT 为账户级 HTTPS 根地址，另配 R2_BUCKET、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY。桶须私有。对象键使用 owq/ 前缀及随机值。服务端转 WebP 并校验摘要，生产未配 R2 时拒绝新图片。开发测试未配置外部存储时使用 SQLite 图片数据。保留原有 S3 兼容读取路径，切换存储前须核对历史对象。S3_CLEANUP=yes 时定期清理超过一天、未被文件引用的待提交对象。
- GitHub 使用 GH_CLIENT、GH_SECRET、GH_TOKEN_KEY（32 字节密钥的十六进制）、GH_INSTALL、GH_WEBHOOK_SECRET。保持既有加密密钥，回调路径为 /api/github/callback，签名事件入口为 /hooks/github。SMTP_URL 与 SMTP_FROM 用于可选邮件通知。
- 信用、声誉、窗口和认领参数见 server/rules.js 与 .env.example。所有时间参数用毫秒。变更配置需重启。已开启公示使用入库的截止时间，已投票保留资格快照。结算费率、冷却、兜底超时和净票门槛按处理时配置生效。
- 定时器每秒检查到期赏池，启动也执行一次，单轮最多 100 个求助。每条求助使用独立事务。故障日志中的 Settlement deferred 带求助 ID，修复后下轮重试。GitHub 后台同步独立运行。所有投票及积分判断均在本地完成。若没有满足条件的成果，赏池保持冻结，不会自动退款。
- 新账户赠分及同对冷却不能阻止全部多账号串通。生产需关注异常注册和集中重复合作。日志、分析系统和反向代理应隐藏 Authorization、Cookie、Token 创建响应和敏感请求体。
