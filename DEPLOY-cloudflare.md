# 部署到 Cloudflare

整站跑在 Cloudflare 上，不需要自己的服务器：

- **静态文件**（页面、脚本、图标）由 Workers 静态资源直接发出，这和 Cloudflare Pages 是同一套托管。
- **网站后台**（同一份 Express 代码）跑在一个 Durable Object 里，数据库是它自带的 SQLite。
- **图片**存在 R2 桶里。

纯 Pages 项目不能自己定义 Durable Object，所以这里用的是「Worker + 静态资源」。在 Cloudflare 后台它显示在 Workers & Pages 里，可以绑定自己的域名，也可以连 GitHub 自动部署，用起来和 Pages 一样。

## 一次性准备

1. 注册 Cloudflare 账号。开通 R2 时 Cloudflare 会要求登记付款方式，免费额度内（10 GB 存储）不收费。
2. 在项目目录登录并创建图片桶：

   ```sh
   npm ci
   npx wrangler login
   npx wrangler r2 bucket create owq-files
   ```

3. 打开 `wrangler.toml`，把 `[vars]` 里的 `ORIGIN` 改成站点地址，并加上同样的 `PUBLIC_URL`：

   ```toml
   ORIGIN = "https://owq.example.com"
   PUBLIC_URL = "https://owq.example.com"
   ```

   还没有域名时，先部署一次，用 Cloudflare 给的 `https://owq.<你的子域>.workers.dev` 地址填进去，再部署一次。

4. 设置密钥（不会写进代码库）：

   ```sh
   npx wrangler secret put ADMIN_NAME
   npx wrangler secret put ADMIN_PASSWORD      # 至少 12 个字符
   npx wrangler secret put GH_TOKEN_KEY        # 64 位十六进制，可用 openssl rand -hex 32 生成
   ```

   三方登录（GitHub、Google、Linux DO）等可选项也用 `wrangler secret put` 按 `.env.example` 的名字成对设置。回调地址在 `ORIGIN` 下，和 [DEPLOY.md](DEPLOY.md) 里写的一样。

## 部署

```sh
npm run cf:deploy
```

它会构建前端、生成分享卡片图，再上传。第一次访问时会建表并创建管理员。

### 绑定域名

域名的 DNS 需要在 Cloudflare 上。后台打开 Workers & Pages → owq → Settings → Domains & Routes → Add → Custom domain，填入域名即可，证书自动签发。绑好后把 `ORIGIN` 和 `PUBLIC_URL` 改成这个域名，再部署一次。之后访问 workers.dev 地址会自动跳到这个域名。

### 管理员两步验证

管理后台必须用手机验证器（Google Authenticator 等）：

1. 用管理员账号登录，打开头像菜单里的“管理后台”。
2. 第一次会显示“设置两步验证”，点“生成二维码”，用验证器 App 扫码，再输入 App 上的 6 位数字。
3. 之后每次管理员登录时，在登录框的“验证码”一栏填 App 上的数字。已登录但还没输过验证码的设备，进后台前也会要求输入。
4. 换手机：后台“设置”里点“重新绑定验证器”。

手机丢了、进不了后台时，在 Workers & Pages → owq → Settings → Variables and Secrets 加一个密钥（或用命令行）：

```sh
npx wrangler secret put ADMIN_MFA_RESET   # 值填你的管理员用户名
```

保存后站点会重新部署，这个管理员的验证器就被清除，用用户名和密码登录后重新扫码即可。同一个值只生效一次；以后再丢手机，把值改成“用户名 加任意文字”（如 `admin 2`）再保存一次。用完可以删掉这个密钥。自建服务器版本用 `node server/moderate.js mfa-reset 用户ID`。

### 推送到 GitHub 后自动部署（可选）

Workers & Pages → owq → Settings → Builds → Connect，选这个仓库和 `main` 分支：

- Build command：`npm run cf:build`
- Deploy command：`npx wrangler deploy`

密钥仍在后台 Settings → Variables and Secrets 里设置。

## 本地试运行

```sh
npm run cf:dev
```

打开 http://localhost:8787 。数据存在 `.wrangler/` 目录，图片存在本地模拟的 R2 里。

## 与自建服务器版本的区别

- **图片**：服务器不再重新压缩。浏览器上传前会重画照片（保留方向、去掉位置等相机信息），服务器只检查格式和尺寸，并删掉剩余的元数据。帖子里显示原图，不另做缩略图。
- **分享卡片图**：每个帖子都用同一张站点卡片，不再按标题生成。
- **后台任务**：POST 请求和每 5 分钟的闹钟会触发结算与通知检查。闹钟还会检查持久化的下次维护时间，每小时执行一次过期数据清理、孤立对象清理和模型刷新，休眠唤醒不会重置周期。
- **邮件通知**：没有在 Cloudflare 上测试过，`SMTP_URL` 可能不可用。站内通知和 Webhook 正常。
- **搜索**：英文大小写照常不区分，全角字母不再自动转半角。
- **旧数据**：现有服务器上的数据不会自动搬过来，Cloudflare 上是一个新站。

## 免费额度

单个 Durable Object 承担全部后台请求。免费计划每天 10 万次请求，Durable Object 每天 13,000 GB·秒的运行时长，一直在线大约用掉 11,000，所以早期访问量都在免费额度内。超出后请求会被拒绝，不会自动扣费，除非升级到付费计划。

## 测试

`npm run test:durable` 让全部测试在模拟 Durable Object 数据库规则的环境里跑一遍（从旧社区数据库升级的那个测试除外，Cloudflare 版不涉及）。
