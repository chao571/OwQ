# 测试与运维手册

## 主站和隐私

SQLite 启用 WAL、外键和写锁等待。每个服务运行一个实例，使用本地持久卷。主站的 users、sessions、posts、members、saves、events、files 和 meta 记录账号、会话、需求、访问控制、收藏、贡献、附件以及辅助缓存。附件通过权限检查后强制下载。应用不执行用户代码，也不拉取任意附件 URL。

会话令牌取自 24 字节随机数，数据库仅保存摘要。密码用随机盐和 scrypt 派生。Cookie 有效期 14 天，HttpOnly、SameSite=Lax。HTTPS 来源启用 Secure 和 __Host- 前缀。写操作要求同源 JSON 与 X-OWQ 请求头，启用 Helmet、IP 限流及参数化查询。OAuth 回调单独验证一次性 state。管理员需限制反向代理访问路径，避免信任用户伪造的转发地址。

备份时先暂停写入和结算，分别对两个库执行 SQLite 在线备份或停服后保存两个完整数据卷，包含 WAL。另行加密保管配置和令牌加密密钥。恢复后先与 SHKeeper 逐笔对账，再开放结算，防止旧快照造成重复付款。当前适合单机小规模测试，尚无横向扩容、邮件找回、文件病毒扫描、自动删除或多级申诉系统。邀请前请确认准确用户名。

## GitHub App

