# API 契约

## 自用版社群运营（阶段 1.2–1.6）

以下路径以 `/api/v1` 为前缀。按 [迁移说明](../architecture/database.md#self-16) 升级后使用。接口字段、分页和错误以生成的 OpenAPI 及客户端为准。

| 入口 | 接口及边界 |
| --- | --- |
| 社群开户 | 平台通过 `/admin/community-openings` 按权限控制入口、代开、审核与查询。分页前可组合名称 `q`、开通方式 `channel`、状态及有权访问的订阅队列 `billing`。只读状态权限仅按脱敏名称匹配，不返回负责人或财务资料。已开通社群展示现任负责人。小程序会员通过 `/community-openings` 申请及查看本人记录。自主审核通过只到待付费。 |
| 社群登录 | 小程序通过 `/office/password` 设置电脑密码。电脑通过 `/office/login` 或 `/office/code` 和 `/office/poll` 获得社群专用令牌。扫码者通过 `/office/preview` 核对再 `/office/confirm`。旧账号关联使用 `/admin/office-binding`，需要近期平台登录、手机确认和原电脑会话复核。 |
| 社群管理 | 两端通过 `/office/communities` 获取授权社群，按 `/{id}/chairs`、`/{id}/handovers`、`/{id}/policy` 操作。交接通知使用本人 `/office/handovers`，人工登记及复核使用 `/admin/handovers`。平台管理员写入必须使用平台会话及 CSRF 令牌。 |
| 管理员选人 | 本群会长管理员通过 `GET /office/communities/{id}/candidates` 查询可任命的本群成员。支持 `search`、`offset`、`limit`，每项只返回姓名 `name`、平台用户编号 `number` 和社群会员编号 `communityNumber`。选定后用平台用户编号调用 `/{id}/candidate?number=…` 复核，任命仍走原有 `delegates` 或 `chairs` 接口。 |
| 管理员名单 | 本群会长管理员通过 `GET /office/communities/{id}/delegates` 按姓名或用户编号搜索，可用 `role=operator` 或 `role=assistant` 筛选。搜索为字面匹配。`total` 和 `operators` 分别是本次搜索匹配的管理员人数（不含会长）和运营人数，均在角色筛选和分页前计算。`items` 和 `hasMore` 按当前角色筛选结果返回。 |
| 会长与授权记录 | 同一社群下 `candidates`、`chairs`、`history` 均返回分页前的 `total`。仅负责人查询 `chairs` 时可获得本人发起、尚未过期且待接收的自主交接对象编号 `pendingNumber`。授权记录按已有权限快照提供 `beforeCount`、`afterCount`，无快照时省略，清空权限后为 0。 |
| 套餐日期提醒 | 会长看板总览及实时刷新沿用 `current` 中的 `area=service` 项。无下期且临近结束时显示「试用至」或「到期日」，宽限期和保留期分别显示「宽限至」「保留至」。原有服务到期日和订阅规则不变。 |
| 会员管理 | `/office/communities` 在电脑端会话返回操作者 `actorId`，供本地草稿按账号和社群分开保存。`POST /office/communities/{id}/work` 支持本群名单分页前按 `search` 字面匹配姓名或会员编号、按 `qualification` 筛选在册或普通成员。名单 `total` 和 `registered` 按搜索结果、资格筛选前统计。`titleNames` 中主职在前。详情 `target` 为会员 ID，按权限提示待审状态，只有对应审核人可获取 `pendingId` 和 `pendingSection`。 |
| 入群与在册审核 | `GET /admissions/{id}/queue?target=申请ID` 查询入群待审详情，`order=newest` 按新到旧排序，默认仍按先到先审。免费在册或缴费核对使用 `work`，此时 `target` 为申请 ID。队列按权限提示 `seatFull`、`defaultTitle`，行内的 `ownApplication` 和 `alreadyRegistered` 提示本人申请或在册状态已变更。提交时服务端重新核验资格、权限和名额。 |
| 社群日常管理 | `work` 的 `activity.list`、`activity.roster` 及 `activity.moderate` 可传 `activity` 复核当前社群的指定场次，各自只返回原权限字段。名单导出检查场次、名单、导出权和授权列，不含主要身份。收费在册审批前同一审核人须通过 `proof` 读取本群同一申请的凭证，缺少记录时返回 `PAYMENT_PROOF_REQUIRED`（409）。读取凭证不代表实际到账。 |
| 调整职务 | `GET /office/communities/{id}/title-members` 可用 `memberId` 指定本群在册会员，或按 `search` 查询姓名和本群编号。电脑端会长管理员可见职务的 `inUse` 和展示规则，仅分配权限保留目录版本。小程序和电脑端在此路径提交 POST 时均需本群 `members.title` 权限，一次最多 100 人。逐人核验在册资格和版本，同批全部成功才生效。职务权限不附带完整名单或联系方式权限。 |
| 成员访问 | `/office/spaces` 只列本人当前已加入且可用的社群。可按名称 `q` 搜索，最多 80 字，返回筛选后总数 `total` 及分页结果。列表和单群详情的 `titles` 保留简称前缀，`titleNames` 只含职务原名，均以主职务在前。公开发现使用 `/admissions/discover`，会员核对 `/admissions/preview/{ref}` 后显式提交 `/admissions/confirm/{ref}`，携带版本与本人确认。ref 为社群编号或邀请场景码。申请进度在 `/admissions/mine`，社群管理员通过 `/admissions/{id}/queue` 审核。 |
| 身份展示设置 | `/member-titles/mine` 返回本人可选择的在册社群，附带全名 `fullName`，已指定的社群优先排列。`/member-titles/favorite` 可指定或传空字符串取消。查看他人名片时不返回全名字段、本人偏好和社群编号，共同社群及可见性规则不变。 |
| 社群首页 | `/office/spaces` 和 `/office/spaces/{id}` 返回本群可见职务 `titles`、`canInvite` 和 `canViewRoster`。邀请与名单分别授权。`/office/spaces/{id}/roster` 分页要求当前已加入且有本群名单权限，返回群内编号、姓名、在册标记和允许展示的职务，不包含联系方式。 |
| 工作台 | 会长看板的实时概况含名额上限、剩余名额、服务状态及到期日。运营看板沿用既有授权，不带出会长专属服务资料。开通列表和订阅详情按同一服务状态规则计算。 |
| 邀请与退出 | `/admissions/{id}/invite` 生成可分享邀请码，`/code` 后缀用于微信出码，`/leave` 用于普通成员主动退出。社群邀请场景码与微信登录码分开处理，不将社群码当作平台邀请人。 |

新建社群内容可传 `visibility`。默认 `members`，仅在册范围为 `registered`。选择 `platform` 必须在开放模式下提交对应社群当前 `policyVersion`，异步图片审核完成后仍复核。切换私域时已有公开内容改为成员可见，再次开放不会恢复。活动报名条件另行核验。

## 自用版社群归属（阶段 1.1）

活动及商友圈列表、新建活动、发帖和发帖送审可传 `communityId`。新建指定社群的内容默认仅成员可见。再聚一次沿用来源社群及范围，禁止跨群复制。编辑帖子不可变更归属。活动要求本群正式在册，发帖要求已加入。不同社群的相同创建请求号分别去重。同一帖子图片异步审核完成时重新校验入群状态。

平台列表仅取公开内容。指定社群的列表先按该群和当前访问者可见范围过滤，再分页。详情、评论、名单、图片等按资源实际归属鉴权，私域请求需要携带个人登录令牌，无权查看时返回 404。未指定社群的旧端沿用原平台发帖与默认组织发起活动的入口。详见[数据关系及兼容规则](../architecture/database.md#self-11)。

## 小程序发布内容审核

小程序的活动发布及公开编辑、海报文案、圈子图文及评论、活动评论点评、参与者可见的报名填写项、昵称和名片文案，由业务 API 在写入可展示内容前调用微信文本安全检测。主动私下提供的手机号、联系方式和缴费凭证沿用各自的权限规则。

- 文字、图片判定不通过时返回 `422 CONTENT_REJECTED`。上游服务不可用时返回 `503 CONTENT_CHECK_UNAVAILABLE`，发布保持原状态。
- 新建带图活动和圈子帖子使用 `/media/covers/for-review` 或 `/circle/images/for-review` 暂存图片，然后调用 `/activities/:id/publish-for-review` 或 `/circle/posts/publish-for-review` 提交一次。服务端持久化审核状态，所有引用图都通过后自动公开。作者从 `GET /publication-reviews` 或 `GET /publication-reviews/:id` 查看状态，以 `POST /publication-reviews/:id/replace` 提交指定的图片序号和新的暂存引用。序号从零开始。失败后可以通过 `POST /publication-reviews/:id/retry` 重试同一份提交。活动失败后编辑再送审，默认请求键沿用活动 ID，草稿快照已变化时更新原审核记录并重新排队。
- 头像、现有公开内容编辑使用原上传审核入口。首次送审返回 `409 CONTENT_REVIEW_PENDING` 时可保留同一图片重试。微信待审取图和回调继续使用受控的媒体地址。
- 微信消息推送选择 **JSON** 与 **安全模式**。回调地址为部署的 HTTPS 域名下 `/api/v1/wechat/content/callback`。配置 `WECHAT_CONTENT_CALLBACK_TOKEN`、`WECHAT_CONTENT_CALLBACK_AES_KEY` 及 `WECHAT_CONTENT_MEDIA_ORIGIN`，取图入口为该 HTTPS Origin 下的 `/api/v1/wechat/content/media/:attempt`。取图路径只对待审文件在短有效期内返回内容，回调校验签名、AES 密文和 AppID。
- 上线前在提审环境执行 `0040_wechat_content_safety_images` 和 `0041_publication_reviews`，用合成文字和图片验证微信服务实际返回、回调和公众读取顺序。视频发布与视频审核独立安排。

## 协议草稿、发布与用户同意

公开 `GET /platform/legal` 继续返回 `development` 及 `terms`、`privacy` 两份正文、标题和版本。首发前生产环境返回 503 `LEGAL_NOT_PUBLISHED`。已登录会员明确同意时，`POST /platform/legal/accept` 提交本人看到的两份版本；旧版请求返回 403 `LEGAL_CONSENT_REQUIRED`。

每份协议的 `body` 始终是可阅读的纯文本。富文本版本额外返回 `richBody`，由 `legal-rich-v1`、一个换行及 JSON 区块数组组成。草稿提交及历史正文使用同一编码，旧版纯文本仍可直接读取。区块支持段落、二三级标题、有序和无序列表，文本片段可设置加粗和 HTTPS 链接。服务端在保存草稿时校验结构和链接，接口不接受 HTML 排版。

后台接口使用管理员会话，写操作同时校验 Origin 和 CSRF。下表路径均相对于 `/api/v1`。

| 接口 | 权限与用途 |
| --- | --- |
| `GET /admin/platform/legal` | 普通管理员、超管读当前版本和共享草稿。无草稿时 `draft=null`。 |
| `PATCH /admin/platform/legal/draft` | 普通管理员、超管提交 `baseVersion`、`draftVersion`（首次为 null）、`termsBody`、`privacyBody`。每份正文最多 20000 字符。保存后公开版本不变。 |
| `PUT /admin/platform/legal` | 超管按 `baseVersion` 和已保存的 `draftVersion` 发布两份正文；过期编辑或发布返回 409 `LEGAL_VERSION_CONFLICT`。 |
| `GET /admin/platform/legal/history?offset=0&limit=20` | 普通管理员、超管按新到旧分页查看已发布版本的两份正文、编辑人、发布人和发布时间。 |

## YJD-1 会员申请入口与组织说明

社群详情、选择组织和活动报名提示共用以下只读接口，路径前缀为 `/api/v1`。使用小程序 Bearer 会话，静默识别后即可阅读本人已关联且尚未在册的社群说明。跨社群公开招募范围待确认。

- 没有目标时，读取 `GET /membership-application/organizations?offset=0&limit=20`，返回 `{ items: [{ communityId, communityName }], hasMore }`，按社群 ID 稳定排序。空列表表示在上述范围内没有候选。
- 已知目标或选定后，读取 `GET /membership-application/organizations/:communityId`，在「申请成为在册会员」页用返回的 `communityName` 展示申请组织。该组织不存在、不在本人范围内或本人已在册均返回 404 `APPLICATION_ORGANIZATION_UNAVAILABLE`。无有效会话返回 401 `SESSION_REQUIRED`。
- 组织尚未配置会费时，详情的 `fee` 返回 `null`。有配置时返回 `mode`（`free` 或 `paid`）、`amountCents`（人民币分）和 `offlineInstructions`（线下缴费说明）。活动费用与社群会费独立。
- 收费时，申请页通过 `fee.paymentQrUrl` 展示当前 `communityId` 的收款二维码。该路径按组织重新校验读取权限。免费、未上传、图片缺失或无法解码时，该字段为 `null`，直接请求不可用的图片返回 404。切换目标时清除上一组织的码。
- 后台 `POST /admin/communities/:communityId/membership/payment-qr` 仅对已保存收费设置的组织开放，接收最大 2 MB 且可正常解码的 PNG 或 JPG。普通图片也可上传，图片内容由配置人员核对。

### 免费入会审核与收费入会核对

- 小程序以 Bearer 会话访问 `GET /membership-application/organizations/:communityId/application`。响应为 `{ application: null | { id, communityId, communityName, mode, status, amountCents } }`。模式为 `free` 或 `paid`，状态为 `pending_review` 或 `approved`。GET 和 POST 均返回本轮申请提交时的应缴金额（分，免费为 0）。已获批且仍在册可恢复该次申请。撤销在册后旧申请归档，GET 返回 `application: null`，可按当前设置重新申请。旧申请不再出现在待处理名单，凭证读取和审批返回 404。
- 同路径 `POST` 以组织已保存的模式为准。免费提交空对象 `{}`，收费提交 `{ mimeType, base64 }`，仅一张可解码的 PNG/JPG，最多 2 MB。组织未配置入会费用时返回 409 `MEMBERSHIP_FEE_NOT_CONFIGURED`。新申请要求资料完整、与目标组织关联且尚未在册。成功响应 200，`application` 始终存在。本人对同一组织重试返回已有申请，保留首次模式、金额和凭证。
- 自用版小程序在原 `POST /office/communities/:id/act` 中以 `target` 指定申请编号。`rejectFree` 要求 `members.free`，`rejectPaid` 要求 `fees.review`。只能处理本社群相应模式下本人以外的当期待审记录，`reason` 去除首尾空白后须有 1 至 500 字。拒绝处理时不改在册资格或款项。
- 当期未通过时，申请人本人查询返回 `{ application: null, rejection: { id, communityId, reason } }`。重提须在正常提交内容上增加 `reapplyAfterId`，值取本次 `rejection.id`。旧提交或错误轮次不能代替会员发起下一轮，状态不符时返回 409 `MEMBERSHIP_APPLICATION_CHANGED`。重提成功后原申请及凭证归档。会费看板应收只累计待审或已通过的有效收费申请，实收只累计已通过记录。
- `GET /admin/membership-applications/access` 返回当前后台会话在审核入口的 `canReview`。超管可审核所有组织，普通管理员仅可审核被明确授予申请审核权限的组织。`GET /admin/membership-applications/organizations` 按授权筛选后再分页，按 `GET /admin/membership-applications/organizations/:communityId` 取待处理名单。两个列表均支持 `offset`、`limit` 和 `mode`，省略模式默认 `paid`。免费申请金额为 0，收费凭证通过同组织路径的 `/:applicationId/proof` 读取。
- 同组织路径下的 `POST /:applicationId/approve` 校验后台会话、组织审核权限、来源及 CSRF。确认后在同一事务中记录审核人和时间，并置为本组织在册。重试保留首次审核信息。待处理名单、凭证和审核均按当前组织复核权限。
- 超管通过 `PUT /admin/communities/:communityId/membership/managers/:adminId` 分别设置 `canManageMembership` 和 `canReviewMembershipApplications`，只更新请求中提交的权限。`GET /admin/communities/:communityId/membership/managers?includeReview=true` 列出该组织拥有任一项权限的账号，省略参数时仍只列会费配置账号。新审核权限默认关闭。

## 第 61、62 项　头像功能区与商友圈未读

- `GET /members/:id/social` 读取当前关注和好友状态，`POST /members/:id/follow` 切换关注，`POST /members/:id/friend-request` 发起申请。收到的申请及处理使用 `/members/me/friend-requests`。
- `GET /members/:id/card?mode=simple|full` 区分简版与好友详版，好友详版字段通过本人名片设置逐项授权。好友二维码读取也需要详版权限。
- `GET /circle/posts?following=true` 只返回已关注作者的可公开内容。评论使用 `/circle/posts/:id/comments`，可按评论 ID 定位；回复记录提供被回复作者的公开名称 `replyToDisplayName`，翻页时也可直接显示。意向列表可按意向 ID 定位。
- `GET /circle/inbox` 按时间倒序返回未读，支持 `offset`、`limit` 分页，同时返回全部可见未读数 `total` 和 `hasMore`。读取列表不标读。打开对应评论或意向后使用 `POST /circle/inbox/:id/read`，好友申请使用对应申请标读接口。

## 第 56、60 项　成员管理授权与再聚一次

- 超管在 `GET /admin/members/:memberId/community-permissions` 分页查询目标会员已加入社群的有效权限，向同路径下的 `/:communityId` 发起 PUT，提交 `canViewRoster`、`canRecognizeMembers` 两个布尔值。允许认定须同时允许查看。变更记录与授权一同提交。后台写操作须使用现有会话、允许的 Origin 与 CSRF 令牌。
- 小程序用 `GET /communities/:communityId/me` 获取本社群能力，名单响应也包含 `canRecognizeMembers`。名单查看和在册认定分别按当前有效授权校验。旧字段 `isAdmin` 仍表示具备认定权限。
- 再次发起时，`POST /activities` 可带 `repeatOfActivityId`。服务端验证来源归属及新场次发起资格，新建独立活动与问题。客户端从原活动带入已确认的字段，重新填写时间，再走原有发布流程。

## 第 55 项　活动报名范围

创建和编辑活动使用 `registrationScope`，取值为 `all`（两者均可）、`registered`（仅本社群在册）、`unregistered`（仅本社群非在册）。创建时省略默认 `all`，编辑时省略保留原值。首次报名和取消后再报名都会检查当前在册身份；范围不匹配返回 `REGISTRATION_SCOPE_MISMATCH`。免费特邀码只影响报名费用。详情的 `registrationScopeEligible` 用于展示当前访问者的范围资格，最终结果由提交时的服务端校验决定。

## 第 41 项　我邀请的学友

本人资料详情支持选填 `industry`、`schools`（最多 20 项，每项最多 100 字）和 `hometownCityCode`。行业与学校按完整名称匹配，忽略全半角、首尾空白和英文大小写。家乡按市级代码匹配，保留既有家乡文字以供展示。旧版客户端保存相同家乡时保留原市码，改写家乡时清除旧码；旧文字资料在重新选定城市后参与同乡匹配。

完整资料会员访问 `GET /members/me/fellows` 时，分页的直接受邀者条目返回 `tags`（同行、同乡、同校）、`attendanceCount`（有效报名且实际到场）及 `organizedCount`（已发布且未取消）。场数口径与累计有聚榜单相同，包含零场的受邀者。未完善资料的受邀者保留匿名占位。邀请者摘要、人脉链路和公开名片沿用原来的字段范围。资料变动会在下次读取列表时重新匹配。

## 有聚榜单

`GET /members/me/leaderboard` 供资料完整的会员访问。可选参数 `period` 取 `month`（默认）或 `all`，`kind` 取 `attendance`（默认）或 `organized`。本月按北京时间自然月统计。参与榜以活动开始时间归月，每场有效报名实际标记到场计一次。发起榜以发布时间归月，每场当前处于已发布状态的活动计一次。下架为独立的审核状态，榜单仅展示会员汇总数。

返回 `{ items, month }`，本月返回 YYYY-MM，累计返回 null。每条仅含 `memberId/displayName/avatarUrl/count`，仅列资料完整且有对应记录的学友，按次数降序、同次数按会员 ID 升序，最多返回 20 人。

## 品牌及后台账号分页（2026-11-05）

- `GET /platform/brand`：公开、no-store，仅返回 `{ displayName, visible }`；默认有聚点/true。
- `GET /admin/platform/brand`：仅超管，返回上述字段及 `version`（未配置为0）。`PUT` 同路径接受1至30字非空名称、布尔显示开关及当前版本，要求Cookie、Origin、CSRF和超管身份；同事务保存与审计，冲突为 `BRAND_VERSION_CONFLICT`/409。
- `GET /admin/accounts`：仅超管，接受PageQuery（offset默认0、limit默认20且最大100），稳定按createdAt/id排序，返回 `{ items, hasMore }`；无权限不查询账号内容。
- 登录接口仍有每来源15分钟30次及数据库每账号5次失败锁15分钟。仅显式 `ADMIN_TRUST_LOOPBACK_PROXY=true` 并来自回环连接时采用XFF最右有效IP；部署要求见 `infra/deploy/README.md`，默认不信任转发头。
- 0018本机已授权执行；服务器尚未应用本轮变更。OpenAPI与客户端由实际路由生成，不能将生成契约视为上线。

## 品牌外观与合作小程序

- `GET /platform/brand` 保留原响应。新 `GET /platform/appearance` 返回品牌展示、四个 Tab 名称和按序公开的启用合作项。
- 超管 `GET/PUT /admin/platform/brand` 支持可选的 `appearance`，旧调用者省略时保留原配置；保存与审计同事务，沿用版本检查。
- 超管 `POST /admin/platform/brand/images` 接收 `base64/mimeType/purpose`，用途为 Logo（`logo`）或码图（`code`）。后台预览从同路径加 `/:id` 读取；公开图片 `GET /platform/appearance/images/:id` 只允许当前可公开配置引用的图片。上传保留原始字节。

## MCP 接入设置（管理端预留）

- `GET /admin/platform/mcp`：仅超管，返回 `{ enabled: false, ready: false }`。本期无总开关写入接口，也无对外 MCP 协议端点。
- `GET /admin/platform/mcp/partners`、`GET /admin/platform/mcp/audit`：仅超管，支持 `offset`、`limit`，返回 `items/hasMore/total`。
- `POST /admin/platform/mcp/partners`：创建停用且无任何授权的对接方。 `PUT /admin/platform/mcp/partners/:id`：保存带当前版本的独立搜索、详情权限。可选字段限 `location`、`fee`、`cover`、`description`；能力关闭时后端清空字段。写入要求 Cookie、Origin、CSRF 和超管身份，配置与审计同事务提交；版本冲突为 `MCP_PARTNER_VERSION_CONFLICT`/409。详见[产品规则与验收](../product/MCP接入设置.md)。

## 报名名单公开字段（第5项）

活动问题输入增加可选 `publicToParticipants` 布尔值，新建省略为false，编辑省略保留原值；问题输出包含该标记，报名表据此提前告知。手机号、微信号、二维码、邮箱等联系方式题目不允许开启，返回 `QUESTION_CONTACT_PRIVATE`；已有首次报名后false变true返回 `QUESTION_VISIBILITY_LOCKED`（409），关闭公开不改答案及题目内容。活动编辑的生命周期限制继续有效。

`GET /activities/:id/registrations` 接受可选Bearer，仍返回头像名称及分页信息，每个item新增 `publicAnswers: { questionId, prompt, value }[]`。仅完整资料且本活动有效报名者可取得当前页、当前活动的公开非联系方式非空答案；其他调用者返回空数组，活动下架返回空名单，活动取消不返回答案。发起人在公开接口没有额外特权，原管理名单不变。响应使用 `Cache-Control: private, no-store`，阅读名单不增加报名答案。0017已按授权在本机huiju执行并完成本地验收，远程未执行；部署前须单独授权并迁移，证据见实现日志。

## 我的学友与本人链路（第27项）

`GET /members/me/fellows?offset=0&limit=20` 返回 `inviter`、`items`、`total`、`hasMore`；仅完整资料会员本人直属邀请关系，列表按创建时间与ID稳定排序。摘要仅包含 `memberId/displayName/avatarUrl/canOpenCard`。平台根邀请者的名称返回“平台”，未完善人员返回匿名文案，两者的 ID 和头像均为 null，均不可点名片。

`GET /members/:id/connection-path?cursor=0&limit=20` 返回 `source/target/connected/totalNodes/nodes/edges/nextCursor`。本人端由服务端会话确定；nodes含绝对index及member摘要，edges的fromIndex→toIndex是实际邀请方向，每页包含与上一页末尾相连的边。cursor是下一节点索引，默认每页20，最大100；非任意层数上限。只有两条祖先链共同自然人连接才返回路径；仅共同平台根时connected=false、空路径。本人查询本人为单节点；服务层根目标404，当前平台根哨兵ID因不符合HTTP UUID校验会先返回400。

关系查询不写库、不建立身份或替换邀请。循环或断裂返回 `RELATIONSHIP_INCOMPLETE`（409），游客调用为 `PROFILE_INCOMPLETE`（403）；目标不存在为404。成功读完才可显示完整，失败/未加载不能冒充无关系。不支持客户端指定另一个起点或导出整树。

## 活动免费特邀码（第24项）

- `POST /activities/:id/special-invite-codes`：发起人提交 `{ phone }`（11位手机号），返回有效未使用原码或新码。
- `GET /activities/:id/special-invite-codes?status=all&offset=0&limit=20`：仅发起人列表，状态为unused/used/expired/paused，返回items/total/hasMore。仅脱敏手机号，已用行可带registrationId。
- `POST /activities/:id/special-invite-codes/verify`：完整资料会员提交 `{ code }` 预校验，仅自己的账号绑定手机号可通过；不占名额或消费。
- 原报名写入可带 `specialInviteCode`，事务内重新核验并消费；本人报名和发起人名单返回 `feeQualification: ordinary | invited_free`。公开名单不返回码或资格详情。

错误包括 `SPECIAL_INVITE_INVALID`（无效/异活动/手机号不符统一）、`SPECIAL_INVITE_USED`、`SPECIAL_INVITE_EXPIRED`、`SPECIAL_INVITE_PAUSED` 和 `SPECIAL_INVITE_UNAVAILABLE`。缺少服务端 `ACTIVITY_INVITE_KEY` 仅禁用特邀操作，不影响普通报名；该密钥是32随机字节的base64，保存于服务端配置并备份，不写入Git或客户端，不能直接更换使既有密文失效。码和手机号以AES-256-GCM加密，检索使用带用途隔离的HMAC摘要。日志不得记录原码、手机号或密钥。

码的有效截止取生成时截止与活动当前报名截止/开始时间的较早值；活动延期不会复活已过期码。下架或改免费期间暂停，恢复收费、正常上架且仍在有效期内才恢复；取消报名不恢复已用码。迁移0016执行状态见实现日志，不能把契约生成视为数据库上线。

## 活动图片（第25项）

活动写入支持 `imageUrls`（按顺序最多9张）和 `coverSourceUrl`（封面裁剪前原图，仅管理详情返回）。首图同步为 `coverUrl`，新封面须为本人已上传且有效的5:4图片；其余图片保留原比例。公开详情只返回展示图片，不返回裁剪源图。编辑省略图片字段保留原内容，显式空数组清空图片及原图；历史单封面兼容读取，不批量裁切。上传使用原有 `POST /media/covers`。

`0015` 新增可空 `activities.image_urls` JSON，保存 `{ urls, coverSourceUrl }`，兼容旧数组和空值。本机已授权迁移及回滚验收；其他环境使用新版本前须单独应用迁移。

## 智能活动推荐

有效会话且手机号、主动头像与主动名称均完整的会员才可使用；推荐成功每天10次，按完成时北京时间计次。规则见[专项需求](../product/智能活动推荐.md)，事务、隐私、过期及归因见[技术方案](../architecture/activity-recommendation.md)。实现与环境启用分开记录；本轮不执行迁移或真实付费模型调用。

| 方法与路径（均带 `/api/v1`） | 输入与用途 |
| --- | --- |
| `POST /ai/activity-searches` | `{ requestId: UUID, messages: string[] }`，1–12条用户输入，每条1–2000字符、总计最多8000字符；同标识同内容回读完成结果，不重复计次 |
| `GET /ai/activity-searches/:id?cursor=…` | 本人30分钟内的结果，每批最多3条；不调用模型、不计次 |
| `POST /ai/activity-searches/:id/impressions` | `{ activityIds: UUID[] }`，1–3个已下发且客户端实际展示的活动；重复上报幂等 |
| `POST /ai/activity-searches/:id/views` | `{ activityId: UUID }`，直接进入且成功加载详情后调用；返回 `{ sourceToken: string \| null }` |
| `POST /activities/:id/registrations` | 原报名输入新增可选 `recommendationToken`；有效来源在真实报名事务内记录转化，无效来源不改变报名资格 |

检索／续页返回 `status: results \| clarify`、`searchId`、`conditions`、`question`、`items`、`cursor`、`hasMore`、`remainingToday` 和 `expiresAt`。无匹配的正常 `results` 计一次；澄清、失败与翻页不计。结果和直接来源30分钟有效，效果明细保留90天；原始对话不落库。归因不接受客户端提供会员ID、剩余额度或活动排序。

检索默认查公开活动库；只有明确要求「可报名」时才按本人资格筛选。续页沿用该次范围，查看时只有当前仍可报名的活动才签发来源凭据。请求与响应结构不变。

## AI 活动草拟

`POST /api/v1/ai/activity-drafts` 使用会员 Bearer 会话，提交 `{ "idea": "活动想法" }`。服务端为调用安全限制输入为 1–5000 字，这不是产品定义的输入体验上限。服务端要求手机号、用户主动设置的头像与名称均齐备。成功返回 `draft`、`missingFields` 和 `nextQuestion`；`draft` 包含 `title`、`description`、`startsAt`、`endsAt`、`location`、`capacity`、`feeType`、`feeAmountCents`、`registrationDeadline` 和 `questions`。不确定的候选字段为 `null`，问题的 `type`、`required`、`options` 也可为 `null`；`coverUrl` 与 `consultationContact` 必须由用户填写。日期候选是带时区解析后的 UTC ISO 字符串。

对话中自由补充多个字段时可在同一请求中附加 `reply`，例如 `{"idea":"在创客厅，免费，限20人","reply":{"field":"location"}}`。字段 `field` 可取 time、location、title、description、fee、capacity。可选的 `date`（YYYY-MM-DD）和 `period`（morning、afternoon、evening）提供已确认的时段上下文。服务端返回本轮有依据的字段，其余为空；客户端仅合并有效补充。咨询联系方式在客户端单独填写。对话版可提交 conversation，包含已知聚会信息 known、最近问答 recent、待澄清字段 pending。响应的 nextQuestion 提供模型选择的字段、问法及建议选项，发布前仍校验草稿。首次生成与后续追问均不限每日次数。

`AI_NOT_CONFIGURED` 为 503，`AI_GENERATION_FAILED` 为 502，`AI_TIMEOUT` 为 504；资料不完整为 `PROFILE_INCOMPLETE`。草拟接口不创建活动，也不保存原文或模型原始回复。部署前需配置 `AI_PROVIDER=agentishere`、`AI_BASE_URL` 与仅后端可见的 `AI_API_KEY`，并在目标环境应用 `0006` 与 `0007` 迁移；未应用所需迁移时新接口实现不可用。`0007` 已在本机开发库获授权执行，其他环境须分别确认。新增 `AI_GENERATION_IN_PROGRESS`（409，已有生成）、`AI_GENERATION_EXPIRED`（409，预留过期）、`AI_BUSY`（429，当前生成并发已满）。外部调用位于事务外，详见技术设计。

本地验证更新（2026-09-30）：`0006` 已于 2026-09-29 获授权应用于本机开发库，真实模型及微信工具模拟身份的生成→编辑页回填链路已通过；未保存或发布测试活动。真实微信、真机与真实库并发限额未验收，详见[技术设计](../architecture/ai-activity-draft.md)及[实现日志](../implementation-log/2026-09.md)。此状态不代表其他环境已配置或迁移。

`openapi.json` 从 NestJS 实际路由生成，`packages/api-client/src/generated.ts` 由该文件生成。执行仓库根目录的 `corepack pnpm api:generate`；不要手工修改生成文件。运行步骤与当前验证范围见[本地工程基线](../architecture/engineering-baseline.md)。

日常检查使用 `corepack pnpm api:check`：构建 API 后在临时目录导出并比较两份产物，忽略 CRLF 行尾差异，有漂移或缺失时返回非零，不覆盖当前改动。确认接口变更后再执行生成命令。相关消费者边界见 [api-client 规则](../../packages/api-client/AGENTS.md)。

## 最小业务链路接口

所有路径带 `/api/v1` 前缀，JSON 字段以生成客户端为准。成功的 POST 返回 HTTP 200；错误响应为 `{ code, message, requestId }`，不会返回数据库错误或微信凭据。

| 方法与路径 | 用途 |
| --- | --- |
| `POST /auth/wechat/identify` | 静默提交 `code`、首次入口可选 `inviteCode`；新身份创建游客并固定邀请，已有身份恢复会话；不记录协议同意，返回 `token`、`expiresAt`、本人 `member` |
| `POST /auth/wechat/session` | 兼容显式登录：提交 `code`、可选 `inviteCode` 和当前两份协议版本，身份与会话处理相同，另记录明确同意 |
| `GET /auth/session`、`DELETE /auth/session` | 查询本人会话或撤销当前会话 |
| `POST /members/me/phone` | 提交微信手机号授权 `code`，不能提交手工手机号；已绑定后不可更换 |
| `POST /members/me/profile` | 提交用户主动设置的 `displayName`；保留等价 PATCH 路由 |
| `POST /members/me/avatar` | 提交 `mimeType` 和 `base64`，支持 2MB 内 PNG/JPEG；本地保存并更新本人头像 |
| `GET /activities`、`GET /activities/:id` | 公开活动列表、详情；列表每页10条，`offset` 翻页，`sort=upcoming` 按开始时间升序，其余按发布时间及创建时间倒序，`q` 搜索标题、介绍与地点；返回 `hasMore` |
| `GET /activities/:id/registrations` | 公开名单，仅返回会员名片定位 ID、当前头像和名称 |
| `POST /activities/:id/registrations` | 提交 `contactPhone`、`answers: [{ questionId, value }]`，报名或重新报名 |
| `GET /activities/:id/registrations/me` | 查看本人报名联系方式及答案；有记录返回200，本人尚未报名返回204（无响应体），鉴权等真实异常仍返回错误 |
| `GET /activities/:id/registrations/prefill` | 新报名时读取本人联系手机号和可复用答案，不用于编辑已提交报名 |
| `POST /activities/:id/registrations/me/answers` | 修改本人答案；保留等价 `PATCH /activities/:id/registrations/me` |
| `POST /activities/:id/registrations/me/cancel` | 取消本人报名，重复取消不重复释放名额 |
| `GET /members/me/registrations` | 查询本人报名及对应活动 |

受限请求携带 `Authorization: Bearer <token>`。公开列表不依赖会话；详情可携带有效会话以取得本人有权查看的咨询联系方式。携带失效令牌时返回 `SESSION_REQUIRED`，客户端应清理对应会话。手机号、主动设置头像、主动设置名称全部齐备才满足报名门槛；真实姓名不能替代。

微信小程序请求使用上表 POST 修改入口，避免依赖不受 `uni.request` 微信端支持的 PATCH 方法。两种入口使用同一 DTO、认证和业务服务，不存在宽松的专用权限通道。

活动 `registrationState` 为 `open`、`closed`、`full`、`cancelled`、`removed`；本人修改答案以报名截止为界，取消报名以活动开始为界。公开 `organizer` 仅含 `memberId`、`avatarUrl`、`displayName`，下架活动返回 `null`。活动咨询联系方式只返回给发起人或曾成功报名的会员，包括本人取消报名后的会员。公开活动列表每页10条；公开报名名单已支持 `offset/limit`，不再截断于前 200 条。

新报名预填返回 `{ "contactPhone": "13800000000", "answers": [{ "questionId": "<本场题目 ID>", "value": "某单位" }] }`，使用 `Cache-Control: private, no-store`。服务端通过 Bearer 会话识别本人，并核对资料完整度、目标活动报名状态及报名范围。首次报名使用当前绑定手机号；已有报名则按最近成功提交（含重新报名）的时间取该次联系手机号，后续取消及编辑答案不会重新排序。常用填写项逐项取本人其他场次同标记最近提交的非空答案，以本场题目 ID 返回。普通题及迁移前的同名题保持空白。接口不返回历史报名标识或信息来源。客户端遇到请求失败可保留绑定手机号默认值及空答案，实际提交仍由报名接口校验。编辑本场原有答案继续使用 `/registrations/me`，预填只影响新表单初值。

活动题目读写 DTO 可携带 `commonField: 'name' | 'company' | 'position' | null`。仅短文本题可以设置，每场每个标记至多一题。新题缺省为普通题。编辑旧题时省略该字段，题名和题型均未改变才保留标记；显式 `null` 可清除未锁定的标记。已经有报名的现有题目沿用报名后的锁定规则。历史问题快捷复用仍只返回普通题模板字段，不携带标记。

### 发起人与站内通知接口

以下接口需有效会员会话；活动管理接口只允许活动发起人，名单中的联系手机号和答案不进入公开名单接口。所有写操作均使用小程序支持的 POST。

| 方法与路径 | 用途 |
| --- | --- |
| `POST /activities` | 完整填写必填字段及问题后保存草稿，需完整资料。可选 `requestId` 为 UUID v4。同一发起人重试同次创建时沿用该编号，返回已创建的活动。需要修改已创建活动时调用编辑接口。 |
| `POST /activities/:id/edit` | 发起人保存编辑；已有报名后旧题内容及收费锁定，可新增私密题和调整顺序 |
| `POST /activities/:id/publish` | 发布草稿，再次校验资料、时间和必填信息；重复发布幂等 |
| `GET /members/me/activities` | 本人活动分页，支持服务端状态筛选和全量分类数量 |
| `GET /activities/:id/manage` | 本人活动完整管理信息，包括草稿、生命周期和锁定状态 |
| `GET /activities/:id/registrations/manage` | 发起人查看报名记录、当次联系方式及自定义答案；含已取消报名 |
| `POST /activities/:id/cancel` | 开始前取消并提交reason；快照、操作记录、当前报名者通知同事务 |
| `GET /members/me/notifications` | 本人站内通知分页，`unreadCount`统计全部未读，带`hasMore/total` |
| `POST /members/me/notifications/:id/read` | 本人通知标记已读，重复操作保留首次已读时间 |

活动写入使用`ActivityWriteInput`完整载荷。题目ID由服务端生成，新建不传ID；编辑既有题目保留ID。保存草稿同样要求完整必填字段。已发布活动开始后只允许修改咨询联系方式，结束后不允许编辑；过期草稿可重新设置未来时间后发布。取消或下架活动不可编辑。联系方式变化为当前有效报名者写入站内通知，不把联系方式直接放入通知内容。活动问题、取消与报名共用活动行锁。首笔报名后，已有题目的标题、题型、选项、必填和删除操作永久锁定（全部取消也不解锁），允许新增私密题和调整排序；服务端保留已有题目ID与历史答案关联。新增必填题不追溯修改已有报名，新报名与编辑答案使用当前全部问题校验。签到、阅读统计和评论审核接口见下文；后台活动下架/恢复入口与分层验证见下节。

### 本轮列表分页

公开报名名单、我的报名、我发起的、发起人私密名单、通知均支持 `offset`（默认 0）和 `limit`（默认 20、最大 100），返回 `items/hasMore/total`。使用时间和唯一 ID 稳定排序。我的报名和我发起的支持 `status` 分类，返回未受分页/筛选截断的 `counts`；`total` 表示所有分类总数，当前分类总数读 `counts[status]`。报名列表另返全量 `activeCount`。私密名单支持 `all/active/cancelled`，另返全量有效、取消、到场数，取消活动到场数为 0；问题答案按当前页批量查询。小程序触底追加，刷新或切换筛选重置第一页，追加失败保留内容，需显式重试。后台表格继续使用明确翻页。

### 后台活动下架与恢复

超管和普通管理员可调用，会员会话不可替代后台 Cookie。`GET /admin/activities?status=all|normal|removed&q=标题&offset=0` 每页 20 条，返回非草稿活动的内容、状态、总数和后续页标识。`GET /admin/activities/:id` 按 ID 返回同样的活动摘要，支持详情直达，草稿或不存在时返回 404。`GET /admin/activities/:id/operations?offset=0` 每页 20 条，返回活动操作及其原因、操作者和时间。

`GET /admin/activities/summary?offset=0&limit=20` 是基本管理员唯一可访问的业务读接口。仅返回非草稿条目的 `id`、`title`、`status`、`startsAt`、`endsAt`、`registrationCount`、`attendanceCount` 及分页 `hasMore`。报名人数沿用有效报名计数，到场仅统计有效且已标记到场的报名，取消活动到场为 0。

`POST /admin/activities/:id/remove` 与 `/restore` 均提交 `{reason}`（去空白后 1–1000 字），要求 Cookie、正确 Origin 和 `X-CSRF-Token`。后台服务核对账号与会话，活动模块锁活动行后只修改 moderation 轴，同事务写操作记录及当前有效报名者的站内通知。重复目标状态不重复留痕/通知；草稿拒绝；恢复不修改生命周期、时间、名额或报名记录。后台不增加签到或代取消权限。接口/替身测试属于 L1，真实数据库及浏览器验收另行记录。

### 后台场次报名导出（YJD-3）

- `GET /admin/activities/:id/registrations/export-options` 返回 `columns: [{key,label}]` 和可选的 `imageAvailable`。服务端支持图片导出时返回 `true`，旧版本缺省时客户端仅提供 Excel。固定字段为 `displayName`、`memberNumber`、`contactPhone`、`status`、`attended`、`registeredAt`、`cancelledAt`、`attendedAt`，题目字段以 `question:<题目 ID>` 标识，按该场次题目顺序返回。
- `POST /admin/activities/:id/registrations/export` 接收 `{status, columns}`，要求后台 Cookie、Origin 和 `X-CSRF-Token`。`status` 支持 `all`、`active`、`cancelled`。请求至少选择一列，未知字段、其他场次题目和重复列返回 400。超管与普通管理员沿用现有活动管理范围；草稿、匿名及基本管理员均不得导出。
- 文件为 `.xlsx`，使用 `Content-Disposition` 下载，并设置 `private, no-store`。表头按请求列顺序写入，行按报名时间和 ID 倒序，覆盖全部匹配结果。手机号、编号、自定义答案以文本写入，日期文本采用北京时间。答案来自本场次各报名记录，未作答单元格为空。
- `POST /admin/activities/:id/registrations/export-image-data` 使用同样的 `{status, columns}`、后台 Cookie、Origin 和 `X-CSRF-Token`，响应设置 `Cache-Control: private, no-store`。返回 `{filenameStem, headers, rows}`，其中 `filenameStem` 是经过文件名清洗的「活动名-报名名单」，无扩展名；`headers` 是所选表头；`rows` 是按相同规则生成的全部匹配行，单元格为字符串或 `null`。后台页面据此分页绘图，每张图重复表头。无匹配报名时 `rows` 为空，表头仍按所选列返回。

### 活动封面上传

`POST /media/covers` 接收 `{base64, mimeType}`（PNG/JPEG、最大2 MiB），要求登录且资料完整，返回 `{coverUrl}`。复用头像完整解码校验，拒绝格式伪装、损坏和超过16,777,216像素的图片。`GET /media/covers/:name` 匿名读取受控文件名，响应固定图片类型和 `nosniff`。

文件保存在API工作目录 `.local-uploads/covers`，可通过 `LOCAL_COVER_DIRECTORY` 指定；默认目录已被忽略，不提交图片。数据库仅保存相对路径，保存活动时校验本地文件存在且由本人上传；既有HTTPS封面地址保持兼容。上传成功不自动修改活动，仍需保存草稿或保存修改。当前不自动清理未保存或被替换的图片，正式部署前需要持久化目录与备份方案；没有接入云存储。

### 本地资源与配置

头像返回 `/api/v1/media/avatars/<随机文件名>`；客户端按当前 API 源解析相对路径。文件保存在 API 进程目录下 `.local-uploads/avatars`，可由 `LOCAL_AVATAR_DIRECTORY` 指定路径；不会发送至对象存储或生图服务。上传仅用于会员主动选择的头像，PNG/JPEG 签名、格式白名单和大小在服务端检查，返回图片使用固定媒体类型及 `nosniff`。

正常服务端需要 `WECHAT_MINIAPP_APP_ID`、`WECHAT_MINIAPP_SECRET`；缺失返回 `WECHAT_UNAVAILABLE`，不回退到模拟登录。另有用户明确启用的独立本地测试服务，见[脚本说明](../../scripts/README.md)。平台根节点不存在时返回 `PLATFORM_NOT_READY`，应用启动不会创建根节点或业务数据。会话有效期由 `MEMBER_SESSION_TTL_SECONDS` 控制（默认 604800 秒，允许 60–2592000），并发有效会话数由 `MEMBER_SESSION_MAX_ACTIVE` 控制（默认 5，允许 1–20）；数据库仅保存随机令牌的 SHA-256 摘要，达到上限后撤销较早会话。

### 显式数据库测试边界

普通 `test` 不加载 `.env`，真实数据库测试默认跳过，跳过不算验收通过。当前显式测试目标为用户已授权的本机 `127.0.0.1:3306/huiju`：`flow-concurrency.spec.ts` 使用 `HUIJU_DB_TEST=local-concurrency`，`flow-database.spec.ts` 使用 `rollback`，新增 `organizer-database.spec.ts` 使用 `organizer-rollback`；均需独立传入 `TEST_DATABASE_URL`，不回退开发连接、不建库、不建表、不迁移。发起人测试以外层事务回滚校验发布、名单权限、字段锁、取消快照及站内通知，不计为微信验收。

并发测试用真实多连接检查首次邀请固定、最后名额竞争、重复报名、重复取消与复用原报名记录；只替换微信外部凭证交换。测试以本次 UUID 和专属 `appId` 清理自己创建的数据，在 `finally` 关闭连接并核对相关表测试前后数量。事务回滚测试和多连接提交测试是不同证据，不能互相替代。


## 阅读留痕与统计

商友圈帖子（0024）：

- 帖子列表和详情的 `readSummary` 包含去重人数 `total` 和最近两位读者 `recentReaders`，供卡片直接渲染。
- `POST /circle/posts/:id/views` 接收本次详情打开的 `eventId`。同次打开重试复用该 ID，重新进入生成新 ID。
- `GET /circle/posts/:id/readers?offset=0&limit=20` 返回 `items,total,hasMore`。名单按最近阅读排序，公开展示当前头像、名称；仅作者响应含个人 `readCount`、`lastReadAt`。

活动：

- `GET /activities` 的每张活动卡片包含 `readerCount`，与对应活动公开读者名单的 `total` 使用同一统计口径。同一会员多次阅读只计一人。

- `POST /activities/:id/views`：可选会话；UUID v4 `eventId`、`visitorId`。只在详情成功打开后调用，重试与身份就绪沿用 eventId。同事件幂等；已绑定其他身份时返回 `VISITOR_CHANGED`，换新访客/事件后重试一次。
- `GET /activities/:id/readers?offset=0`：公开，40条分页 `{items,total,hasMore}`；items 仅 `memberId`、当前 `avatarUrl` 与 `displayName`，同会员一次、最近阅读优先，不包含阅读时间或联系方式。
- `GET /activities/:id/view-stats`：发起人专属 `{views,visitors,conversionRate}`，转化率为百分数，无浏览时 null。
- 依赖 `0003_activity_reading.sql`；2026-09-27已授权应用于本机开发库，真实回滚测试和微信工具本地模拟身份验收完成；真实微信及真机未验收，证据见实现日志。


## 个人资料与会员名片（2026-09-27）

- `GET/POST /members/me/profile-details`：本人六项补充资料（真实姓名、邮箱、家乡、简介、资源、需求）。POST提交完整六项字符串，空字符串清空；不接受绑定手机号、邀请关系或身份字段。
- `GET/POST /members/me/card-settings`：本人七项展示开关，缺省全部关闭；POST必须提交七个布尔值。
- `GET /members/:id/card`：登录且资料完整才可访问，头像/名称固定返回，未开启的字段完全不出现在响应中。本人访问同样按展示设置组装；本人私密资料从前两接口读取。平台根和不存在会员返回404。
- 公开活动发起人、报名名单、阅读名单增加`memberId`供名片路由定位；名单本身仍不返回私密资料、阅读时间或报名答案。
- 名片预览在页面内存按未保存开关过滤，不把私密值放入路由或持久缓存。关闭字段不会删除本人原始资料。

## F06 开发接口（2026-09-28）

- POST /activities/:id/registrations/:registrationId/attendance：仅发起人，幂等标记有效报名到场。
- GET/POST /activities/:id/comments；GET /activities/:id/comments/mine；GET/POST /activities/:id/reviews。正文content 1–2000字，点评score为1–5整数。
- POST /comments/:id/edit、/delete；POST /reviews/:id/edit、/delete：仅本人；编辑不解除隐藏，删除为软删除。
- GET /activities/:id/feedback-context：公开资格提示及当前会员自己的点评；GET /activities/:id/reviews/stats仅发起人。
- 公共列表offset分页40条，返回items/total/hasMore。名片字段不随评论泄露。管理员隐藏使用下述独立后台接口。
- 0004已于2026-09-28获单独授权并应用，真实数据库回滚测试与微信工具本地模拟主流程证据见实现日志12:34；不计真实微信或真机通过。

## 后台登录、运营账号和评价审核

以下均位于 `/api/v1/admin`，只接受独立 HttpOnly Cookie 后台会话，不接受会员 Bearer 令牌。写接口校验配置的 Origin；登录之外的写接口还要求 `X-CSRF-Token`，令牌从登录或当前会话响应读取。首次登录或重置密码后可直接使用后台，不强制改密。

| 方法与路径 | 用途 / 权限 |
| --- | --- |
| `POST /auth/login` | 账号密码登录，返回 account 与 csrfToken，Cookie 交付会话 |
| `GET /auth/session` | 当前账号及 CSRF，不返回密码或会话令牌原文 |
| `POST /auth/password` | currentPassword/newPassword，自改成功后全部会话失效，必须重新登录 |
| `POST /auth/logout` | 撤销当前会话并清 Cookie |
| `GET /accounts` | 超管读取账号列表，仅返回安全字段 |
| `POST /accounts` | 超管创建普通或基本管理员，接收 username/displayName/temporaryPassword 及可选 role，省略 role 仍为 operator |
| `PUT /accounts/:id/role` | 超管设置非超管角色 operator 或 basic；变更时撤销目标旧会话并记录审计 |
| `POST /accounts/:id/reset-password` | 超管重置非超管临时密码，撤销旧会话 |
| `POST /accounts/:id/status` | 超管按 active 启停非超管账号，撤销旧会话 |
| `GET /feedback` | 两角色可读，kind=comment/review、status=visible/hidden/all、offset，40条分页 |
| `POST /feedback/:kind/:id/hide` | 两角色可直接隐藏，reason 必填1–500字，原子记录操作人/原因/正文快照 |

审核列表返回活动标题、作者名称、正文、可空分数及隐藏时间/原因/操作人，不额外加载会员私密信息。本人删除的内容不在待审核列表出现。重复隐藏幂等，不能覆盖首次原因，也无恢复隐藏接口。

生产 `ADMIN_ORIGIN` 为后台 HTTPS origin；本地开发需显式 `ADMIN_ALLOW_LOCAL_HTTP=true` 且 origin 为回环 HTTP。浏览器与 API 同源（本地通过 Vite `/api` 代理）；不放开通配 CORS。0005已于2026-09-28获授权应用于127.0.0.1:3306/huiju，两套真实库回滚测试通过且无残留。随后已创建超管与验收运营，完成浏览器登录及普通运营隐藏评论/点评的本地验收；账号停用浏览器验收仍暂缓，后台会员页面完整交互未验收，详细边界见当月实现日志。


### 后台会员查询

- `GET /api/v1/admin/members`：两类后台角色均可查询，q 按编号／用户名称／真实姓名／绑定手机号作字面包含搜索；profile=all/complete/incomplete，inviterId 按直接邀请人筛选，offset 为 0–100000 整数，每页 40 条。平台根节点不在会员列表。
- `GET /api/v1/admin/members/:id`：完整资料、邀请码、直接邀请人和直接受邀人数；无修改入口，不受普通会员名片公开开关限制。缺失会员或平台根节点详情返回 404。响应不含微信标识、会话或凭据，使用 no-store。
- 当前切片不含活跃度、行为时间线和导出；不代表 F08 全部完成。

2026-09-28：本人发起活动列表 GET /members/me/activities 增加 total，统计该会员全部活动（含草稿等状态）；items仍最多100条，供我的页展示准确总数。

2026-09-28：站内通知列表增加 unreadCount，统计当前会员全部 readAt 为空的通知，不受列表最多100条限制。我的页进入或返回时刷新该值，正数显示红色数量角标（超过99显示99+），零时隐藏。

## 学友圈核心接口（2026-09-30 后端阶段）

前缀 /api/v1：GET /circle/posts（category/offset/limit，匿名）、GET /circle/posts/:id（匿名/可选会话）、GET /circle/mine、GET /circle/posts/:id/manage、POST /circle/posts、POST /circle/posts/:id/edit、POST /circle/posts/:id/end、POST /circle/posts/:id/intents、GET /circle/posts/:id/intents、POST /circle/images、GET /circle/images/:id。

写入帖子使用 CircleWriteInput，意向须明确 phone + requestId。公开接口不返回联系电话；意向列表仅作者可读。图片上传复用 AvatarInput 解码约束，发帖仅接受0–6个本人 imageIds。

后台 GET /admin/circle/posts、GET /admin/circle/posts/:id/operations，以及 POST /admin/circle/posts/:id/remove|restore。处置须 reason、既有后台会话、精确 Origin 和 CSRF，操作与记录同事务；通知、举报未实现。OpenAPI 和 api-client 已生成并比较一致。开发库尚未执行0008，因此页面接入前不能视为当前3001服务已支持这些表。


## 2026-10-04 后台运营与平台配置

- `GET /admin/analytics`：7／30天看板；`/members`分页筛选、`/members/:id/events`分页行为记录、`/export`仅安全字段CSV。
- `GET /admin/activities/:id/report`、`/registrations`：任意活动统计与私密报名数据（仅后台）；无管理员签到写入口。
- `GET /platform/content`公开文案与本人编辑权限，会员使用`POST /platform/content`保存；后台使用`GET/PATCH /admin/platform/content`及分页`/content/history`。只有超管可使用`/admin/platform/editors`管理编辑人员。
- `GET /platform/legal` 的发布和首发前行为见[协议草稿、发布与用户同意](#协议草稿发布与用户同意)。兼容显式登录提交 `termsVersion`、`privacyVersion`；微信交换前校验，事务内记录同意。静默识别保留原行为。手机号、名称、头像和补充资料写入均校验本人已同意的版本。
- 数据表由0010迁移提供，执行须单独授权；主体、联系方式和正式协议正文仍待补充。


### 活动介绍格式与报名须知（2026-10-05）

活动写入和读取DTO新增可选可空`descriptionDelta`、`registrationNotice`。Delta为`{ops:[{insert:string,attributes?:{bold?:boolean,italic?:boolean,underline?:boolean,list?:'ordered'|'bullet'}}]}`，最多1000片段／10000纯文本字（容许编辑器额外终止换行）。服务端重新提取description，拒绝对象嵌入和未知格式；须知最多500字，空白存null。省略字段的旧客户端兼容规则见数据库设计；开始后只允许咨询方式变化，下架公开响应隐藏正文Delta与须知。所选地图地址仍使用location。契约更新不代表0011已应用或微信能力已验收。


2026-10-19 游客／会员身份更新：`members`、`MemberDto`、编号等内部名称保留，产品身份由 `profileComplete` 判定；未完整为游客，完整为会员，无新增数据库状态或迁移。静默身份不默认勾选协议；填写资料时通过既有 `POST /platform/legal/accept`，携带 Bearer 和 `termsVersion`、`privacyVersion` 显式保存同意。AI 找活动的创建、续页、展示与查看事件均要求完整资料，游客返回 `PROFILE_INCOMPLETE`，不预留额度或调用模型；旧“仅登录即可”例外已撤销。

### 本人历史报名填写项

`GET /members/me/activity-question-history?offset=0&limit=20`：要求有效会话且手机号、主动头像、主动名称完整。仅查询本人已保存活动中的填写项（含草稿），按最近活动保存时间排序；名称、题型和选项完全相同的配置在分页前去重，默认每页20条、最多100条，返回`{items:[{prompt,type,options}],hasMore}`。

不返回报名答案、联系方式、原活动/问题ID或必填设置。仅点弹层“保存填写项”尚未持久化；成功保存活动后才可跨活动复用。当前历史来自活动已保存配置，不额外保留已被所有活动删除或替换的旧配置快照。复用后只修改当前活动的副本，当前必填设置不被覆盖。

### 个人资料微信信息与个性标注（0013，本地迁移与事务验收完成）

- profile-details输入增加可选wechatId（100字符）/personalTag（50字符）；空白清空，旧客户端省略则保留，响应增加这两项及wechatQrUrl。二维码URL不能通过资料表单指定。
- card-settings增加showWechatId/showWechatQr/showPersonalTag，默认false，旧客户端省略不覆盖新开关。名片只返回主人开启的字段；微信号/个性标注未填写前端不占位。三项均不影响资料完整度。
- POST /members/me/wechat-qr沿用base64/mimeType输入，只接收实际可解码PNG/JPG、最大2MB，立即保存本人图片引用；DELETE同路由移除本人引用。两者返回{wechatQrUrl}，不删除磁盘历史文件。
- GET /members/:id/wechat-qr返回二进制，需Bearer；本人可查看，他人需完整会员且主人开启showWechatQr。每次重查权限与引用；关闭公开或移除后旧链接无权访问。响应private/no-store、nosniff。图片不挂在公开media路由，LOCAL_MEMBER_QR_DIRECTORY默认.local-uploads/member-wechat-qr。
- 客户端仅向当前API环境的此固定路由发送鉴权，下载临时文件用于展示/点击放大；不会把Bearer发往任意图片URL。上传/下载/预览隔离换号、迟到结果。
### 首页广告与介绍内容（0014）

公开GET /advertising/ads?placement=activity|circle|assistant&offset=0&limit=20，返回items/total/hasMore，只含广告与介绍均已上架条目；按sortOrder、createdAt、id排序。GET /advertising/introductions/:id仅返回公开字段及展示图片，草稿/下架404。GET /advertising/background只返回imageUrl，不返回版本或源图字段。

后台/admin/advertising提供ads与introductions分页查询、创建、按ID读取/PUT更新及POST :id/status；GET/PUT background；POST images。角色沿用AdminService，所有写操作核对Origin/CSRF并审计；更新与状态操作携带version，冲突409不覆盖他人修改。普通会员Bearer不能代替后台Cookie。

图片purpose为source/wide/tall/detail，base64 PNG/JPG最大5MB、实际解码验证；wide强制3:1、tall强制2:1，去除元数据。原图通过/admin/advertising/images/:id鉴权读取，公开/advertising/images/:id拒绝source；本模块只接受已上传素材ID，不允许任意URL或会员私有媒体。上传JSON体积上限相应为8MB。源图与裁剪关系保留，后台管理员共用本模块素材池。

0014迁移包含5张新表；2026-10-28已获单独授权在本机huiju执行，远程未执行，验收情况见实现日志。无删除业务接口、不物理删除历史图、不含排期/用户投放/审批/智米。

2026-10-28比例调整：wide始终3:1、tall始终2:1；位置映射改为活动/助手使用tall，学友圈使用wide，我的背景校验wide。介绍封面仍校验tall，字段及接口不变。

### 活动海报接口

活动海报有读取、发起人生成 AI 候选和确认、生成本人专属码、解析 scene 五个接口，见[产品及接口合同](../product/活动海报与分享.md)。`feeAmount` 单位为分，基本信息直接读活动事实。解析时可以带当前登录凭据，按扫码人查看活动详情的权限校验，匿名仅限公开活动。成功只返回 `activityId` 和 `inviteCode`。确认和 AI 生成校验本人及完整资料，普通已识别游客可分享。

活动创建、编辑接口接受选填字段 `hostOrganization`（主办）、`organizingOrganization`（承办）、`sponsorOrganization`（赞助），每项最多60个字符。编辑时省略保留原值，显式传 null 或空白字符串清空。活动开始前，即使已有报名，发起人仍可修改这三项。活动管理详情和公开详情返回单位字符串或 null；已下架活动的公开详情隐藏署名。

海报读取接口返回上述三项及 `organizerName`（活动发起人当前公开昵称）。署名随活动和会员资料读取，独立于分享者、首次邀请来源及已确认的AI文案。启用前须先应用 `0020_activity_poster_organizations`，为 activities 表新增三个可空列，旧活动默认无单位署名。
### 我世界的活动卡片

`GET /members/me/activity-summary` 供已完善资料的用户读取本人活动摘要。左卡取本人有效报名中尚未开始、已发布且公开的最近一场，返回标题、时间及地点。右卡取本人最近发布且公开的活动，返回标题、有效报名人数及人数上限。没有对应场次时返回空值。
