# OwQ 服务端接口与前端集成

适用于同一站点下的浏览器和 API 客户端。原发布、认领、采纳和单人奖励流程不变。以下功能都是可选扩展。服务端以 Cookie 识别账号，写请求使用 `POST`、`Content-Type: application/json` 和 `X-OWQ: 1`，没有参数也发送 `{}`。若携带 Origin，须与配置一致。错误体为 `{"error":"..."}`。400 表示参数无效，401 需登录或认证失败，403 无操作权限，404 包含不可见资源，409 需核对当前状态，413 体积过大，429 触发限额，502/503 外部服务或核验失败。

## 首页与通知

`GET /api/home` 新增 `bubbles` 数组，按创建时间和需求 ID 倒序返回至多六条公开、未隐藏且开放的需求。每项只有 `id` 和 `title`。仅为兼容旧客户端保留。现在首页使用 `GET /api/posts?scope=home&status=open`。

动态和通知列表 `recent` 与 `inbox` 每项新增 `private`、`result`、`recipient` 与 `cents`。提交、采纳和指定奖励的 `result` 指向对应成果事件。采纳和奖励的 `recipient` 是该成果作者 ID。奖励金额 `cents` 为所选币种的百分之一，测试托管固定为美元分，表示分配，到账情况以账本为准。不适用或关联成果不可见时对应字段为空。私有成果只能在原需求内查看。

## 私聊与个人资料

所有私聊操作都要求登录。`GET /api/home` 的 `dmUnread` 为未读私聊数，`escrow` 为 `sandbox`、`shkeeper-test` 或 null。`/messages`、`/messages/:peer?post=ID` 为独立页面，旧入口 `/settings`、`/notifications`、`/about` 分别指向账户、通知和指南。

| 接口 | 行为 |
| --- | --- |
| GET /api/messages | 返回 `items`，每项含 `user,body,created,unread`，另有未读总数 `unread` |
| GET /api/messages/:peer | 返回 `user,blocked,unavailable,context,items,more`。`before` 为排他的消息 ID 上界，按时间正序返回最近 60 条。`post` 仅在双方都有权限时提供上下文 |
| POST /api/messages/:peer | `{body?,links?,post?}`，正文最多 12000 字符。正文、链接、截图至少一项。截图使用 multipart 的 `payload` 和 `files`，最多四张、每张 2 MiB，仅 PNG、JPEG、WebP、GIF。返回 `{id}` |
| POST /api/messages/:peer/read | `{id}`，仅标记该对方发来的消息，读至含该编号 |
| POST /api/messages/:peer/block 或 unblock | `{}`，拉黑阻止双方继续发送，保留已有对话 |
| POST /api/messages/:peer/report | `{id,reason}`，仅收件人可以举报，原因 1–500 字符 |
| GET /api/notifications | 最近 100 条可见定向通知和已读水位。`POST /api/seen` 接收 `{id}` 或 `{}` 标记已读 |
| GET /api/users/:id | 公开 `bio,tools,links,credit,history,posts,works` 和原有 `user,published,results`，`trust` 同时保留贡献统计及 `total,parts,counts` |

`GET /api/stream` 支持 `dm`、`read`、`notice` 事件；传 `?post=ID` 可监听有权查看的需求。也保留 `onmessage` 兼容格式。事件仅表示内容有变化，重新读取对应接口。会话失效或权限撤销时关闭连接。私聊的文件和预览仅对双方开放，隐藏后不再可取，缓存验证同样检查权限。私聊站外通知只含通用提醒和会话地址。

## GitHub 账号与交付

所有路径均为同源路径。`/post/:id`、`/work/:id`、`/user/:id`、`/explore`、`/mine`、`/saved`、`/account`、`/transparency` 为客户端页面。公开分享保留 `/zh/` 与 `/en/` 前缀的 SSR 页面。

| 路径 | 请求与响应 |
| --- | --- |
| POST /api/github | 允许访客。可传 `{"returnTo":"/mine","popup":false}`，返回 `{url,completion}`。浏览器顶层或弹窗打开 url。访客使用临时 HttpOnly Cookie，已登录时绑定原会话。|
| GET /api/github/callback | GitHub 回传 `state`、`code`，10 分钟内单次有效。按稳定 GitHub ID 注册或登录，已登录时只关联。成功或取消后 302 到本站路径，片段为 `#github-ok=摘要` 或 `#github-cancel=摘要`，与 completion 比对。|
| POST /api/security/set-password | GitHub 首次注册且尚无密码时传 `{"next":"十到一百二十八个字符"}`。此后可 `POST /api/unlink` 解绑。|
| GET /api/github/repos?page=1 | 按用户与授权令牌缓存 45 秒。返回 `{items:[{id,name,private,language,stars,default_branch}],more}`，name 为 owner/repo，每页 100 条。|
| POST /api/github/issue | `{"url":"https://github.com/owner/repo/issues/8"}` 返回 `{repo,title,body,link,private}`。仅读取有权限的 Issue，拒绝 PR。发布时再次核验仓库权限和可见性。|
| GET /api/posts/:id/my-prs | 仅登录、可见且开放的仓库需求。返回 `{items:[{number,title}]}`，至多 100 个开放 PR，校验目标仓库、作者 ID。|
| POST /api/polish | 登录后显式传 `{body,en?}`，返回 `{text}`。使用已配置的通用模型与配额，正文会发往模型服务。|

