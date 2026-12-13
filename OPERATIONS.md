# 测试与运维手册

## 主站和隐私

SQLite 启用 WAL、外键和写锁等待。每个服务运行一个实例，使用本地持久卷。主站的 users、sessions、posts、members、saves、events、files 和 meta 记录账号、会话、需求、访问控制、收藏、贡献、附件以及辅助缓存。附件通过权限检查后强制下载。应用不执行用户代码，也不拉取任意附件 URL。

会话令牌取自 24 字节随机数，数据库仅保存摘要。密码用随机盐和 scrypt 派生。Cookie 有效期 14 天，HttpOnly、SameSite=Lax。HTTPS 来源启用 Secure 和 __Host- 前缀。写操作要求同源 JSON 或指定上传接口的 multipart，均要求 X-OWQ 请求头，启用 Helmet、IP 限流及参数化查询。OAuth 回调单独验证一次性 state。管理员需限制反向代理访问路径，避免信任用户伪造的转发地址。

备份时先暂停写入和结算，分别对两个库执行 SQLite 在线备份或停服后保存两个完整数据卷，包含 WAL。另行加密保管配置和令牌加密密钥。恢复后先与 SHKeeper 逐笔对账，再开放结算，防止旧快照造成重复付款。当前适合单机小规模测试，可用一次性恢复码找回账号，支持单次人工申诉。尚无横向扩容、邮件找回、文件病毒扫描或多级申诉系统。邀请前请确认准确用户名。

## GitHub App

