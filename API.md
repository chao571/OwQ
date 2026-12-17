# OwQ HTTP 协议

所有下列路径相对于 /api。时间使用 Unix 毫秒，信用分为整数。请求默认使用 JSON。错误返回 `{"error":"原因"}`。400 表示参数错误，401 表示未登录或凭据失效，403 表示权限不足，404 表示资源不可见，409 表示状态或幂等键冲突，413 表示图片超限，429 表示请求过快。

## 身份和重试

浏览器使用 HttpOnly 会话 Cookie，写请求携带 X-OWQ: 1。配置 ORIGIN 后校验请求来源。

发布、追加、取消退款必须发送 `Idempotency-Key`，值为 8 至 100 个字母、数字、下划线、点或短横线。推荐随机 UUID。提交、讨论、认领、采纳及投票也支持此头。同一账号同一操作重试须复用键及原始字段顺序、附件名称和字节，成功后返回首次结果。不同操作使用不同键。权限、目标可见性和 登录状态仍会校验。

| 方法与路径                       | 请求和返回                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| POST /auth/register、/auth/login | name、password，返回 id。注册密码最短 10 字符                                                                           |
| POST /auth/logout                | 清除当前会话                                                                                                            |
| GET /home                        | me 含 balance、frozen、reputation、reviewer。rules 给出当前参数                                                         |
| GET /users/:id                   | 资料、published 求助、results 帮助记录，仅本人含余额                                                                    |
| GET /ledger?before=流水ID        | 每页最新 50 项，下一页传本页末项 ID。items 包含 reason、post、event、pool、delta、held、rep、created。more 表示仍有前页 |

## 求助、成果、评审

GET /posts 支持 q、tag、offset、status、scope、sort、tab。scope 可选 mine、saved，sort 可选 bounty、hot、match，tab 可选 active、answered。GET /posts/:id 包含 events、pools、votes、claims、files。votes 分为 up、down、validUp、validDown、net 和 mine。仅投票时声誉（信任分）达标的用户计入净票。信任分来自 journal 中 reason 为 vouch 的背书，seed 为运营设定，misjudge 为看错扣分。每目标每人一票，禁止自投。

| POST 路径                              | 字段与行为                                                                                                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| /posts                                 | title、body、bounty 必填，旧 tags 输入会被忽略，可选 private 布尔值、repo、links、图片。立即冻结并返回 id                                                                                                                                               |
| /posts/:id/claim、/release             | 空对象。软认领返回 expires，重复认领不延长。提交后释放本人的认领                                                                                                                                                                                        |
| /posts/:id/cancel                      | 求助者指定 pool，开放且无人认领、无既有提交、无待审举报时全额退还。返回 pool、refunded                                                                                                                                                                  |
| /posts/:id/submit                      | 仅网页会话。可选 knowledge.models 多选 /home 返回的 modelChoices，展厅 GET /gallery?model=Claude 按模型筛选。body 必填，method、parent、links、图片、stage 可选。网页还可用 pr 关联本人 PR。返回成果 id                                                 |
| /posts/:id/comment                     | body 必填，replyTo 指向同帖可见讨论或成果。可附 links 和图片                                                                                                                                                                                            |
| /posts/:id/relay                       | 求助者指定 parent 和 bounty，立即冻结，返回 pool。同一父成果最多一个待结算追加                                                                                                                                                                          |
| /posts/:id/accept、/reject             | 求助者指定成果 id。采纳返回公示截止 due，拒收进入争议                                                                                                                                                                                                   |
| /posts/:id/vote                        | id 为成果 ID，省略或 0 表示求助帖。emoji 可选 ❤️ 👍 🔥 💯（赞）或 👎 😞 😡 💔（踩）。换表情覆盖原选择，传 null 撤回。响应 votes.counts 为 {symbol,count} 数组，votes.reaction 为当前表情或 null。兼容仅传 direction 为 1 或 -1 的一次性投票，两字段互斥 |
| /posts/:id/invite-link、/invite/:token | 私人求助轮换邀请、兑换邀请                                                                                                                                                                                                                              |
| /posts/:id/save、/fork、/sync          | 切换收藏、创建 GitHub Fork、刷新指定成果 id 的 PR 状态                                                                                                                                                                                                  |

