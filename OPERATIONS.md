# 测试与运维手册

## 主站和隐私

SQLite 启用 WAL、外键和写锁等待。每个服务运行一个实例，使用本地持久卷。主站的 users、sessions、posts、members、saves、events、files 和 meta 记录账号、会话、需求、访问控制、收藏、贡献、附件以及辅助缓存。附件通过权限检查后强制下载。应用不执行用户代码，也不拉取任意附件 URL。

会话令牌取自 24 字节随机数，数据库仅保存摘要。密码用随机盐和 scrypt 派生。Cookie 有效期 14 天，HttpOnly、SameSite=Lax。HTTPS 来源启用 Secure 和 __Host- 前缀。写操作要求同源 JSON 与 X-OWQ 请求头，启用 Helmet、IP 限流及参数化查询。OAuth 回调单独验证一次性 state。管理员需限制反向代理访问路径，避免信任用户伪造的转发地址。

备份时先暂停写入和结算，分别对两个库执行 SQLite 在线备份或停服后保存两个完整数据卷，包含 WAL。另行加密保管配置和令牌加密密钥。恢复后先与 SHKeeper 逐笔对账，再开放结算，防止旧快照造成重复付款。当前适合单机小规模测试，尚无横向扩容、邮件找回、文件病毒扫描、自动删除、完整举报处置或私有成员撤销界面。邀请前请确认准确用户名。

## GitHub App

