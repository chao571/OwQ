# OwQ HTTP API · 0.3

以下路径以 `/api` 为前缀。时间戳为 Unix 毫秒，ID 为正整数。浏览器使用同源 HttpOnly 会话 Cookie，默认有效 14 天。写请求需带 `X-OWQ: 1`，配置 ORIGIN 时浏览器 Origin 必须匹配。默认使用 `application/json`，上限 128 KiB。无参数的 POST 也发送 `{}`。除了认证和发起 GitHub 登录，写操作都需要会话。

成功返回 JSON，创建内容返回 `{"id":123}`。失败返回 `{"error":"…"}`。常见状态有 400 参数错误、401 未登录、403 无权操作、404 不存在或不可见、409 状态冲突、413 超限、429 限流与 503 服务未配置。文件、分享图与 OAuth 跳转使用各自的响应类型。

## 账户和通知

| 方法与路径 | 参数和返回 |
| --- | --- |
| GET /home | me 或 null、demo、github、ai、smtp、unread、dmUnread、escrow 和本人 wallet |
| POST /auth/register、/auth/login | name、password。用户名 2–30 个字母、数字、下划线或短横线，密码 8–128 字符 |
| POST /auth/logout、/auth/demo | 退出当前会话或创建演示临时账户。后者仅 DEMO=1 可用 |
| POST /security/password、/security/sessions | 前者传 old、next，更新密码并作废恢复码。两者均退出其他设备 |
| POST /security/recovery | 传 password，返回一次性 code。再次生成会替换上一次 |
| POST /auth/recover | name、code、next。重设密码、作废会话并解除 GitHub 关联，需重新登录 |
| POST /github | 返回授权 url 和此次流程的 completion 标识。浏览器打开 url，已登录时关联账户。当前标签页授权可传 returnTo，限站内页面路径及查询串，例如 /explore?tag=HTML |
| GET /github/callback | GitHub 回传 code、state。校验十分钟内的单次状态、Cookie 和发起会话。传了 returnTo 时成功返回原页并附带 #owq-auth=标识，用户取消时附带 #owq-cancel=标识。默认弹窗成功仍返回 /?github=标识 |
| POST /unlink | 解除关联，仅已有密码的账户可用 |
| GET /settings、POST /settings | 本人设置。写入完整对象，字段见下文 |
| GET /users/:id | 公开简介、工具、打赏链接、公开需求 posts、成果 works、双方协作履历 history、credit 与 trust（total、parts、counts） |
| GET /notifications、POST /seen | 最近 100 条可见通知及当前已读水位 seen。标记已读传最新通知 id |

新账户默认勾选 submit、comment、accept、dm 四项。旧库中未配置渠道且使用旧默认值的账户也会预选这四项。已配置邮箱或 Webhook 的账户保留原选择，可在设置中主动开启 dm。私聊站外提醒仅包含「OwQ · 新私聊 / New private message」和本站 /messages/:sender 地址，不发送正文、附件、外链或来源需求。

设置写入示例。avatar 可用 -6 至 -1 的内置色块、0 自动选择或 1 至 15 的内置头像。tools 写入数组，读取为逗号分隔字符串。links 最多三个 HTTPS 地址。contact 仅本人和已采纳该用户成果的需求发布者可见，email、webhook 与 alerts 只对本人返回。

```json
{
  "bio": "喜欢画地图",
  "avatar": -1,
  "tools": ["Blender"],
  "links": ["https://ko-fi.com/example"],
  "contact": "",
  "email": "",
  "webhook": "",
  "alerts": ["submit", "comment", "accept", "dm"]
}
```

## 浏览与发布

