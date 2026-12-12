# OwQ 服务端接口与前端集成

适用于同一站点下的浏览器和 API 客户端。原发布、认领、采纳和单人奖励流程不变。以下功能都是可选扩展。服务端以 Cookie 识别账号，写请求使用 `POST`、`Content-Type: application/json` 和 `X-OWQ: 1`，没有参数也发送 `{}`。若携带 Origin，须与配置一致。错误体为 `{"error":"..."}`。400 表示参数无效，401 需登录或认证失败，403 无操作权限，404 包含不可见资源，409 需核对当前状态，413 体积过大，429 触发限额，502/503 外部服务或核验失败。

## 首页与通知

`GET /api/home` 新增 `bubbles` 数组，按创建时间和需求 ID 倒序返回至多六条公开、未隐藏且开放的需求。每项只有 `id` 和 `title`。示例仅用于补齐首页的写作提示，不进入数据库或统计。

动态和通知列表 `recent` 与 `inbox` 每项新增 `private`、`result`、`recipient` 与 `cents`。提交、采纳和指定奖励的 `result` 指向对应成果事件。采纳和奖励的 `recipient` 是该成果作者 ID。奖励金额 `cents` 为整数美分，表示分配，到账情况以账本为准。不适用或关联成果不可见时对应字段为空。私有成果只能在原需求内查看。

## 发布、附件和知识复用

- `POST /api/posts` 可附加 `Idempotency-Key` 请求头。长度 8 至 100，使用字母、数字、点、下划线或连字符。相同用户、相同键和相同解析后内容返回原 `{id}`，内容变化返回 409。至少保留 24 小时，每小时清理。重试使用原键，新需求生成新键。未带键按原逻辑发布。
- 发布、`POST /api/posts/:id/comment` 和 `POST /api/posts/:id/submit` 可使用原 `file` 或 `files` 数组，合计最多 8 个文件、解码后共 2 MiB，JSON 上限 3 MiB。名称最多 120 字符，数据用标准 Base64，不带 data URL 前缀。下载仍用 `GET /api/files/:id`，新文件带 `digest`（SHA-256 十六进制）与 `bytes`，旧记录允许为空。原件始终作为下载处理，校验一致性不代表内容安全。
- 提交仍需非空 `body`。同一需求内可用 `parent` 延续某个版本，另以 `sources` 引用最多 8 个成果事件 ID。同一私有需求内允许引用，跨需求只接受可见的公开来源。每次提交产生独立事件，原内容保留。可任选 `knowledge` 字段，`prompt` 最多 3000 字符，`method` 和 `lessons` 各 2000，`tools` 最多 12 个名称，每个 80 字符。公开内容会被索引，请勿提交密钥和私人材料。

例如，向 `POST /api/posts/10/submit` 提交阶段性成果时可以发送

```json
{
  "body": "补充了列名校验和可复用的测试样例。",
  "stage": "step",
  "parent": 31,
  "sources": [19, 22],
  "files": [{"name":"a.txt","data":"YQ=="},{"name":"b.txt","data":"Yg=="}],
  "knowledge": {
    "tools": ["Python"],
    "prompt": "列出每行缺少的字段，不推测缺失值。",
    "method": "先验证字段，再分批处理。",
    "lessons": "保留失败样本，方便复查。"
  }
}
```

- `GET /api/posts/:id` 事件新增 `knowledge`、`sources`、`versions`。后者记录 GitHub 最近 50 次 SHA、生命周期或 Checks 状态变化。提交 PR 时验证绑定账号与作者、目标仓库 ID。手动 `POST /api/posts/:id/sync` 仍传 `{"id":事件号}`，使用调用者自己的 GitHub 权限。
- `GET /api/posts?q=关键词&sort=match` 支持原筛选参数。普通检索优先标题、标签和正文，再匹配成果，最多 8 个不同词，按 AND 组合。热度 `hot` 考虑最近 30 天去重互动、采纳和时间衰减。个性化 `match` 取本人可见的最近 50 个参与需求，按采纳、提交、认领、讨论等行为和先后次序加权，取前 16 个标签。无匹配依据时使用默认排序。私有需求仍只在有权限的 mine、saved 范围内出现。
- `GET /api/gallery?q=校验&stage=step&knowledge=1&recognized=1&offset=0` 各参数可选。关键词只搜成果正文和知识内容，阶段可为 step 或 solution。每页 12 条，`more` 标记后续页。 `GET /api/work/:id` 的 ID 是公开成果事件号，新增 `knowledge`、来源 `sources`、最近 50 条公开衍生 `derived` 和附件元数据 `files`。

