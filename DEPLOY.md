# OwQ 部署步骤

适用于一台装了 Docker 的 Linux 服务器，前面用 Caddy 或 Nginx 做 HTTPS 反向代理。Cloudflare 部署见 [DEPLOY-cloudflare.md](DEPLOY-cloudflare.md)。

## 1. 准备

```sh
git clone https://github.com/chao571/owq.git
cd owq
cp .env.example .env
```

编辑 `.env`，至少填这些：

| 变量                                                                | 说明                                                                                                        |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ORIGIN`                                                            | 站点地址，如 `https://owq.example.com`，不带路径                                                            |
| `PUBLIC_URL`                                                        | 同上，用于站点地图和分享图                                                                                  |
| `ADMIN_NAME` / `ADMIN_PASSWORD`                                     | 首个管理员，密码至少 12 个字符                                                                              |
| `PROXY_HOPS`                                                        | 前面有几层反向代理就填几。只有 Caddy/Nginx 填 `1`；再套 Cloudflare 填 `2`。填错会让所有访客共用一个限流额度 |
| `R2_ENDPOINT` `R2_BUCKET` `R2_ACCESS_KEY_ID` `R2_SECRET_ACCESS_KEY` | 图片存储。生产不配置时不能上传新图片                                                                        |

三方登录（GitHub、Google、Linux DO）、邮件通知、云翻译都是可选项，按 `.env.example` 里的注释成对填写。

## 2. 启动

```sh
docker compose up -d --build
docker compose logs web | grep -E "已创建管理员|listening"
```

看到 `已创建管理员 你的用户名（ID 1）` 和 `OwQ listening on 3000` 就是启动成功。管理员只在第一次启动时创建，之后可以把 `.env` 里的 `ADMIN_PASSWORD` 删掉，再 `docker compose up -d`。

容器只监听本机 `127.0.0.1:3000`（端口由 `WEB_PORT` 改），需要反向代理对外提供 HTTPS。

## 3. 反向代理

Caddy 示例（自动申请证书）：

```
owq.example.com {
  request_body max_size 21MB
  reverse_proxy 127.0.0.1:3000 {
    flush_interval -1
  }
}
```

Nginx 需要 `client_max_body_size 21m;`，并对 `/api/stream` 和 `/api/posts/*/stream` 关闭缓冲（`proxy_buffering off;`），同时传递 `X-Forwarded-For`。

## 4. 登录管理员并设创始成员

1. 打开站点，用 `ADMIN_NAME` 和密码登录。头像菜单里会出现“管理后台”（`/admin`）。第一次进后台要用 Google Authenticator 等验证器扫码，之后管理员登录都要填 App 上的 6 位验证码。手机丢了用 `node server/moderate.js mfa-reset 用户ID`，或设置环境变量 `ADMIN_MFA_RESET=用户名` 后重启。
2. 新站没有可信成员，评审投票不生效。让几位创始成员先注册，然后在管理后台“用户”里搜索他们，点“设为创始成员”。管理员本人已经是可信成员。
3. 需要更多管理员时，在同一处点“设为管理员”。

命令行也能做同样的事：

```sh
docker compose exec web node server/moderate.js seed 用户ID          # 设为创始成员
docker compose exec web node server/moderate.js admin 用户ID         # 设为管理员
docker compose exec -e ADMIN_PASSWORD='至少12位的密码' web node server/moderate.js create-admin 新用户名
```

## 5. 备份与升级

数据都在 Docker 卷 `owq_site`（容器内 `/data`）。备份：

```sh
docker compose exec web node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/data/owq.sqlite').exec(\"vacuum into '/data/backup.sqlite'\")"
docker compose cp web:/data/backup.sqlite ./owq-$(date +%F).sqlite
```

升级：先备份，再

```sh
git pull
docker compose up -d --build
```

数据库结构在启动时自动补齐。

## 6. 检查清单

- `curl -s http://127.0.0.1:3000/health` 返回 `{"ok":true}`
- 浏览器访问 `https://你的域名/admin` 能看到管理后台
- 两个不同网络的访客注册，不会互相触发“请求过于频繁”（确认 `PROXY_HOPS` 正确）
- 上传一张图片能预览（确认 R2 配置）