1. 创建 GitHub App，将回调地址设为 `{ORIGIN}/api/github/callback`。配置 `GH_CLIENT`（Client ID）、`GH_SECRET` 和独立的 `GH_TOKEN_KEY`（openssl rand -hex 32）。`GH_INSTALL` 填该 App 的 HTTPS 安装链接，通常为 `https://github.com/apps/APP-SLUG/installations/new`。
2. 仅安装到需要授权的仓库。基础功能按需启用 Metadata、Contents、Pull requests 和 Checks 读取权限。Fork 视 GitHub 的 API 授权与组织策略而定，需按 [创建 Fork 的权限要求](https://docs.github.com/en/rest/repos/forks#create-a-fork) 单独授权。拒绝时可继续使用普通链接。不要给无关仓库额外权限。
3. 用户通过头像菜单进入账户设置，选择仓库后关联 GitHub。GitHub App 用户访问令牌经 AES-256-GCM 加密存储。过期后重新授权。解除关联删除本地令牌，彻底撤销还需在 GitHub 取消授权。
4. 发布时在附件区输入 owner/repo。只能把私有仓库绑定到私有需求，受邀者可见仓库名和提交快照。仓库访问、Fork 和查询仍受各自 GitHub 账号权限约束。
5. 提交本人 PR 编号。服务端检查目标仓库 ID 和作者，记录 head SHA、PR 生命周期及最近一次同步的 Checks 快照。单次最多读取 100 条检查，无法确定时显示 unknown。此处不运行 CI，不涵盖旧版 commit statuses、分支保护或合并操作。

6. 在 GitHub App 配置 JSON Webhook，地址为 `{ORIGIN}/hooks/github`。用随机生成的独立 `GH_WEBHOOK_SECRET` 对应 GitHub Secret，订阅 pull_request、check_run、check_suite 和可选的 push。代理保留原始请求体及 GitHub 签名头，最大 2 MiB。服务校验 HMAC-SHA256，按载荷摘要去重七天，通过仓库 ID 和 PR 编号或 SHA 匹配，再用提交者令牌重新读取 GitHub。未授权、令牌过期或重试耗尽时，重新授权并在成果上手动同步。

## 升级、账号与审核

升级前暂停写入，备份主库、账本、附件和密钥。先在旧版核对并完成待处理结算，再启动新版本。启动事务补充字段并建立 recognition、reports、flags、work、insights、deliveries 等表。旧采纳迁移到 recognition，历史关闭状态保留。付费需求的 posts.accepted 仅标记唯一悬赏归属，旧需求默认正文为条件。回滚须恢复成套备份，不能直接用旧程序处理新库。

账户设置支持退出其他会话和修改密码。私有成员可由发布者移除，未结清的担保贡献者保留访问权限。私有文件在下载前和返回前都检查权限。外部平台的成员权限仍须独立维护。举报入口在需求和讨论旁的旗标。运维通过主站容器本地处理，以下 ID 指举报编号。

```sh
docker compose exec web node server/moderate.js list
docker compose exec web node server/moderate.js dismiss ID
docker compose exec web node server/moderate.js redact ID
docker compose exec web node server/moderate.js restore ID
```

list 包含受限举报与风险信号，请勿公开。dismiss 结束复核，redact 隐藏并保留可恢复记录，restore 恢复。未处理完的悬赏须先人工核对，必要时暂停结算。审核命令不转移资金。公开分享平台可能已经缓存历史卡片，站内隐藏不会立即清除第三方缓存。

## 三层自动化

- 本地搜索将关键词按空格拆分，匹配标题、正文、仓库、标签和成果。热度按不同讨论者与提交者去重。匹配比较近期协作标签。相同用户重复提交相同内容会被拒绝，跨帖重复、短时集中提交、同名需求和双向授奖会被标记。公开认可者去重，排除标记成果。规则只能降低刷量风险，不能识别所有关联账号。公开担保资金为测试订单美元面额，直付和私有订单不纳入统计，争议仅按订单计数。没有综合信用分或参与门槛。
- 设置 `DECISION_BASE`、`DECISION_MODEL`、`DECISION_KEY` 可连接低成本模型或兼容网关。发帖和提交会触发分类，比较最近公开标题，提供关联、疑似重复和风险提示。模型仅在未填标签时自动补全。期望格式为 `{"tags":["Design"],"related":null,"duplicate":false,"risk":"low"}`，风险也可返回 review。每日尝试默认 300 次，可修改 `DECISION_DAILY_LIMIT`。
- `AI_KEY` 启用通用模型，`AI_BASE` 默认 https://api.openai.com/v1，`AI_MODEL` 默认 gpt-4.1-mini。每五条讨论、每三份贡献和发起争议分别触发摘要、分析与证据梳理。登录成员打开另一界面语言的公开需求时按需排队翻译。仍可手动获取辅助意见。通用层每日尝试默认 100 次，修改 `AI_DAILY_LIMIT` 可调整。

两个接口均使用 OpenAI 兼容 chat/completions，基础 URL 含 /v1 且无尾斜杠。按 UTC 日限制调用次数，不是金额硬上限，另在供应商控制台限制支出。按输入摘要缓存和合并同类事件，单进程消费 SQLite 队列，失败最多重试三次，GitHub 优先。仅发送公开文本片段，不读取私有内容、附件或钱包。公开正文可能包含用户自行填写的信息，启用前需告知用途和处理方。AI 不具备支付、删除或处罚权限。

## 存储与索引

默认附件存 SQLite。配置私有桶的完整 HTTPS `S3_BUCKET_URL`、`S3_REGION`、`S3_KEY` 和 `S3_SECRET` 后，新原件由服务器以 SigV4 写入 owq/ 随机对象键。只授予该前缀的读写权限，禁用公开访问。已存对象不会自动迁移，须保留桶及配置，定期核对孤立对象。图片预览仅对公开成果的 JPEG、PNG、WebP 尝试生成，限制 1200 万像素，转为去元数据的 WebP。单个原件仍以 2 MiB 为限，大项目使用外部 HTTPS 或 GitHub。

配置 ORIGIN 为对外主站地址。站点地图 `/sitemap.xml` 最多收录 25000 个对象的中英文版本。公开页面与分享卡默认使用 ORIGIN，本地开发时可独立指定 PUBLIC_URL。当前不包含自动提交搜索引擎或真实收录保证。

## SHKeeper 测试网

以 [SHKeeper API 文档](https://github.com/vsys-host/shkeeper.io#api) 和 [签名说明](https://github.com/vsys-host/shkeeper-docs/blob/main/docs/getting-started/webhook_verification.md) 为准。该项目为独立服务，OwQ 镜像中没有区块链节点、私钥或 SHKeeper 实例。

**仅可使用隔离的测试网络和无价值测试资产。** 代码仅接受 sandbox 与 shkeeper-test。确认标志无法证明对端的实际链别，误接真实钱包依然会产生真实转账。上线前须单独核验链、代币合约、节点、密钥隔离、额度、人工复核、对账和适用辖区的托管、许可、身份验证、反洗钱、制裁、税务与隐私义务。

1. 独立部署支持带签名回调及按 external_id 查询付款状态的 SHKeeper。启用仅供测试的 ETH-USDT，关闭额外费用及汇差容忍，准备出账所需测试 gas。必须启用成功付款回调。确认实例不会触及主网。
2. 设 `PAY_MODE=shkeeper-test`、`TESTNET_CONFIRMED=yes`，`ORIGIN` 为测试站 HTTPS 地址。设置 HTTPS 的 `SHK_URL`（实例根地址）和 `CALLBACK_BASE`（回调域名根地址），均无尾斜杠。仅支付服务接收 `SHK_KEY`（API Key）及 `SHK_BASIC`（专用测试账号的 username:password，服务自行编码）。网关必须原样保留回调体和签名头。不同环境分别使用独立数据卷和密钥，避免在订单未结清时切换模式。
3. 付款者与贡献者分别连接测试钱包，用 personal_sign 签署 5 分钟内有效的站点、账号和随机挑战，服务核验恢复地址。发布时冻结退款地址，提交时冻结贡献者收款地址。可选择与实际入金来源不同的退款钱包，之后更换地址只影响新记录。
4. 创建订单时用固定 UUID 调用 payment_request。悬赏以美元整数输入，账本存储美分，支付按 SHKeeper 报价的 ETH-USDT 数量，最多六位有效小数。用测试代币精确入金，核验账本 funded 后，先采纳，再单独指定获奖者，或取消退款。部分入金不会触发结算，异常金额和迟到资金需人工核对。
5. 支付服务对时间戳、点号与原始请求体计算 HMAC-SHA256，常量时间比对，容许时差 300 秒。入账验证订单、币种、地址、金额与交易 ID。重复回调幂等返回 202。出账调用 payout，成功回调后再按 external_id 查询 payout/status 核对地址、金额、币种与交易哈希。

### 订单状态及恢复

| 状态 | 操作 |
| --- | --- |
| creating / waiting / partial | 创建发票、等待或部分到账。部分到账需补足或人工对账。未付款取消进入 cancelled。 |
| funded | 精确到账，允许付款者指定已采纳成果获奖或取消退款。已提交的贡献者或付款者可发起争议。 |
| held / review 事件 | 冻结争议或标记异常，禁止自动再次转账。 |
| sending | 已记录出账意图，可能尚未得到 SHKeeper 的确认。查原始订单和 out-加订单号对应的付款状态。 |
| paid / refunded | 已确认支付或退款，模拟环境只写模拟交易编号。 |

主站用条件更新固定唯一决策，独立支付库用 orders、receipts、entries 存储状态、唯一入账交易号和流水。先持久化出账意图再调用网关。网络故障后可在详情恢复同一决策，支付服务不会再次发出已登记的转账。请求被网关拒绝、宕机发生在登记与发送之间、回调丢失等情况可能停在 sending。此时必须人工对账，不得直接清除状态或向同一地址重新汇款。应监控长时间未终结的订单与异常流水。

人工核实争议且双方同意恢复后，支付服务运维人员可执行以下命令。参数为订单 UUID 和不含个人信息的复核工单号。

```sh
docker compose exec payments node server/review.js ORDER_UUID CASE_NUMBER
```

该操作只将最后事件为用户争议且没有后续入账或结算决策的订单恢复为 funded，写入复核记录。不会直接转账。异常金额、迟到入金和其他状态无法执行此操作。测试环境没有自动裁决机制。