成果 `pr` 增加 `title`、`head.ref`、`changed_files`、`additions`、`deletions` 和可选 `check:{name,status,conclusion}`。旧快照可能缺少这些字段。`ci` 仍表示整体检查信号。客户端 `src/handoff.js` 仅在本地解析开头的 `tools`、`prompt`、`link`、`pr` 行，支持中文冒号及外层 Markdown 围栏。复制上下文和解析不调用模型。提交仍用数字 `pr`，服务端核验本人 PR。

`GET /api/github/issue?url=...` 与 POST 的结果相同。PR 快照同时提供 `branch/files` 和 `head.ref/changed_files`。关联账号未指定 `pr` 时，提交区可从正文或链接自动匹配同一仓库的 PR，传 `null` 跳过。

## 讨论、权限和提醒

- 需求、讨论、成果和私聊可传最多八条 HTTPS 外链 `links`，支持旧版 `link`。`/api/gallery` 支持精确标签 `tag`、`hasPR`、`hasLinks`，后两者取 0 或 1。
- `POST /api/posts/:id/thank` 和 `receive` 接收 `{id:成果编号}`。限已采纳的非托管成果，依次由发布者、贡献者确认，各限一次。详情含 `thanked,received,tipLinks`，`contact` 仅本人和采纳者能看见。确认不会触发任何支付或产生付款信用。
- `POST /api/posts/:id/translate` 传 `{lang:"zh"或"en",event?:事件编号}` 返回 `{text}`，限可见公开文本。原有 `{en:boolean}` 异步整理接口继续可用。

- `POST /api/posts/:id/comment` 可传 `replyTo`，指向同一需求下可见的评论或成果事件编号。详情事件返回 `replyTo`，正文中的 `@用户名` 可提醒有访问权的用户，`inbox` 中的 `mentioned` 标记提及。
- `GET /api/stream` 为登录用户提供个人提醒。`notice` 表示有可见的新动态，重新请求 `GET /api/home` 获取 inbox。评论通知可跳转至 `/post/ID?event=事件ID`。需求页直接复用下列流接收 notice，每个标签页只需一个连接。
- `GET /api/posts/:id/stream` 用同源 EventSource。`ready`、`change` 后重新请求详情，`revoked` 后关闭连接。两种流的事件数据仅为 `{}`，按最新状态读取，无事件回放。会话失效或失去权限会断开。
- `POST /api/posts/:id/edit` 接收 `{title?,body?,tags?}`，编辑自己的评论或成果传 `{id,body}`。响应 `{ok:true}`，详情中的 `updated` 为编辑时间。开放需求可用 `links` 整体替换外链，`repo` 补绑或解绑仓库。`repoLocked` 表示已绑定 PR。未采纳且无订单时可编辑 `price,currency,mode,terms`，如 `{"mode":"escrow","price":20,"currency":"USD","terms":"提供复现脚本"}`。`rewardLocked` 为真时更改悬赏返回 409。收款地址、作者与可见性不可通过编辑修改。
- `POST /api/posts/:id/delete` 传 `{id}` 删除自己的评论或未采纳成果。传 `{}` 隐藏自己无有效提交的需求，已创建的未入金订单需先取消。删除为逻辑删除，附件访问同步收回。
- `POST /api/posts/:id/invite-link` 返回 `{"path":"/invite/随机串"}`，重发使旧链接失效。仅开放的私有需求可用。登录后 `POST /api/invite/:token` 加入，返回 `{id}`。既有成员不受重置影响。
- `GET /api/settings` 返回本人联系方式、提醒和资料。`POST /api/settings` 按字段更新，未传字段保持原值。`bio,contact` 各至多 400 字符，`avatar` 为 -6 至 15，`tools` 写数组读逗号分隔字符串，`links` 最多三个公开 HTTPS 地址。`email,webhook` 传空串清除，`alerts` 支持 `submit,comment,accept,mention,dm`，新账户默认全选，传空数组关闭。站外 Webhook 的 `content` 为通用文案，另附 `kind,url`，普通协作事件还附 `post,event`。


## 发布、附件和知识复用

发布、讨论、提交成果三个接口均支持 `multipart/form-data`。保留 `X-OWQ: 1`。让浏览器生成带 boundary 的 Content-Type。单个 `payload` 字段是 JSON 字符串（上限 64 KiB），不含旧附件字段。对每个文件重复添加 `files`，最多 8 个非空文件，单个 ≤ 10 MiB，合计 ≤ 25 MiB。`GET /api/preview/:id` 仅在对应文件的 `preview` 非零时可用，返回重新编码的 WebP，按原需求权限检查。

```js
const form = new FormData()
form.append('payload', JSON.stringify({body: '验证通过', pr: 42}))
for (const file of picker.files) form.append('files', file)
await fetch('/api/posts/10/submit', {method: 'POST', headers: {'X-OWQ':'1'}, body: form})
```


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
