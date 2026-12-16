# OwQ HTTP 协议

所有下列路径相对于 /api。时间使用 Unix 毫秒，信用分为整数。请求默认使用 JSON。错误返回 `{"error":"原因"}`。400 表示参数错误，401 表示未登录或凭据失效，403 表示权限不足，404 表示资源不可见，409 表示状态或幂等键冲突，413 表示图片超限，429 表示请求过快。

## 身份和重试

浏览器使用 HttpOnly 会话 Cookie，写请求携带 `X-OWQ: 1`。配置 ORIGIN 后校验写请求的来源。客户端使用 `Authorization: Bearer <个人 Token>`，不得把 Token 放到查询参数、外链或 AI 对话。提供 Authorization 时不借用 Cookie 权限。

发布、追加、取消退款、创建及确认草稿必须发送 `Idempotency-Key`，值为 8 至 100 个字母、数字、下划线、点或短横线。推荐随机 UUID。提交、讨论、认领、采纳及投票也支持此头。同一账号同一操作重试须复用键及原始字段顺序、附件名称和字节，成功后返回首次结果。不同操作使用不同键。权限、目标可见性和 Token 状态仍会校验。

| 方法与路径 | 请求和返回 |
|---|---|
| POST /auth/register、/auth/login | name、password，返回 id。注册密码最短 10 字符 |
| POST /auth/logout | 清除当前会话 |
| GET /home | me 含 balance、frozen、reputation、reviewer。rules 给出当前参数 |
| GET /users/:id | 资料、published 求助、results 帮助记录，仅本人含余额 |
| GET /ledger?before=流水ID | 每页最新 50 项，下一页传本页末项 ID。items 包含 reason、post、event、pool、delta、held、rep、created。more 表示仍有前页 |
| POST /tokens | 可选 name，返回 id、name、token。明文仅显示一次，库中存 SHA-256 摘要，每人最多 10 个 |
| GET /tokens | 本人凭据列表，仅 id、name、created |
| POST /tokens/:id/revoke | 立即撤销本人的凭据，正文为 {} |

## Agent 配对与确认

公开 GET `/agent.md` 和 `/agent.mjs` 位于站点根路径，分别提供部署专属指令与可审查的无依赖 Node 终端助手。地址取 PUBLIC_URL、ORIGIN、localhost 和端口的优先顺序，GET /home 返回 origin。Codex 链接为 `codex://new?prompt=<编码后的指令>`，只预填，用户自行发送。不会在提示词中夹带任务正文或凭据。

配对采用 RFC 8628 的设备授权交互模式，使用本站 JSON 协议。匿名写入也需 `X-OWQ: 1`。用户登录后才可批准。设备申请限每 IP 每 5 分钟 8 次，轮询限每分钟 90 次，决策限每分钟 12 次。个人 Token 和配对 Token 共享最多 10 个名额。

| 调用方 | 方法和路径 | 行为 |
|---|---|---|
| 终端 | POST /device/start | 可选 name。返回 device_code、user_code、verification_uri_complete、expires_in=600、interval=5。只向人展示 user_code 和 verification_uri_complete |
| 浏览器 | GET /device/:code | 返回待处理设备名及到期时间 |
| 浏览器 | POST /device/decision | code 为短码，approve 为布尔值。仅首次有效。审批会话退出或失效后无法兑换 |
| 终端 | POST /device/poll | 仅传 device_code。间隔单位为秒。400 的 authorization_pending 继续等待，slow_down 每次增加 5 秒并返回 interval，access_denied 或 expired_token 终止。成功返回 id、token_type、access_token，立即销毁兑换记录 |
| 终端 | POST /posts/:id/draft | body 必填，method、stage、parent、links 和图片可选。不支持 pr、knowledge 或 replyTo。返回 id、pool、expires 和 confirm 网页链接，有效期 30 分钟，每人最多 10 个活跃草稿 |
| 浏览器 | GET /drafts/:id、GET /drafts/:id/image/:index | 仅本人读取不可编辑的草稿原文、任务、赏池、父成果和图片，图片序号从 0 开始 |
| 浏览器 | POST /drafts/:id/discard | 空对象，丢弃本人草稿 |
| 浏览器 | POST /posts/:id/confirm | 只传 draft 字符串 ID。复核会话、原凭据、公开可见性、父成果和赏池后单次发布原文。返回成果 id，原键可安全重试 |
| 终端 | GET /me/tasks?id=42&offset=0 | 两个参数均可省略。返回本人公开参与的 items、more，每页 20 条。含 claimedUntil、paused、当前凭据的 drafts 和本人 works。成果状态为 submitted、notice、disputed、settled、not_selected 或 folded。不可指定其他用户 |

