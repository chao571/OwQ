# 运行 OwQ

## 全新部署

```sh
cp .env.example .env
docker compose up -d --build
docker compose ps
curl -f http://localhost:3000/health
```

Compose 仅运行一个非 root 的 web 服务。容器使用只读根目录、临时 /tmp 和持久卷 site（挂在 /data）。构建会下载并校验用于中文分享图的 Noto 字体。默认绑定 127.0.0.1:3000。若调整 WEB_PORT，请同步修改 ORIGIN。用浏览器打开与 ORIGIN 完全一致的地址，默认是 http://localhost:3000。

直接运行时使用 Node.js 24.14+、`npm ci && npm run build`，然后 `npm start`。需要加载 .env 时用 `node --env-file=.env server/web.js`。PORT、HOST、DATA_DIR 默认分别为 3000、127.0.0.1、data。正式环境请勿设置 DEMO=1。开发命令会自动启用独立演示库与临时账户。

## 从旧版升级

导入器面向已运行过上一版 main（e4e3589）的 owq.sqlite。更早的库请先在副本上升级至该版本。迁移前停止旧站，备份整个数据目录、私有对象和密钥。保留原 Compose 项目名与 site 卷，核对卷实际内容。预留至少一份完整副本和重建索引、图像预览所需的额外空间。

```sh
docker compose build web
docker compose run --rm --no-deps web npm run migrate
docker compose up -d web
```

非 Docker 部署在同一个 DATA_DIR 下执行 `npm run migrate`。不要使用演示库。检测到旧库且导入未完成时正式服务会拒绝启动。导入只写空的 community.sqlite，保留原 ID、账户、公开及私有需求、成员、收藏、讨论、成果、来源、采纳、举报与附件。原预算按 USD 展示。旧的非开放状态统一为已结束。登录会话和历史通知不迁移。重新登录后检查私有成员、下载、搜索和公开分享页。

本地文件会重新计算摘要并生成预览。对象存储沿用旧键和已有缩略图，缺少预览的旧对象仍可下载。沿用原 GH_TOKEN_KEY 和 S3 配置。数据复制在事务中完成，重建预览中断后可重复执行导入命令。成功后拒绝再次导入。回退时停站，使用升级前的程序与备份，单独保留新库以便核对升级后的写入。

## 生产配置

- 在 HTTPS 反向代理后运行，ORIGIN 写完整外部源，不带尾斜杠。PROXY_HOPS 只设置为实际可信代理层数。代理应覆盖转发头并支持至少 26 MiB 请求体，向上游发送 Content-Length。保留 X-OWQ、Cookie、Range、Sec-Fetch-Dest 和安全响应头。仅缓存静态资源，对公开 HTML 和分享图按响应头重新验证。不要缓存 API、邀请链接或记录 OAuth 参数、邀请令牌与 Cookie。
- 单实例使用本地支持文件锁的磁盘。SQLite 开启 WAL。备份时停止写入后复制完整目录，或使用 SQLite 在线备份接口。同步备份私有桶与密钥。定期在隔离目录还原并检查 `PRAGMA integrity_check` 和 `PRAGMA foreign_key_check`。隐藏和作者删除均保留底层记录与附件，需按实际隐私和留存要求管理备份。
- 每小时清理过期会话、授权状态、翻译与超过一天的发布重试键。监控 /health、数据卷空间、内存与请求错误率。/health 只表示进程可响应。

## 从 f15af4a 升级

当前 community.sqlite 启动时自动为 oauth 表补充 returnTo 列，无需重新导入。GitHub 授权在手机或弹窗受限时使用当前标签页，沿用同一个回调地址。客户端将待继续动作保存在 localStorage，带附件的授权会在浏览器 IndexedDB 暂存文件。授权返回时一次性取出并清除，过期记录在下次载入时清理。普通页面刷新仍需重选附件。

## 可选服务

| 配置 | 行为与边界 |
| --- | --- |
| GH_CLIENT、GH_SECRET | GitHub OAuth 回调填 `<ORIGIN>/api/github/callback`。支持直接登录或在设置关联。只读取授权范围内的仓库、本人 PR 及提交时的检查快照。推荐单独配置 GH_TOKEN_KEY（`openssl rand -hex 32`），否则从 GH_SECRET 派生。密钥变化会影响既有令牌解密，需要重新授权。 |
| AI_KEY、AI_BASE、AI_MODEL、AI_DAILY_LIMIT | 默认使用 OpenAI v1 的 gpt-4o-mini，兼容 /chat/completions。无 Key 时关闭。按 UTC 日期限制全站调用尝试，默认每天 100 次。仅无标签公开需求自动补标签。公开需求及成果按需翻译，按原文和语言缓存 30 天。润色只发送主动提交的文字。请勿发送敏感信息。 |
| SMTP_URL、SMTP_FROM | 两项均配置才启用邮件，推荐 smtps://。用户可勾选新成果、回复和采纳通知。无 SMTP 仍有站内通知，也可独立配置 Webhook。 |
| Webhook | 用户在设置填写公网 HTTPS 地址，默认端口，支持公网 IPv4，不跟随重定向。发送 JSON 的 content 和 text 字段，仅含事件类型及需求地址。站外通知使用有界内存队列，尽力投递，重启或投递失败可能丢失，站内记录独立保存。 |
| S3_BUCKET_URL、S3_REGION、S3_KEY、S3_SECRET | 可选私有桶 HTTPS 根地址，不带尾斜杠。授权 owq/ 前缀的读写，关闭公共访问。站点验权后代理下载，预览图仍存 SQLite。S3_CLEANUP=yes 每小时尝试清理超过一天且未关联的暂存对象，需另授删除权限。 |

## 举报处理

```sh
docker compose exec web node server/moderate.js list
docker compose exec web node server/moderate.js hide 12
docker compose exec web node server/moderate.js restore 12
```

数字是举报编号。核实后隐藏对应需求或单条内容，恢复命令不会恢复作者自行删除的记录。命令只允许有服务器权限的管理员执行。直接部署时省略 docker compose exec web，并设置相同 DATA_DIR。