接力必须指定同帖他人成果。优先匹配对应开放追加，否则竞争开放原赏。每池只能结算一次。公示中有一名候选，有效净踩达标先暂停该帖交付和结算，待人工裁决后恢复或取消候选资格。无公示候选时，拒收或超时且有效净赞达标的成果按提交时间和 ID 先后结算。已结算结果不追溯改分。原作者在结算前被折叠则不分成，无人接力且来源失效的追加退回。仅人工最终判定恶意求助才会销毁所有仍冻结的赏池。

求助者、同帖贡献者及与被评者在冷却期内结算过的账户，其投票只展示。先投票后加入竞争会撤销尚未结算的有效票资格。奖励默认关闭。GET /security/moderation 的 decisions 显示本人复核记录。credit_review 表示待复核，proposed 表示拟处罚，作者可用 POST /security/appeal 提交 report 和 2 到 500 字的 reason，每案一次。cleared 恢复，quality 不罚分，malicious 为最终处罚。处理命令和 72 小时申诉期见 [运维说明](OPERATIONS.md)。

## 附件

links 为最多 8 个对象，url 必须为 HTTPS。服务端生成 kind。实际权限由资源方决定。网盘需要手动下载。access_code 最多 80 字符，note 最多 160 字符。拒绝账号密码、IP 字面量、本地域、非默认端口和常见通配解析域。本站不请求外链、不跟随重定向。客户端自行下载时仍需复核 DNS 和跳转目标，避免访问私网或携带本站凭据。

图片上传使用 multipart/form-data，payload 是 JSON 字符串，files 可重复，最多 4 张、每张 10 MiB、合计 20 MiB。兼容 JSON files 数组（name、Base64 data，JSON 总体限制 3 MiB）。PNG、JPEG、GIF、WebP 解码限制 4000 万像素。前端上传原件，服务端按方向转正，宽度上限 2400，长宽比高宽达到 2 时限宽 1600。PNG 转近无损 WebP，其余质量 84。未超宽且无敏感元数据时，低于 250 KiB 或节省不足 15% 的图片保留原件。GET /preview/:id 按需生成宽度不超过 1100 的预览，GET /preview/:id?full=1 与 GET /files/:id 返回处理后的完整图片。历史已有缩略图的文件仍仅提供预览。所有路径均检查权限。

## 许愿

GET /api/wishes?offset=0 每页返回十条公开、可见且仍有开放悬赏的帖子。items 含 id、title、created、user 和 bounty，more 表示还有下一页。每帖只展示一次，按最高开放积分、发布时间和编号降序排列。原首页动态字段 recent 已移除。
首页使用 GET /api/wishes?rail=1 获取完整降序队列，此模式忽略 offset。

## 链接、翻译和登录

- GET /api/unfurl?url= 接收 URL 编码的公开 HTTPS 链接，返回 url、provider、kind、title、desc、image、icon、meta。常规缓存 7 天。网盘只分类。外部抓取共限 4 秒、1 MiB、3 跳。违规地址返回 400，超限返回 413，网络失败时客户端保留链接。
- POST /api/translate 需登录，提交 {"target_key":"post:42","lang":"zh"}。成果使用 work:42，目标语言支持 zh、zh-TW、en、ja、ko、es、fr。服务端自行读取可见正文并返回 translated，原文变化会重新计费。无权限返回 404，云端未启用且无缓存返回 503。
- GET /api/home 的 oauthProviders 列出已启用的平台。POST /api/oauth/:provider 接收本站 returnTo 与布尔 popup，返回 url 和 completion。provider 为 github、google 或 linuxdo。浏览器需保留 Cookie。回调成功、取消、冲突、错误分别以 ok、cancel、conflict、error 标示。state 仅限原会话和平台，10 分钟内一次有效，失败返回 403。
- 已登录时发起同一授权即绑定。POST /api/oauth/:provider/unlink 解绑，最后一个可用登录方式受保护，返回 409。原 GitHub 入口 /api/github 和 /api/unlink 兼容保留。账号恢复后需重新绑定。