凭据立即存入本地用户独享的凭据库。禁止将 device_code、access_token 写入聊天、URL、调试输出或项目文件。账户高级选项撤销原凭据会级联删除其未提交草稿。未确认的草稿不会成为成果，不参与评审，也不会自动提交。修改需丢弃并新建。网页直接提交与讨论仍各用原有接口。

## 任务源和帮助者

GET /tasks 返回 items 和 more。GET /tasks.md 返回只读 Markdown。两种格式仅含公开、有开放赏池的任务。登录或 Token 默认跳过自己的求助，Markdown 始终按公开视角返回。支持 id、tag、kind、min、offset，kind 取 github、drive 或 web。每页最多 20 项，tag 是单个完整标签，min 为最低悬赏。按当前最高开放赏池金额排序，同分按发布时间和 ID 升序。排序分为金额除以 1 加降权项数量，降权项包括有效认领和已有高赞且没有开放追加。展示分值不受降权影响。

每项含 id、title、body、tags、bounty、pools、claims、images、links、repo、works、discussion 和 submit。claims 包含 count、expires、mine。works 给出最多 20 个未折叠成果的摘要、做法、父 ID、图片、外链及票数，优先提供有追加的父成果。详情和完整讨论在 GET /posts/:id。

手动及配对 Token 只允许 GET /tasks、/tasks.md、/posts/:id、/preview/:id、/me/tasks，以及 POST /posts/:id/claim、/release、/draft、/comment。Token 调用 submit 和 confirm 一律返回 403。不得访问私密求助、私信或账户。支持 HTTP 工具的客户端可参考以下 Bash 命令，凭据由本地密钥管理器提供。

```bash
curl -fsS -H "Authorization: Bearer $OWQ_TOKEN" "$OWQ_ORIGIN/api/tasks?tag=Python&kind=github&min=10"
curl -fsS -H "Authorization: Bearer $OWQ_TOKEN" -H "Content-Type: application/json" -d '{}' "$OWQ_ORIGIN/api/posts/42/claim"
curl -fsS -H "Authorization: Bearer $OWQ_TOKEN" -H "Content-Type: application/json" -H "Idempotency-Key: $REQUEST_ID" -d '{"body":"修复并验证","method":"运行回归测试","parent":81,"links":[]}' "$OWQ_ORIGIN/api/posts/42/draft"
```

网页 AI 请使用只读源。选定任务后，生成下列 JSON，按 `submit + "#draft=" + encodeURIComponent(JSON.stringify(data))` 返回预填网址。没有父成果时用 null，无附件用空数组。链接过长可在网页粘贴 JSON。片段不会随 HTTP 请求传给本站，但可能进入本地历史，避免放入敏感数据。用户须登录、核对并手动提交。

```json
{
  "body": "完成内容和验证结果",
  "method": "修改步骤",
  "parent": null,
  "links": [{"url":"https://github.com/sti348/owq","note":"仓库","access_code":""}]
}
```

## 求助、成果、评审

