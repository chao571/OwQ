# 运行 OwQ

## 全新部署

```sh
cp .env.example .env
# 用本地随机值替换 .env 中的 PAY_SECRET 空行
node --input-type=module -e "import fs from 'node:fs'; import crypto from 'node:crypto'; fs.writeFileSync('.env', fs.readFileSync('.env','utf8').replace('PAY_SECRET=', 'PAY_SECRET='+crypto.randomBytes(32).toString('hex')))"
chmod 600 .env
docker compose up -d --build
docker compose ps
curl -f http://localhost:3000/health
```

Compose 运行 web 和 payments 两个非 root 服务。支付账本使用独立 ledger 卷，支付端口仅绑定到本机 3901。容器使用只读根目录、临时 /tmp 和持久卷 site（挂在 /data）。构建会下载并校验用于中文分享图的 Noto 字体。默认绑定 127.0.0.1:3000。若调整 WEB_PORT，请同步修改 ORIGIN。用浏览器打开与 ORIGIN 完全一致的地址，默认是 http://localhost:3000。

直接运行时使用 Node.js 24.14+、`npm ci && npm run build`，然后 `npm start`。需要加载 .env 时用 `node --env-file=.env server/web.js`。PORT、HOST、DATA_DIR 默认分别为 3000、127.0.0.1、data。正式环境请勿设置 DEMO=1。开发命令会自动启用独立演示库与临时账户。

## 从旧版升级

导入器面向已运行过上一版 main（e4e3589）的 owq.sqlite。更早的库请先在副本上升级至该版本。迁移前停止旧站，备份整个数据目录、私有对象和密钥。保留原 Compose 项目名与 site 卷，核对卷实际内容。预留至少一份完整副本和重建索引、图像预览所需的额外空间。

```sh
docker compose build web
docker compose run --rm --no-deps web npm run migrate
docker compose up -d web
```

非 Docker 部署在同一个 DATA_DIR 下执行 `npm run migrate`。不要使用演示库。检测到旧库且导入未完成时正式服务会拒绝启动。导入只写空的 community.sqlite，保留原 ID、账户、公开及私有需求、成员、收藏、讨论、成果、来源、采纳、举报与附件。原预算按 USD 展示。旧的非开放状态统一为已结束。登录会话和历史通知不迁移。重新登录后检查私有成员、下载、搜索和公开分享页。

合规本地图片重建预览，旧对象只提供已有的安全 WebP 预览。超限、非图片或没有安全预览的旧附件请从备份取回。沿用原 GH_TOKEN_KEY 和 S3 配置。数据复制在事务中完成，重建预览中断后可重复执行导入命令。成功后拒绝再次导入。回退时停站，使用升级前的程序与备份，单独保留新库以便核对升级后的写入。

## 生产配置

- 在 HTTPS 反向代理后运行，ORIGIN 写完整外部源，不带尾斜杠。PROXY_HOPS 只设置为实际可信代理层数。代理应覆盖转发头并支持9 MiB 请求体，向上游发送 Content-Length。保留 X-OWQ、Cookie、X-Hub-Signature-256 和安全响应头。仅缓存静态资源，对公开 HTML 和分享图按响应头重新验证。不要缓存 API、邀请链接或记录 OAuth 参数、邀请令牌与 Cookie。
- 单实例使用本地支持文件锁的磁盘。SQLite 开启 WAL。备份时停止写入后复制完整目录，或使用 SQLite 在线备份接口。同步备份私有桶与密钥。定期在隔离目录还原并检查 `PRAGMA integrity_check` 和 `PRAGMA foreign_key_check`。隐藏和作者删除均保留底层记录与附件，需按实际隐私和留存要求管理备份。
- 每小时清理过期会话、授权状态、翻译与超过一天的发布重试键。监控 /health、数据卷空间、内存与请求错误率。/health 只表示进程可响应。

主站 3000 端口与账本端口都必须仅限内网或回环访问。主站的公网反向代理也必须拦截 /internal 及其子路径。以下为主站 Caddy 示例，替换域名并按实际网络调整上游。