| 方法与路径 | 行为 |
| --- | --- |
| GET /posts | q 搜索标题、标签、正文、成果与方法。可选 tag 精确匹配单个完整标签，忽略大小写，参数需 URL 编码。scope 可选 mine 或 saved，默认公开。status=open，tab=paid 或 free，sort=hot、price、match，默认按相关度及时间 |
| GET /gallery | 公开成果，可按 q 搜索或按所属需求的 tag 筛选，recognized=1 仅已采纳。hasPR、hasLinks 为 0 或 1 |
| GET /posts/:id | 需求详情、files 和按时间正序的 events，按 kind 区分 submit 与 comment。rewardLocked 表示已有托管订单或采纳，repoLocked 表示已有绑定 PR。私有成员列表仅发布者可见 |
| GET /work/:id | 成果、原需求 request、来源 sources、衍生 derived、可选采纳记录 accepted |
| POST /posts | 创建需求。可带 Idempotency-Key 请求头，8–100 个字母、数字、下划线、点或短横线。同一用户同键同内容重试返回原 ID，换内容返回 409。客户端修改任一字段或增删附件时需更换键 |
| POST /posts/:id/comment | body，选填同需求可见讨论或成果的 replyTo、links 和截图。正文 @用户名 通知可见用户，最多处理 20 个提及 |
| POST /posts/:id/submit | body，选填 links、stage（step 或 solution）、parent（同需求来源成果 ID）、knowledge、pr（本人 PR 编号）和附件。发布者不能给自己交稿 |

列表均返回 `{items,more}`，每页最多 12 条，offset 从 0 起按记录数递增（上限 100000）。需求必填 title（1–120 字符）和 body（1–12000 字符）。选填 tags（最多 10 个）、link（HTTPS）、repo（owner/name）、private（默认 false）、price（整数，默认 0，最大 10000000）、currency（USD 或 CNY）和 terms（最多 500 字，非零预算必填）。预算单位是元或美元。成果 knowledge 可包含 tools 字符串数组、prompt、method 和 lessons。

## 附件

需求、讨论、成果和私聊接受 links 数组（最多 8 条 HTTPS，去重，兼容旧 link 字段，返回首项为 link）。个人打赏链接在已采纳的非托管成果中另以 tipLinks 返回。上述四个创建接口都接受 multipart/form-data。一个文本字段 payload 存放 JSON，对每个文件重复字段 files。最多 4 张图片，每张至多 2 MiB。包含边界与文本的整个请求需提供 Content-Length 且不超过 9 MiB。浏览器示例需在已登录的同源页面执行。

```js
const form = new FormData()
form.append('payload', JSON.stringify({ title: '海报', body: '请做成横版' }))
form.append('files', file)
const response = await fetch('/api/posts', {
  method: 'POST',
  headers: { 'X-OWQ': '1' },
  body: form,
})
```

GET /files/:id 下载处理后的 WebP，GET /preview/:id 内联显示同一安全图并支持按内容摘要 ETag 返回 304（每次均先重新校验可见性与会话权限）。两者检查对应需求、内容或私聊双方权限。仅接收 PNG、JPEG、WebP、GIF，根据魔数及 sharp 解码结果校验格式，不依赖扩展名或浏览器的 MIME 声明，最多 2000 万像素，单边最多 12000。转为最长边不超过 2400 的静态 WebP，去除元数据，动图取首帧。旧的非图片文件不再提供下载。

## 一对一私聊与实时刷新

网页入口为 /messages 和 /messages/:userId，可带 ?post=来源需求。以下 API 仅限会话本人，不能给自己发消息。

| 操作 | 行为 |
| --- | --- |
| GET /messages | items 会话、最近消息摘要与 unread |
| GET /messages/:userId | 可选 post、before（更早消息 ID 边界）。正序返回最近 60 条、more、user、blocked、unavailable、context。每条的 post 仅在双方仍可见时返回 |
| POST /messages/:userId | body、links、截图至少一项，post 可选。拉黑后双向禁止发送，已发送记录保留 |
| POST /messages/:userId/read | id 为读到的最后一条消息，只标记该对方发来的消息 |
| POST /messages/:userId/block 或 unblock | 空对象 |
| POST /messages/:userId/report | 收到的消息 id、reason，限 500 字 |

GET /stream 使用 EventSource。登录后接收本人 dm、read 和 notice，可附 ?post=ID 订阅对应需求的 comment、submit、post、github 和 escrow。访客只能订阅可见的单一公开需求。只推送失效提示，使用原接口重新读取内容。每次发送和心跳重新验权。监听 expired、revoked 后关闭流并重新鉴权。断线重连需重读当前页面。

## GitHub