1. 创建 GitHub App，将回调地址设为 `{ORIGIN}/api/github/callback`。配置 `GH_CLIENT`（Client ID）、`GH_SECRET` 和独立的 `GH_TOKEN_KEY`（openssl rand -hex 32）。`GH_INSTALL` 填该 App 的 HTTPS 安装链接，通常为 `https://github.com/apps/APP-SLUG/installations/new`。
2. 仅安装到需要授权的仓库。基础功能按需启用 Metadata、Contents、Issues、Pull requests 和 Checks 读取权限。Fork 视 GitHub 的 API 授权与组织策略而定，需按 [创建 Fork 的权限要求](https://docs.github.com/en/rest/repos/forks#create-a-fork) 单独授权。拒绝时可继续使用普通链接。不要给无关仓库额外权限。
3. 访客可用 GitHub 直接登录，密码用户请先登录再从账户设置关联 GitHub。GitHub App 用户访问令牌经 AES-256-GCM 加密存储。过期后重新授权。解除关联删除本地令牌，彻底撤销还需在 GitHub 取消授权。
4. 发布时从 GitHub 菜单搜索仓库、手填 owner/repo 或粘贴 Issue URL。只能把私有仓库绑定到私有需求，受邀者可见仓库名和提交快照。仓库访问、Fork 和查询仍受各自 GitHub 账号权限约束。
5. 选择本人开放 PR 或粘贴链接。服务端检查目标仓库 ID 和作者，记录 head SHA、PR 生命周期及最近一次同步的 Checks 快照。单次最多读取 100 条检查，无法确定时显示 unknown。此处不运行 CI，不涵盖旧版 commit statuses、分支保护或合并操作。

6. 在 GitHub App 配置 JSON Webhook，地址为 `{ORIGIN}/hooks/github`。用随机生成的独立 `GH_WEBHOOK_SECRET` 对应 GitHub Secret，订阅 pull_request、check_run、check_suite 和可选的 push。代理保留原始请求体及 GitHub 签名头，最大 2 MiB。服务校验 HMAC-SHA256，按载荷摘要去重七天，通过仓库 ID 和 PR 编号或 SHA 匹配，再用提交者令牌重新读取 GitHub。未授权、令牌过期或重试耗尽时，重新授权并在成果上手动同步。

## 实时同步、上传和可选站外提醒

反向代理对 `/api/stream` 和 `/api/posts/:id/stream` 禁用缓冲、转换和缓存，读取超时建议至少 60 秒。心跳间隔 15 秒，单进程上限 1000 个连接，每 IP 最多 20 个。SSE 仅通知失效，客户端重新读取受权限控制的详情。只对正在查看的测试订单批量核对状态。上传路由代理体积限制设为 26 MiB，应用同时解析最多 4 个上传，仍需在代理配置慢请求超时、连接和存储配额。

可选邮件只向 **web 进程** 注入 `SMTP_URL`（建议 smtps）和 `SMTP_FROM`。Compose 使用本地 `compose.override.yaml` 增补以下环境变量，勿提交密钥。未配置或未安装可选 nodemailer 时仅停用邮件。建议使用受限发信账号和发信配额。

```yaml
services:
  web:
    environment:
      - SMTP_URL
      - SMTP_FROM
```

外发 Webhook 只允许公网 HTTPS 默认端口，保存和发送前均解析 DNS，拒绝非公网结果，建连固定已验证地址且不跟随跳转。部署还应在网络层限制出口。邮箱和 Webhook 地址仅本人可读，备份需加密。外发队列最多等待 150 项，并发 3 项，重启、超时或拥塞可能丢失站外提醒，站内记录为准。代理不要记录 OAuth 参数、邀请路径、通知地址、请求体或会话信息。邀请链接仅保存哈希。手机授权返回时从同一标签页读取一次性草稿，附件临时存于 IndexedDB，10 分钟后失效并在后续访问清理。

## 升级、账号与审核

主库升级还会补充通知设置、编辑时间、引用关系以及 `invitations`、`mentions`、`github_flow` 和 `revisions` 表。既有帖子、旧版成果字段、原附件与支付库保留。演示种子只在新演示库写入，可指定新的 `DATA_DIR` 体验，勿覆盖现存演示库。


升级前暂停写入，备份主库、账本、附件和密钥。先在旧版核对并完成待处理结算，再启动新版本。启动事务补充字段并建立 recognition、reports、flags、work、insights、deliveries 等表。旧采纳迁移到 recognition，历史关闭状态保留。付费需求的 posts.accepted 保留首个获奖事件，完整分配见 awards，旧需求默认正文为条件。回滚须恢复成套备份，不能直接用旧程序处理新库。

账户设置支持退出其他会话和修改密码。恢复码和申诉走 [API](API.md)。私有成员可由发布者移除，未结清的担保贡献者保留访问权限。私有文件在下载前和返回前都检查权限。外部平台的成员权限仍须独立维护。举报入口在需求和讨论旁的旗标。运维通过主站容器本地处理，以下 ID 指举报编号。

```sh
docker compose exec web node server/moderate.js list
docker compose exec web node server/moderate.js dismiss ID
docker compose exec web node server/moderate.js redact ID
docker compose exec web node server/moderate.js restore ID
docker compose exec web node server/moderate.js uphold ID
```

list 包含受限举报、申诉与风险信号，请勿公开。dismiss 结束复核，redact 隐藏并保留可恢复记录，restore 恢复内容并处理待审申诉，uphold 维持隐藏决定，均用原举报编号。未处理完的悬赏须先人工核对，必要时暂停结算。审核命令不转移资金。公开分享平台可能已经缓存历史卡片，站内隐藏不会立即清除第三方缓存。

### 第三轮迁移

主站和支付服务配套升级。先暂停流量，确认旧库没有等待执行的决策，完成一致备份，再启动支付服务和主站。不要混用新旧镜像。支付内网请求还会校验 `X-OwQ-Mode`，两端的 PAY_MODE 和 PAY_SECRET 必须一致。默认用 sandbox。部署前在备份副本验证 `PRAGMA integrity_check` 为 ok，`PRAGMA foreign_key_check` 无结果。迁移后再运行一次，核对采纳数、金额、附件下载及私有权限。回滚同时恢复两个数据库、旧版镜像、对象存储和密钥，先核对可能发生的出款。

- 使用带 FTS5 trigram 的 Node.js 24 SQLite。首次启动自动补列、建索引，从历史采纳和父版本补齐 awards、sources，保存已有 PR 快照。建全文索引时会额外占用空间和写锁，按库大小预留时间。索引中包含非公开文本，数据库、备份与检索权限同等敏感。服务只在权限过滤后返回结果。依赖 fold 函数的触发器由服务注册，避免用外部 SQLite 客户端直接改内容。
- 账本补充 receipts.units 及 payouts。原出款沿用旧 external_id，历史发送记录按已开始对待。旧入金没有逐笔金额时，须由签名回调补齐，否则无法确认的余额转人工复核。已有附件不自动迁移或补摘要。
- 单实例运行。生产测试站请不要设置 DEMO。演示页面使用独立主库，仍建议为整个演示栈使用独立 DATA_DIR、私有桶和凭据。应用只在沙盒或明确确认的隔离测试链运行。禁止用真实资产测试。

## 本地规则与自动化

搜索和推荐由本地规则执行，详情见 [接口说明](API.md)。发帖时用最近 300 条可见公开标题的二元字符重合与标签选出关联需求。风险信号包括相近标题、短时密集活动、重复提交、共用大附件、重复 PR、相同收款钱包、集中和相互采纳。风控信号有误报可能，只影响部分统计和复核，不会自动处罚、授奖、删除或转账。

未设置密钥时不调用模型。用户主动点「润色需求」时会将未发布的正文发送给模型，私有模式隐藏该入口，勿粘贴敏感内容。后台仅将可见公开需求及近期讨论、成果正文片段、候选标题送给配置的处理方，发送前需告知用户。公开文字可能含用户自行填写的信息。不会读取附件内容或单独发送钱包、私有需求、knowledge 字段。模型结果仅作为整理建议，缺标签时可自动补充。

### Cloudflare Clef 原生决策

参阅 [Cloudflare 模型与请求格式](https://developers.cloudflare.com/ai/models/@cf/cloudflare/clef-flash/) 和 [决策模型说明](https://developers.cloudflare.com/workers-ai/concepts/decision-models/)。使用专用 Workers AI 令牌和 32 位十六进制账号 ID。以下为配置模板，手动替换尖括号内容。

```ini
DECISION_PROVIDER=clef
CF_ACCOUNT_ID=<account_id>
DECISION_KEY=<workers_ai_token>
DECISION_MODEL=clef-flash
DECISION_DAILY_LIMIT=300
```

支持 clef 和 clef-flash，默认 clef-flash。直接 POST 到 Cloudflare 的 `/client/v4/accounts/{account}/ai/run/@cf/cloudflare/{model}`，使用 model、state、questions 和 result.answers。用 noul 评估垃圾和重复概率，用 choice 选主题与候选。主题置信度至少 0.70 才补标签，关联阈值 0.75，风险和重复复核阈值分别为 0.80、0.90。上线前用社区样本校准。无标签的新公开需求、首份成果及每五份成果触发，短时间事件合并。

保留 `DECISION_PROVIDER=openai` 兼容方式，配置 DECISION_BASE、DECISION_MODEL、DECISION_KEY。要求返回 `{"tags":["Design"],"related":null,"duplicate":false,"risk":"low"}`，风险也可返回 review。通用层使用 AI_KEY、AI_BASE（默认 https://api.openai.com/v1）和 AI_MODEL（默认 gpt-4.1-mini）。兼容接口以 /v1 结尾，不带尾斜杠。每五条讨论、每三份成果或发起争议时生成摘要、分析或证据整理。登录后可按需翻译和请求辅助意见。

### 成本与失败处理

DECISION_DAILY_LIMIT 和 AI_DAILY_LIMIT 按 UTC 日限制尝试次数，默认 300 和 100，0 禁用新调用。在供应商控制台另设费用上限。按当前合同填写 `AI_INPUT_USD_PER_M`、`AI_OUTPUT_USD_PER_M`、`DECISION_INPUT_USD_PER_M`、`DECISION_OUTPUT_USD_PER_M`，单位为每百万 Token 美元。免费输出须显式填 0。模型报告字段支持 input_tokens/output_tokens 和 prompt_tokens/completion_tokens。优惠、阶梯价和额外费用以账单为准。统计只覆盖升级后的调用，历史当日调用仍占预算。

缓存按需求、动作、实际请求和端点隔离，保留七天。相同请求共享进行中的调用。工作队列按到期时间消费，达到日限额等到下个 UTC 日，其他失败按 30、60、120 秒退避，耗尽后存入 failed_work。排查授权、模型、网络和返回格式后在主站容器执行

```sh
docker compose exec web node server/jobs.js list
docker compose exec web node server/jobs.js retry POST_ID KIND
```

只能重排已失败任务。GitHub 任务也走此队列，支付决策不走此队列。运维输出包含内部编号，勿公开。

## 存储与索引

默认附件存 SQLite。配置私有桶的完整 HTTPS `S3_BUCKET_URL`、`S3_REGION`、`S3_KEY` 和 `S3_SECRET` 后，新原件由服务器以 SigV4 写入 owq/ 随机对象键。只授予该前缀的读写权限，禁用公开访问。已存对象不会自动迁移，须保留桶及配置，定期核对孤立对象。图片预览按内容签名和解码结果识别 JPEG、PNG、WebP，支持无扩展名截图，权限与原需求一致，限制 1200 万像素，转为去元数据的 WebP。multipart 单次最多 8 个原件、每个 10 MiB、共 25 MiB。旧 JSON 保留共 2 MiB 限制。新文件下载时校验长度与 SHA-256。上传后未成功提交的对象记在 pending_objects。默认只记录。独立私有桶为 owq/ 前缀授权 DeleteObject 后可设 S3_CLEANUP=yes，每小时最多清理 20 个超过 24 小时且无附件引用的待处理对象。恢复或更换桶前关闭清理，核对数据后再启用。

配置 ORIGIN 为对外主站地址。站点地图 `/sitemap.xml` 每 5000 个公开对象分页，超过一页时入口返回站点地图索引。中英文链接相互标注，用户页要求有可见公开需求或成果。动态页面和分享图须重新验证 ETag，静态构建资源可长期缓存。公开页面与分享卡默认使用 ORIGIN，本地开发时可独立指定 PUBLIC_URL。当前不包含自动提交搜索引擎或真实收录保证。

## SHKeeper 测试网

以 [SHKeeper API 文档](https://github.com/vsys-host/shkeeper.io#api) 和 [签名说明](https://github.com/vsys-host/shkeeper-docs/blob/main/docs/getting-started/webhook_verification.md) 为准。该项目为独立服务，OwQ 镜像中没有区块链节点、私钥或 SHKeeper 实例。

**仅可使用隔离的测试网络和无价值测试资产。** 代码仅接受 sandbox 与 shkeeper-test。确认标志无法证明对端的实际链别，误接真实钱包依然会产生真实转账。上线前须单独核验链、代币合约、节点、密钥隔离、额度、人工复核、对账和适用辖区的托管、许可、身份验证、反洗钱、制裁、税务与隐私义务。

1. 独立部署支持带签名回调及按 external_id 查询付款状态的 SHKeeper。启用仅供测试的 ETH-USDT，关闭额外费用及汇差容忍，准备出账所需测试 gas。必须启用成功付款回调。确认实例不会触及主网。
2. 设 `PAY_MODE=shkeeper-test`、`TESTNET_CONFIRMED=yes`，`ORIGIN` 为测试站 HTTPS 地址。设置 HTTPS 的 `SHK_URL`（实例根地址）和 `CALLBACK_BASE`（回调域名根地址），均无尾斜杠。仅支付服务接收 `SHK_KEY`（API Key）及 `SHK_BASIC`（专用测试账号的 username:password，服务自行编码）。网关必须原样保留回调体和签名头。不同环境分别使用独立数据卷和密钥，避免在订单未结清时切换模式。
3. 付款者与贡献者分别连接测试钱包，用 personal_sign 签署 5 分钟内有效的站点、账号和随机挑战，服务核验恢复地址。发布时冻结退款地址，提交时冻结贡献者收款地址。可选择与实际入金来源不同的退款钱包，之后更换地址只影响新记录。
4. 创建订单时用固定 UUID 调用 payment_request。悬赏以美元整数输入，账本存储美分，支付按 SHKeeper 报价的 ETH-USDT 数量，最多六位有效小数。用测试代币精确入金，核验账本 funded 后，先采纳，再单独指定获奖者，或取消退款。每笔入金按交易号去重并累计最小单位，校验回调余额、状态和可选法币及费用。部分入金不会触发结算，异常金额和迟到资金需人工核对。多份奖励按成果编号升序用整数比例向下取整，最后一项承担微量舍入差额，有余额时最后一项为退款。出现零额分项则拒绝。
5. 支付服务对时间戳、点号与原始请求体计算 HMAC-SHA256，常量时间比对，容许时差 300 秒。入账验证订单、币种、地址、金额与交易 ID。重复回调幂等返回 202。出账调用 payout，成功回调后再按 external_id 查询 payout/status 核对地址、金额、币种与交易哈希。

### 订单状态及恢复

| 状态 | 操作 |
| --- | --- |
| creating / waiting / partial | 创建发票、等待或部分到账。部分到账需补足或人工对账。未付款取消进入 cancelled。 |
| funded | 精确到账，允许付款者指定已采纳成果获奖或取消退款。已提交的贡献者或付款者可发起争议。 |
| held / review 事件 | 冻结争议或标记异常，禁止自动再次转账。 |
| sending | 已记录出账意图，可能尚未得到 SHKeeper 的确认。查原始订单和 payouts 各行的 external_id，单笔为 out-加订单号，多笔再加从 0 开始的序号。 |
| paid / refunded | 已确认支付或退款，模拟环境只写模拟交易编号。 |

主站用条件更新固定唯一方案，独立支付库用 orders、receipts、entries、payouts 存储状态、唯一入账交易号、流水及每笔出款。先持久化出账意图再调用网关。网络故障后可在详情恢复同一决策，支付服务不会再次发出已登记的转账。请求被网关拒绝、宕机发生在登记与发送之间、回调丢失等情况可能停在 sending。优先用 reconcile 只读查询外部状态，核验通过后更新本地账本。retry 只续办原方案，可能首次发出尚未开始的分项。已开始但无法确认的分项必须人工对账，不得直接清除状态或重新汇款。应监控长时间未终结的订单与异常流水。

人工核实争议且双方同意恢复后，支付服务运维人员可执行以下命令。参数为订单 UUID 和不含个人信息的复核工单号。

```sh
docker compose exec payments node server/review.js ORDER_UUID CASE_NUMBER
```

该操作只将最后事件为用户争议且没有后续入账或结算决策的订单恢复为 funded，写入复核记录。不会直接转账。异常金额、迟到入金和其他状态无法执行此操作。测试环境没有自动裁决机制。


## 双版本数据库升级

1. 先停写，完成两个服务的一致备份，包括 SQLite 的 WAL、外部对象、GitHub 加密密钥、测试网配置。推荐使用 SQLite backup 或完全停机后复制。先在副本启动服务核验。
2. 默认在 `DATA_DIR` 内识别 `owq.sqlite` 和 `community.sqlite`。有用户的库优先。两个库均有用户且社区库标记为旧导入已完成（`user_version=3`）时选择社区库。其余歧义会阻止启动，确认哪份数据和账本对应后设置 `OWQ_DATABASE=owq` 或 `community`。导入中断（社区库版本 2）需恢复完整备份。演示环境仅访问 `demo.sqlite` 或 `community-demo.sqlite`。
3. 正常升级直接启动主站。迁移在事务中补表、补字段，转换邀请摘要、Webhook 去重键、通知水位和队列，保留用户 ID、附件、已确认分账及待处理资金决策。旧版 8–9 字符密码可以登录，新设密码至少 10 字符。已配置站外渠道的订阅偏好保持原值。需要离线保留源库并换名时，可停机执行 `npm run migrate` 将 `owq.sqlite` 完整复制为 `community.sqlite`，不会覆盖已有目标。此命令不合并两个独立站点。
4. 检查 `PRAGMA integrity_check`、`PRAGMA foreign_key_check`、订单 ID、待处理决定、分账金额、原账户登录、私有图片和私聊。恢复流量前再次启动验证幂等性。回滚同时恢复旧镜像、主库、账本和对象存储。不得对不明出款再次发起支付。

账本的 `PAY_NOTIFY_URL` 指向主站内部源，通知只触发带认证的订单回读。两侧禁止公开 `/internal/`。外部对象可沿用 R2，需同时配置 `R2_ENDPOINT`、`R2_BUCKET`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`，优先于 S3。切换桶前先复制并验证旧对象。私聊截图经重新编码，仅保留静态 WebP；普通交付文件仍提供原件强制下载，原件可能含元数据。

## 私聊复核与信用

`node server/moderate.js list` 列出举报与信号。`dm-view ID` 只读查看对应举报的消息，`dm-hide ID` 隐藏，`dm-restore ID` 恢复。仅在授权环境操作，禁止记录消息正文。`breach POST USER CASE` 登记已人工复核的测试托管违约，`clear-breach POST USER` 撤销，均不操作账本。私聊不做端到端加密，限制数据库和备份访问权限。

信用以 100 为基础，关联 GitHub 加 20。公开成果采纳、已结束协作、合并 PR、测试托管付款与收款分别按 `floor(权重 × √有效数量)` 计分，权重依次为 15、10、12、8、8。除 PR 外均按不同协作对象去重。复用 PR、重复成果、共用钱包、瞬间采纳、互刷、三角循环与集中采纳从计分中剔除。每次人工隐藏扣 20，已复核违约扣 50，总分限定在 0–1000。测试托管记录不证明实际资产或偿付能力。信用标记和原社区风控分表保存。