```caddyfile
owq.example.org {
    @private path /internal /internal/*
    handle @private {
        respond 404
    }
    handle {
        reverse_proxy 127.0.0.1:3000
    }
}
```

从外网向主站 POST /internal/payment-changed 应收到代理层 404。内网端点仍校验 Bearer 密钥，并按来源 IP 每分钟限 120 次。主站关单时会向账本核对尚未同步的结算状态，账本不可用时不会跳过结算检查。

## 从社区分支 ab3e494、f15af4a 或 62163a8 升级

当前 community.sqlite 启动时自动补充缺失列和表（含私聊、关联截图、PR 历史、风控与结算）。先备份数据库，原有社区数据就地升级，无需重新导入。GitHub 授权在手机或弹窗受限时使用当前标签页，沿用同一个回调地址。客户端将待继续动作保存在 localStorage，带附件的授权会在浏览器 IndexedDB 暂存文件。授权返回时一次性取出并清除，过期记录在下次载入时清理。普通页面刷新仍需重选附件。

## 可选服务

| 配置 | 行为与边界 |
| --- | --- |
| GH_CLIENT、GH_SECRET | GitHub OAuth 回调填 `<ORIGIN>/api/github/callback`。支持直接登录或在设置关联。建议使用 GitHub App 并仅安装到所需仓库，授予元数据、Issues、Pull requests、Checks 和内容读取权限。Fork 还需要 GitHub 允许创建目标仓库及相应的写权限。仓库列表按授权范围分页。推荐单独配置 GH_TOKEN_KEY（`openssl rand -hex 32`），否则从 GH_SECRET 派生。密钥变化会影响既有令牌解密，需要重新授权。 |
| AI_KEY、AI_BASE、AI_MODEL、AI_DAILY_LIMIT | 默认使用 OpenAI v1 的 gpt-4o-mini，兼容 /chat/completions。无 Key 时关闭。按 UTC 日期限制全站调用尝试，默认每天 100 次。仅无标签公开需求自动补标签。公开需求及成果按需翻译，按原文和语言缓存 30 天。润色只发送主动提交的文字。请勿发送敏感信息。 |
| SMTP_URL、SMTP_FROM | 两项均配置才启用邮件，推荐 smtps://。用户可勾选新成果、回复、采纳和私聊通知。已配置渠道的旧账号保留原选项，新账号默认勾选四项。无 SMTP 仍有站内通知，也可独立配置 Webhook。 |
| Webhook | 用户在设置填写公网 HTTPS 地址，默认端口，支持公网 IPv4，不跟随重定向。发送 JSON 的 content 和 text 字段，仅含事件类型及需求或会话地址。站外通知使用有界内存队列，尽力投递，重启或投递失败可能丢失，站内记录独立保存。 |
| S3_BUCKET_URL、S3_REGION、S3_KEY、S3_SECRET | 可选私有桶 HTTPS 根地址，不带尾斜杠。授权 owq/ 前缀的读写，关闭公共访问。站点验权后代理下载，新截图处理后只存私有桶，站内保留摘要和元数据。S3_CLEANUP=yes 每小时尝试清理超过一天且未关联的暂存对象，需另授删除权限。 |

## 举报处理

```sh
docker compose exec web node server/moderate.js list
docker compose exec web node server/moderate.js hide 12
docker compose exec web node server/moderate.js restore 12
```

数字是举报编号。核实后隐藏对应需求或单条内容，恢复命令不会恢复作者自行删除的记录。命令只允许有服务器权限的管理员执行。直接部署时省略 docker compose exec web，并设置相同 DATA_DIR。

`dm-view 3` 只查看编号 3 的被举报私聊，`dm-hide 3` 与 `dm-restore 3` 隐藏或恢复。限制管理员访问并保护数据库和备份。私聊未端到端加密，正文、外链和截图不进入全文索引、分享页、AI 或外发通知。私聊草稿使用浏览器 localStorage，共用设备应在离开前清除未发送的敏感内容。移除私有成员会使双方的来源卡片失效，已发出的私聊正文不会撤回。