1. 创建 GitHub App，将回调地址设为 `{ORIGIN}/api/github/callback`。配置 `GH_CLIENT`（Client ID）、`GH_SECRET` 和独立的 `GH_TOKEN_KEY`（openssl rand -hex 32）。`GH_INSTALL` 填该 App 的 HTTPS 安装链接，通常为 `https://github.com/apps/APP-SLUG/installations/new`。
2. 仅安装到需要授权的仓库。基础功能按需启用 Metadata、Contents、Pull requests 和 Checks 读取权限。Fork 视 GitHub 的 API 授权与组织策略而定，需按 [创建 Fork 的权限要求](https://docs.github.com/en/rest/repos/forks#create-a-fork) 单独授权。拒绝时可继续使用普通链接。不要给无关仓库额外权限。
3. 用户通过头像菜单进入账户设置，选择仓库后关联 GitHub。GitHub App 用户访问令牌经 AES-256-GCM 加密存储。过期后重新授权。解除关联删除本地令牌，彻底撤销还需在 GitHub 取消授权。
4. 发布时在附件区输入 owner/repo。只能把私有仓库绑定到私有需求，受邀者可见仓库名和提交快照。仓库访问、Fork 和查询仍受各自 GitHub 账号权限约束。
5. 提交本人 PR 编号。服务端检查目标仓库 ID 和作者，记录 head SHA、PR 生命周期及最近一次手动同步的 Checks 快照。单次最多读取 100 条检查，无法确定时显示 unknown。此处不运行 CI，不涵盖旧版 commit statuses、分支保护、合并操作或后台 webhook。

## AI 和自治

配置 `AI_KEY` 可启用公开需求助手。默认调用 OpenAI 的 gpt-4.1-mini。设置 `AI_BASE`（含 /v1，无尾斜杠）和 `AI_MODEL` 可以切换到可信的兼容服务。每次由成员主动触发。仅发送标题、截取后的公开正文，审查时另附最近 8 份提交的文本片段。模型不读取私有需求、文件和钱包，也不具备执行工具的权限。内容中的外部链接或个人信息仍可能随公开正文发送，请事先告知成员。

每个用户的未缓存调用间隔至少 15 秒，按 UTC 日累计的全站尝试上限由 `AI_DAILY_LIMIT` 设置。结果按内容、操作和目标语言缓存。模型输出仅为参考，分类与社区风险提示不会直接封禁用户或变更支付状态。匹配使用本地标签。默认关闭远程 AI 时，全部核心协作流程仍然可用。

## SHKeeper 测试网

以 [SHKeeper API 文档](https://github.com/vsys-host/shkeeper.io#api) 和 [签名说明](https://github.com/vsys-host/shkeeper-docs/blob/main/docs/getting-started/webhook_verification.md) 为准。该项目为独立服务，OWQ 镜像中没有区块链节点、私钥或 SHKeeper 实例。

**仅可使用隔离的测试网络和无价值测试资产。** 代码仅接受 sandbox 与 shkeeper-test。确认标志无法证明对端的实际链别，误接真实钱包依然会产生真实转账。上线前须单独核验链、代币合约、节点、密钥隔离、额度、人工复核、对账和适用辖区的托管、许可、身份验证、反洗钱、制裁、税务与隐私义务。

1. 独立部署支持带签名回调及按 external_id 查询付款状态的 SHKeeper。启用仅供测试的 ETH-USDT，关闭额外费用及汇差容忍，准备出账所需测试 gas。必须启用成功付款回调。确认实例不会触及主网。
2. 设 `PAY_MODE=shkeeper-test`、`TESTNET_CONFIRMED=yes`，`ORIGIN` 为测试站 HTTPS 地址。设置 HTTPS 的 `SHK_URL`（实例根地址）和 `CALLBACK_BASE`（回调域名根地址），均无尾斜杠。仅支付服务接收 `SHK_KEY`（API Key）及 `SHK_BASIC`（专用测试账号的 username:password，服务自行编码）。网关必须原样保留回调体和签名头。不同环境分别使用独立数据卷和密钥，避免在订单未结清时切换模式。
3. 付款者与贡献者分别连接测试钱包，用 personal_sign 签署 5 分钟内有效的站点、账号和随机挑战，服务核验恢复地址。发布时冻结退款地址，提交时冻结贡献者收款地址。可选择与实际入金来源不同的退款钱包，之后更换地址只影响新记录。
4. 创建订单时用固定 UUID 调用 payment_request。悬赏以美元整数输入，账本存储美分，支付按 SHKeeper 报价的 ETH-USDT 数量，最多六位有效小数。用测试代币精确入金，核验账本 funded 后再采纳或取消。部分入金不会触发结算，异常金额和迟到资金需人工核对。
5. 支付服务对时间戳、点号与原始请求体计算 HMAC-SHA256，常量时间比对，容许时差 300 秒。入账验证订单、币种、地址、金额与交易 ID。重复回调幂等返回 202。出账调用 payout，成功回调后再按 external_id 查询 payout/status 核对地址、金额、币种与交易哈希。

### 订单状态及恢复

| 状态 | 操作 |
| --- | --- |
| creating / waiting / partial | 创建发票、等待或部分到账。部分到账需补足或人工对账。未付款取消进入 cancelled。 |
| funded | 精确到账，允许付款者采纳或退款。已提交的贡献者或付款者可发起争议。 |
| held / review 事件 | 冻结争议或标记异常，禁止自动再次转账。 |
| sending | 已记录出账意图，可能尚未得到 SHKeeper 的确认。查原始订单和 out-加订单号对应的付款状态。 |
| paid / refunded | 已确认支付或退款，模拟环境只写模拟交易编号。 |

主站用条件更新固定唯一决策，独立支付库用 orders、receipts、entries 存储状态、唯一入账交易号和流水。先持久化出账意图再调用网关。网络故障后可在详情恢复同一决策，支付服务不会再次发出已登记的转账。请求被网关拒绝、宕机发生在登记与发送之间、回调丢失等情况可能停在 sending。此时必须人工对账，不得直接清除状态或向同一地址重新汇款。应监控长时间未终结的订单与异常流水。

人工核实争议且双方同意恢复后，支付服务运维人员可执行以下命令。参数为订单 UUID 和不含个人信息的复核工单号。

```sh
docker compose exec payments node server/review.js ORDER_UUID CASE_NUMBER
```

该操作只将最后事件为用户争议且没有后续入账或结算决策的订单恢复为 funded，写入复核记录。不会直接转账。异常金额、迟到入金和其他状态无法执行此操作。测试环境没有自动裁决机制。