- GET /github/repos?page=1 返回授权仓库 items、more，每页 100。GET /github/issue?url=编码后的链接 返回 title、body、repo、private。私有仓库只可用于私有需求。
- GET /posts/:id/my-prs 返回本人开放 PR。POST /posts/:id/fork 返回 url。POST /posts/:id/sync 接收成果 id。提交时 pr 指定编号，省略时，已关联 GitHub 的用户可从正文及链接自动匹配同仓库 PR，服务端校验作者与目标仓库 ID。传 null、未关联账号或站点未启用 GitHub 时，普通链接不触发自动绑定。演示 PR 仅供展示。成果的 pr 为最新快照，versions 为最近 50 次状态变化。
- 站点根路径 POST /hooks/github 校验原始 JSON 的 X-Hub-Signature-256。按载荷摘要去重，队列触发 API 回读。无 Checks 权限显示 unknown。

## 测试托管

创建需求时 mode 可选 direct 或 escrow。默认零预算免费，正预算自主结算。托管仅允许 1–100000 整数 USD，必须填写固定的 terms。沙盒使用模拟地址。测试网先 POST /challenge 再用钱包 personal_sign 签署返回的 message，五分钟内 POST /wallet 传 address、signature。创建托管时锁定退款地址。提交时锁定收款地址，先有贡献再启用托管时使用贡献者已验证的钱包。缺失的测试网收款地址由贡献者在设置中签名后补齐，已锁定的地址保持不变。

以下均 POST /posts/:id/操作。只有发布者能创建账单 invoice、沙盒模拟注资 simulate、分配 award、取消 cancel、重试 retry 和对账 reconcile。发布者或已提交有效成果的贡献者可用 hold 暂停已注资订单。除 award 外传空对象。award 传已采纳成果 id 全额分配，或传 `{"awards":[{"id":5,"cents":300},{"id":8,"cents":250}]}`，最多 16 份，按美元分计，余款退回。付款决定写入后不可换收款人。详情 order 提供状态、时间线、分账及确认结果，仅发布者看到订单号和退款地址。支付服务独立接收 POST /callback，内部接口禁止对公网开放。

## 协作操作

下表路径接在 `POST /posts/:id/` 后。请求体里的 id 表示目标记录编号，和路径里的需求编号不同。

| 操作 | 权限和请求体 |
| --- | --- |
| edit | 发布者可修改 title、body、tags。开放期间可传 links 数组整体替换外链，空数组清除。未绑定 PR 时可补绑或更换 repo，空串解绑，私有仓库仅限私有需求。未托管且无任何采纳时可修改 price、currency、terms、mode。锁定后修改返回 409。评论或成果作者传 id、body。记录 updated |
| delete | 空对象删除无他人成果的自有需求。传 id 删除自己的评论或未采纳成果 |
| close | 发布者结束需求，停止新交稿和回复，保留既有成果。托管结算状态未同步或仍在发送时先回查账本。未结清或决定未完成时返回 409 |
| join、save | 加入可访问的开放需求，或切换收藏状态 |
| invite、remove | 私有需求发布者传 name 邀请，传用户 id 移除。已有可见成果的贡献者受到保护 |
| invite-link | 仅开放中的私有需求可由发布者生成或重置邀请，关闭后生成链接或按用户名邀请均返回 409。成功时返回 path。访问 /invite/:token 后，已登录客户端自动调用 POST /api/invite/:token 加入开放需求 |
| accept | 发布者传成果 id，可采纳多份。重复采纳同一份不会重复通知 |
| thank、receive | 发布者及贡献者依次传已采纳成果 id，自行确认站外致谢和收到。重复或顺序错误返回 409 |
| report | reason 必填，最多 500 字。可传 id 举报单条评论或成果 |
| translate | lang 为 zh 或 en。选填 event 成果 ID。仅公开内容，返回 text |

例如为免费需求追加测试托管，可向 `POST /api/posts/12/edit` 发送 `{"price":20,"currency":"USD","mode":"escrow","terms":"提交脱敏日志和复现步骤"}`。校验与新建一致，成功后立即锁定悬赏。选择自主结算时使用 `"mode":"direct"`。

POST /polish 接收 2–8000 字符的 body，返回 text。翻译与润色需要配置 AI，调用前请取得用户同意。

## 网页和索引

网页使用 /messages、/messages/:peer、/、/explore、/gallery、/mine、/saved、/settings、/notifications、/about、/invite/:token、/post/:id、/work/:id、/user/:id。公开需求、成果与有公开活动的用户支持 /zh/ 和 /en/ 前缀，路径追加 .png 返回分享图。/sitemap.xml、/robots.txt 和 /health 均位于站点根路径。