## 实时更新和存储

单个 web 进程维护 SSE 连接。反向代理对 /api/stream 禁用响应缓冲、缓存和压缩，确保读超时超过 15 秒心跳，支持 HTTP/2。连接不保存消息正文，断线重连时浏览器重新读取数据。不要水平扩展到多个相互独立的 web 进程。

Cloudflare R2 配置 R2_ENDPOINT（https://ACCOUNT_ID.r2.cloudflarestorage.com）、R2_BUCKET、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY，区域固定 auto。授权私有桶内 owq/ 前缀，避免设置公共域名。R2 优先于 S3，配置残缺时拒绝启动。未配置二者时用 SQLite。切换存储前先搬迁同键对象并抽查摘要。S3_CLEANUP 同样适用于 R2。

GitHub Webhook 指向站点 /hooks/github，类型 application/json，设置独立随机 GH_WEBHOOK_SECRET。订阅 pull_request、check_run、check_suite 和 push。签名验证后按摘要在七天内去重，后台使用贡献者授权重新读取 GitHub，重试失败后可手动同步。用户撤销授权后需重新关联。不要把 GitHub App 的凭据和 SHKeeper 凭据放进同一服务。

## 账本和资金边界

- 单独运行网页可不设置 PAY_MODE，此时关闭托管。开发命令强制 sandbox，生成临时共享密钥。Compose 也默认 sandbox，PAY_SECRET 至少 32 字符。只允许 sandbox 和 shkeeper-test。沙盒只记模拟流水。测试网模式要求 TESTNET_CONFIRMED=yes、SHK_URL、SHK_KEY、SHK_BASIC（用户名和密码以冒号分隔）、CALLBACK_BASE。只可连接经独立核实的隔离 ETH-USDT 测试链，程序不能自行证明上游链的真实性。切勿接入真实资金。
- 仅把支付服务 POST /callback 映射至独立 HTTPS 回调域。拒绝外网访问两侧 /internal/。主站通过 PAY_URL 查询账本。PAY_NOTIFY_URL 指向内部 web 源，回调或人工解冻后触发回读和 SSE。Compose 已配置内部地址。自托管时主站和账本使用不同系统账号、数据目录及环境变量，使用同一 PAY_MODE、PAY_SECRET。两侧均可用 /health 检查进程。
- 回调要求原始 JSON、X-Shkeeper-Timestamp（秒，时差不超过五分钟）及 X-Shkeeper-Signature（以 SHK_KEY 对时间戳、点号、原始字节串计算 HMAC SHA256 十六进制）。核验币种、地址、金额和交易唯一性。出款需要回查网关确认。确认服务器时钟和 SHKeeper 版本的签名及查单约定完全一致后再联调。
- 部分付款、超额或异常回调需查账，禁止修改 SQLite 强制放款。发送中先对账，不要手动重复支付。失败或超时只重试原决定。争议暂停后，管理员核实最后一条记录确为 dispute 且没有后续资金动作，才可运行 `docker compose exec payments node server/review.js 订单UUID 复核编号`。此操作仅恢复可结算状态。违规内容涉及未结订单时先处理托管再隐藏。
- 经人工复核确认恶意违约后，在 web 服务执行 `node server/moderate.js breach 需求ID 用户ID 复核编号`，撤销用 `clear-breach 需求ID 用户ID`。该操作只影响信用，不转账。信用算法和防刷排除条件见 /about 和 server/trust.js。信用明细按用户缓存，credit_version 变化后重算，包含跨进程审核和 GitHub 关联变动。测试网可从账户设置提前签名验证钱包。测试记录的信用仅供本环境参考。
- 升级时保持原账本卷和模式。旧 main 安装需先核对所有未完成订单，保留原加密密钥及独立账本备份。已用早期社区版导入且未保留订单映射的实例，不会自动合并两套业务数据，必须在旧环境结清并留档。