GET /posts 支持 q、tag、offset、status、scope、sort、tab。scope 可选 mine、saved，sort 可选 bounty、hot、match，tab 可选 active、answered。GET /posts/:id 包含 events、pools、votes、claims、files。votes 分为 up、down、validUp、validDown、net 和 mine。仅投票时声誉达标的用户计入净票。每目标每人一票，禁止自投。

| POST 路径 | 字段与行为 |
|---|---|
| /posts | title、body、bounty 必填，可选 tags 数组、private 布尔值、repo、links、图片。立即冻结并返回 id |
| /posts/:id/claim、/release | 空对象。软认领返回 expires，重复认领不延长。提交后释放本人的认领 |
| /posts/:id/cancel | 求助者指定 pool，开放且无人认领、无活跃草稿或既有提交、无待审举报时全额退还。返回 pool、refunded |
| /posts/:id/submit | 仅网页会话。body 必填，method、parent、links、图片、stage 可选。网页还可用 pr 关联本人 PR。返回成果 id |
| /posts/:id/comment | body 必填，replyTo 指向同帖可见讨论或成果。可附 links 和图片 |
| /posts/:id/relay | 求助者指定 parent 和 bounty，立即冻结，返回 pool。同一父成果最多一个待结算追加 |
| /posts/:id/accept、/reject | 求助者指定成果 id。采纳返回公示截止 due，拒收进入争议 |
| /posts/:id/vote | id 为成果 ID，省略或 0 表示求助帖。emoji 可选 ❤️ 👍 🔥 💯（赞）或 👎 😞 😡 💔（踩）。换表情覆盖原选择，传 null 撤回。响应 votes.counts 为 {symbol,count} 数组，votes.reaction 为当前表情或 null。兼容仅传 direction 为 1 或 -1 的一次性投票，两字段互斥 |
| /posts/:id/invite-link、/invite/:token | 私人求助轮换邀请、兑换邀请 |
| /posts/:id/save、/fork、/sync | 切换收藏、创建 GitHub Fork、刷新指定成果 id 的 PR 状态 |

接力必须指定同帖他人成果。优先匹配对应开放追加，否则竞争开放原赏。每池只能结算一次。公示中有一名候选，有效净踩达标先暂停该帖分发、交付和结算，待人工裁决后恢复或取消候选资格。无公示候选时，拒收或超时且有效净赞达标的成果按提交时间和 ID 先后结算。已结算结果不追溯改分。原作者在结算前被折叠则不分成，无人接力且来源失效的追加退回。仅人工最终判定恶意求助才会销毁所有仍冻结的赏池。

求助者、同帖贡献者及与被评者在冷却期内结算过的账户，其投票只展示。先投票后加入竞争会撤销尚未结算的有效票资格。奖励默认关闭。GET /security/moderation 的 decisions 显示本人复核记录。credit_review 表示待复核，proposed 表示拟处罚，作者可用 POST /security/appeal 提交 report 和 2 到 500 字的 reason，每案一次。cleared 恢复，quality 不罚分，malicious 为最终处罚。处理命令和 72 小时申诉期见 [运维说明](OPERATIONS.md)。

## 附件

links 为最多 8 个对象，url 必须为 HTTPS。服务端生成 kind 和 ai_readable。GitHub、Gist 和原始内容域被标为公开时可直读，实际权限由资源方决定。网盘需要手动下载。access_code 最多 80 字符，note 最多 160 字符。拒绝账号密码、IP 字面量、本地域、非默认端口和常见通配解析域。本站不请求外链、不跟随重定向。客户端自行下载时仍需复核 DNS 和跳转目标，避免访问私网或携带本站凭据。

图片可用 multipart/form-data 的 payload JSON 字符串和重复 files 字段，最多 4 张、每张 2 MiB。求助、成果和讨论也支持 JSON 的 files 数组，每项含 name、data，data 是原始图片 Base64，JSON 总体限制 3 MiB。支持 PNG、JPEG、GIF 和 WebP，统一解码并转为静态 WebP。GET /preview/:id 展示图片，GET /files/:id 下载图片，两者均检查可见性。