## 奖励、争议与对账

采纳仍为 `POST /api/posts/:id/accept`，每次传一个成果 ID。指定悬赏使用 `POST /api/posts/:id/award`，只允许发布者调用。原 `{"id":31}` 是单人全额。分配方案改用如下请求，两种写法互斥。

```json
{"awards":[{"id":31,"cents":305},{"id":42,"cents":612}]}
```

- `price` 保持整数美元。分配项为 1 至 16 个不同的、已采纳且可见的本需求成果，金额为正整数美分。总额不可超过悬赏。每个需求仅确认一次最终方案。以 12 美元为例，以上方案奖励 9.17 美元，担保余额 2.83 美元退回冻结的退款地址。直付只记录约定，没有站内资金流。
- `GET /api/posts/:id` 的 `awards` 是实际指定列表。兼容字段 `accepted` 保存按 ID 升序的第一项，旧版界面按单人全额解释它。**接入分配前，客户端须按 awards 展示各自金额**。采纳看事件 `recognized`，到账看独立账本 `order.state` 和 `order.payouts`。后者含 `event`、`cents`、`confirmed`，退款项的事件号为空。只有发布者与对应成果作者可看各自范围内的交易号，旁观者看不到地址和哈希。
- `hold` 在 funded 阶段由发布者或已提交者发起。争议仅由支付运维离线复核。原 `cancel` 处理未分配的撤销或全额退款。出现 `pending` 时，发布者可 `POST /api/posts/:id/retry` 继续同一方案。已经登记发送的出款不会再发。若网关没有确认接收且仍无交易结果，后续分项暂停，先执行 reconcile。确认后，未开始的分项可能首次发出。
- 仅测试链可用 `POST /api/posts/:id/reconcile`，发布者传 `{}`，查询 sending 中已开始的出款并核对结果，无出款请求。核验失败保留原状态。若主站仍显示 pending，再用 retry 对齐已经固定的方案。禁止人工清空发送标记。
- `GET /api/transparency/orders?after=0` 每页最多 100 个当前模式的公开担保需求，按需求号递增，`next` 为空时结束。使用 `post`、`state`、`cents`、`returnedCents`、`disputed`、`resolved` 核对汇总，无钱包或支付订单号。未查到发票时状态为空。比较同一 `asOf` 时间的快照，跨页数据如有变化应重新获取。paid 的奖励为面额减已退余额，refunded 为全额退款。sending、held 按整单面额统计，待全部分项确认后再计入支付与退款。
- `GET /api/transparency` 增加 `demo`、`fundsAsOf`、`usage`。支付服务不可用或面额不符时资金汇总为 null。模型用量按 UTC 当日分层，`calls` 含失败尝试，`hits` 含并发合并，`input/output` 是供应商报告的 Token 数，`unmetered/unpriced/errors/pending` 分别记录用量缺失、未定价、失败和未结束的调用。费用单位为美元，`knownUSD` 只合计已计价部分，无法完整估算时 `estimatedUSD` 为空。账单以供应商为准。
- `GET /api/users/:id` 的 `trust.collaborators` 统计发布者采纳过的不同贡献者，`peers` 统计贡献者获得采纳的不同发布者，都剔除触发风控的成果。资金收发按已支付的公开测试订单去重，直付不计入。风险标记仅供复核，不能证明作弊或真实身份。

## 账号恢复和申诉

| 接口 | 请求与效果 |
| --- | --- |
| POST /api/security/recovery | 登录并提交当前 `password`，返回一次显示的随机 `code`。请离线保存。重新生成或改密使旧码失效。临时账号不支持。 |
| POST /api/auth/recover | 提交 `name`、`code` 和新密码 `next`（10 至 128 字符）。成功后该码失效，注销全部会话，清除 GitHub 令牌和未完成的钱包挑战。重新登录后按需重新授权。无法凭用户名或站外截图找回。 |
| POST /api/posts/:id/report | 既有 `reason` 和可选事件 `id`，响应新增 `report` 编号。 |
| GET /api/security/moderation | 登录查看本人最近 100 条举报进度 `reports` 和针对本人内容的最近 100 个处理结果 `decisions`，不披露举报者身份与举报理由。 |
| POST /api/security/appeal | 被隐藏内容的作者可提交 `report` 编号和 2 至 500 字符的 `reason`，每次处理可申诉一次。状态 open、upheld、restored 依次表示待审、维持、恢复。 |
