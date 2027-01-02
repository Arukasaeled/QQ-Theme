# Orca QQ Social API v1

本文件对应当前 `core.mjs`、`community.mjs`、`tasks.mjs`、`devices.mjs` 与 `server.mjs`。Node HTTPS 服务和 Cloudflare Worker/Durable Object 共用同一业务事务。桌面主进程通过 `callSocial` 发 HTTPS 请求，渲染器只能使用受限 IPC。API 不提供任意文件路径、Shell、模型网关或原生 Orca Session 操作。

## 传输与鉴权

| 端点 | 约束 |
| --- | --- |
| `GET /health` | 返回 `{service:"orca-qq",version:1}`。不读取账号。 |
| `POST /v1/<action>` | `<action>` 只能是小写字母。请求必须为 `application/json`，不得带 `Origin`，正文最多 512 KiB。除 `login` 外必须带 `Authorization: Bearer <43 字符 token>`。 |
| `WSS /v1/live` | 只接受有效 bearer。客户端发送 `online`、`away`、`ping`，服务端返回 `pong`、`changed` 或关闭连接。推送不携带消息正文。 |

Node 服务至少 TLS 1.2。登录来源每分钟最多 60 次，`search` 和 `request` 每主体各 30 次，普通请求每主体 600 次，WebSocket 建连每主体 60 次。Worker 还受 Cloudflare 平台额度限制。成功响应为 HTTP 200 JSON，失败为 `{error}`。服务会话随机 32 字节、绝对有效期 15 分钟，服务重启会使 Node 内存会话失效。

### `login`、`logout` 与 `resume`

`login` 的 body 是 `{proof, device?}`。proof 为 `base64url(JSON).base64url(Ed25519 signature)`。受管端 proof 使用 `iss="orca-qq:managed"`，配对设备使用 `iss="orca-qq:device"` 并传入 59 字符的 Ed25519 SPKI `device`。两者都必须匹配固定 `aud`（完整 HTTPS origin）、非空 `sub`、UUID `nonce` 和不超过当前时间 60 秒的 `exp`。服务在 `proofs` 表中记录 nonce，重放返回 401。

可选 `resume` 是签发方签名的 18 位十六进制旧服务主体 ID。它只允许恢复同一外部主体的既有服务身份。服务库中不存在该 ID、或该主体已销户后重新注册时，返回 `identity_changed`，桌面必须清除自动连接偏好并要求手动连接。省略 `resume` 才允许手动登录创建新的服务身份。`logout` 使当前 bearer 失效并关闭其 live socket。

`erase` 只能由受管会话调用，body 必须精确为 `{confirm: <当前 18 位 service id>}`。配对设备返回 `managed_only`。有仍在有效写入租约的委托返回 `write_in_progress`。成功事务删除主体、设备、好友/拉黑/申请、其拥有的聊天和共享、其发布内容以及委托记录，第三方仍有有效资格的数据按域规则保留，引用只解除指针。提交后立即失效该主体所有 bearer 和 WebSocket。旧备份、已下载副本、原生 Session 与工作区不会被远程删除。

## 通用关系、设备与共享 API

所有主体从会话取得，调用者不能在 body 中冒充另一个主体。`peer` 是服务公开 ID，`request` 是调用方生成的非空幂等键，建议 UUID。以下操作都为 `POST /v1/<action>`。

| action | 输入 | 结果与事务规则 |
| --- | --- | --- |
| `state` | `{}` | 返回 `me`、`friends`（含 presence）、`blocked`、待处理 `requests`、待收 `invitations`、有效 `rooms`、`chats`、`groupInvites`、`tasks`、`paired/devices`。返回 `sessionSnapshots: true` 时桌面可发送会话卡片，旧服务可省略该字段。读取时重算当前期限。 |
| `profile` | `{name}`，最多 32 | 更新本人公开名称。 |
| `search` | `{peer}` | 返回公开 ID 与名称。被拉黑对象按 404 隐藏。 |
| `request` | `{peer}` | 创建或幂等返回好友申请 ID。双方必须非好友且未拉黑。 |
| `answer` | `{id,accept}` | 收件方接受时在同一事务写入双向 friends。 |
| `note` | `{peer,note,category}` | 仅本人可见的备注和分类，长度上限 40/24。 |
| `block` / `unblock` | `{peer}` | 拉黑会删除好友关系并撤销相关邀请、共享授权、直接聊天，解除拉黑不恢复旧权限。 |
| `delete` | `{peer}` | 删除好友关系并执行同样的访问撤销，但不建立 blocks。 |
| `pair` | `{device,label}` | 仅未配对的受管会话批准一个新的 Ed25519 公钥。每主体最多 10 个未撤销设备，有效 30 天。 |
| `unpair` | `{device}` | 受管端可撤销任意自己的设备，设备会话只能撤销当前公钥。相关 bearer 立即失效。 |
| `create` | `{request,peer,title,role,seconds,rows}` | 建立限时共享 `rooms`、Owner 成员和邀请。`seconds` 为 30 秒至 7 天。`rows` 最多 50 条，仅 `human/agent/status` 普通文字，每条最多 8000 单元。 |
| `invite` | `{room,request,peer,role,seconds,history}` | Owner 重新检查好友、拉黑、成员和期限，创建邀请。`history=false` 从发出邀请时的下一个事件起可读，`history=true` 可读已有事件。 |
| `respond` | `{id,accept}` | 受邀好友接受或拒绝，接受时写入成员资格。 |
| `read` | `{room,after?,membership?}` | 重新核对成员代次、Owner/好友关系、期限和 `membership`。返回 `grant`、当前 `members`、Owner 可见的 `pending`、最多 100 条 `rows` 和 `more`。 |
| `post` | `{room,request,kind,body}` | 按 Viewer/Commenter/Collaborator/Operator/Owner 权限写 `comment/message/task`。Owner 可追加 `human/agent/status` 快照。任务 body 只能是待处理、进行中、已完成、已搁置。 |
| `role` | `{room,peer,role}` | Owner 更新成员角色。 |
| `revoke` | `{room,peer}` | Owner 删除成员、撤销邀请并记录 revocation。 |
| `leave` | `{room}` | 非 Owner 删除自己的成员资格。 |
| `close` | `{room}` | Owner 撤销成员和邀请、删除事件、清空标题并关闭共享。 |

共享 room 是普通文字投影，不能打开原生 Session、工作区、终端或 Agent。角色权限在每次请求中检查，撤销后已下载、复制或截屏内容无法追回。

## 聊天、群组、附件与空间

`sharechat` 和 `sharepost` 接收严格字段的会话文字快照。请求会在好友服务事务中重新核对好友和可见范围。卡片不包含原生 Session ID、文件附件、工具内容、运行权限或后续增量。普通社交正文由服务端可读。私聊发送者撤回消息或动态作者删除动态时，服务端会清空对应正文和卡片快照。把动态范围改成 `private` 会阻止好友之后读取，但不会收回已经下载、复制或截屏的内容。动态只允许 `friends` 或 `private` 范围。

聊天 API 由 `community.mjs` 实现，表结构见 [002.sql](002.sql)。所有需要聊天访问的 action 都要求当前 `thread` 与本人 `membership`，旧 membership 在退出、移除或重新加入后不可复用。

| action | 输入 | 结果与边界 |
| --- | --- | --- |
| `direct` | `{peer}` | 双方当前为好友且未拉黑时创建或返回唯一直接线程。 |
| `group` | `{request,title}` | 创建群聊，创建者为 Owner，群上限 32 人。相同 owner/request 仅幂等返回原线程。 |
| `groupinvite` | `{thread,membership,request,peer,history}` | Owner 邀请自己的好友，邀请 7 天有效，必须显式传 boolean `history`。 |
| `groupanswer` | `{id,accept}` | 目标用户接受/拒绝邀请。接受时重新检查好友、拉黑和群容量。 |
| `groupremove` | `{thread,membership,peer}` | Owner 移除成员或撤销其待处理邀请。 |
| `groupleave` | `{thread,membership}` | 非 Owner 退出，立即失去读取和发送权。 |
| `groupclose` | `{thread,membership}` | Owner 解散群，删除消息和附件并撤销资格。 |
| `renamegroup` | `{thread,membership,title}` | Owner 改名。 |
| `history` | `{thread,membership,after?|before?}` | 二选一分页。默认最近 50 条，最多 50 条。返回 rows、members、Owner 可见 pending 和 more。 |
| `message` | `{thread,membership,request,body,reply?,file?,roster?}` | 普通文字最多 8000 UTF-16 单元。附件单份最多 300 KiB，期限 30 秒至 7 天，每上传者有效附件合计 16 MiB。文件与消息同一事务提交。加密信件还必须提交当前成员代次 `roster`。同一 request 重试会返回原消息，即使引用目标已撤回或附件已清理。正文、引用与附件期限仍须匹配。附件尚存时按名称和内容核对，清理后按 SHA-256 指纹核对，不恢复附件。指纹是保留的附件衍生数据，不含原名称或文件字节。迁移前已经清理且没有指纹的旧附件无法确认内容，会返回冲突。 |
| `sharechat` | `{peer,request,body,snapshot:{title,rows}}` | 对当前好友创建或复用私聊，并在同一事务发送选定快照。卡片 1–40 条消息，总文字最多 8000 UTF-16 单元，最多 32 KiB UTF-8。条目仅 `human/agent` 文字，不支持附件、工具或其他身份字段。配文最多 2000 单元，可留空。相同请求与内容幂等。 |
| `delivered` / `receipt` | `{thread,membership,seq}` | 分别推进送达和已读游标，只增不减。回执是客户端声明，不证明真人阅读。 |
| `unsend` | `{thread,membership,seq}` | 仅作者可撤回消息，保留 seq，清除正文、引用和附件。 |
| `chatprefs` | `{thread,membership,muted?,archived?}` | 更新本人免打扰和归档偏好。 |
| `download` | `{thread,membership,seq}` | 每次重新检查资格、历史下界、撤回和期限，返回 `{name,base64}`。 |
| `withdraw` | `{thread,membership,seq}` | 上传者或群主撤销附件字节，消息正文保留。 |
| `usage` | `{}` | 返回当前主体有效 `messages/files/bytes/posts` 与 `limit=16 MiB`。 |
| `bio` | `{bio}` | 更新本人简介，最多 160 单元，可为空。 |
| `space` | `{peer?,kind?,before?}` | 返回 profile、hidden、最多 20 条可见动态和 more。kind 为 `status/result/ability`。 |
| `hideposts` | `{peer,hidden}` | 仅影响本人动态流。 |
| `publish` | `{request,kind,body,visibility,ability?}` | 发布 `status/result/ability`。可见性为 `private/friends/public`，body 最多 2000。能力模板仅允许 version/source/tools/workflow 字段，tools 为 read/edit/test 子集。 |
| `sharepost` | `{request,body,visibility,snapshot:{title,rows}}` | 作为状态动态发布静态会话快照。条目、字数和编码上限与 `sharechat` 相同，可见范围仅 `friends/private`。相同请求与内容幂等。 |
| `unpublish` | `{id}` | 作者删除动态并清理正文、会话卡片、能力、赞和评论。 |
| `visibility` | `{id,visibility}` | 作者变更可见性。 |
| `like` | `{id,liked}` | 按当前可见性幂等增删赞。 |
| `comment` | `{id,request,body}` | 对有权帖子发表评论，body 最多 500，每帖最多 64 条未删除评论。 |
| `uncomment` | `{id}` | 评论者或帖子作者删除评论。 |

普通消息和附件由服务端读取。`SEALED.md` 所述加密信件只是使用 `message` 发送固定外层文字和 `orca-letter.jwe` 附件，客户端在发送端加密、接收端验签解密。服务端仍可见线程、作者、成员代次、附件大小/期限、下载与回执等元数据。缺少密钥、成员变化或 roster 不匹配时请求失败，不自动降级为普通消息。

## 委托任务 API

委托表见 [003.sql](003.sql)，动作由 `tasks.mjs` 以事务处理。B 是 `owner`，负责原件和最终审核。A 是 `assignee`，只能在自己的设备上主动接受并执行。服务端不执行文件、Shell 或模型。

| action | 输入与状态 | 结果 |
| --- | --- | --- |
| `taskoffer` | B 传 `request,peers,title,instruction,criteria,seconds,tools,checks,expected,context,files`。1–8 位好友，期限 30 秒至 7 天。文件 1–8 个、UTF-8 合计最多 64 KiB，`base` 是每份原件 UTF-8 文本的 64 位小写 SHA-256。文件名受扩展名白名单约束。指令最多 1600、标准最多 600、标题最多 80、context 最多 8 条且单条 8000。tools 为 json/trim/replace/llama 子集，checks 为 nonempty/trim/json/contains 子集且必须含 nonempty。 | 原子创建 `offered` 任务，返回 `ids,batch`。同 owner/request 及内容不变时幂等。 |
| `taskget` | `{id}` | B 或 A 获取授权快照、计划、结果、逐项 decisions 和最近 100 条 audit。A 在接受前看不到文件正文和 context。 |
| `taskact` | `{id,revision,op,...}` | A 可 `accept(plan)`、`start`、`ready`、`reset`、`decline`、`cancel`。B 可 `revoke`、`reject`、`revise(feedback)`、`rejectfile`、`conflict`，feedback 最多 600。`start` 返回 execution 和 runUntil。`rejectfile/conflict` 还要传 `item,request`。 |
| `taskresult` | A 传 `{id,revision,execution,result}`，结果包含 summary、changes、每个原文件的 tests | 服务端核对修改的原基准、重算 nonempty/trim/json/contains、按所选规则限制可改范围，保存 `submitted`。llama 的 input/output 用量只接受 A 报告。 |
| `taskapply` | B 传 `{id,revision,item,request,base}` | 对通过检查且基准一致的单个文件创建最多 15 秒的 `pending` 写入租约。重复授权不能产生第二次写入。 |
| `taskfinish` | B 传 `{id,revision,item,request,outcome}` | 记录 `applied/observed/conflict/error`，`observed` 只表示租约到期后的复核，不证明写入者。`rejectfile` 在授权决策时标记 `rejected`，`conflict` 标记当前项有冲突。 |

`tasklocal` 只存在主进程 IPC，支持本机 `pick/config/run/interrupt/apply/reconcile` 流程。它拒绝任意路径、命令、网络地址和工具参数。`trim`、`json`、`replace` 是规则处理器，不产生模型计费证据。可选 `llama` 只允许 A 明确配置的本机回环进程，模型登录、许可、用量和费用仍需在 A 设备与提供方侧独立核实。B 保留原件和路径，委托附件是用户选取的文本快照及 SHA-256 基准。A 在独立副本执行并提交 Diff，B 必须重新选择原件、核对基准和检查结果，再逐文件批准应用。上传或审计记录本身不证明任何磁盘已被修改。

## WSS、重连与错误

WSS 仅交换 `online/away` 在线声明、`ping/pong` 和 `changed` 失效提示，不返回具体对象内容。好友在线状态通过 `state.friends[].presence` 获取。收到 `changed` 后重新取 `state`，再以当前 membership 和游标调用 `history`/`read`。断线时桌面清除受权视图，采用指数退避并保留约 15 秒刷新兜底。多设备主体共享服务端状态，但未提交的本机草稿、文件路径、临时副本和原生 Session 来源不跨设备同步。

写请求始终使用同一 `request` 重试。若 HTTP 超时或连接中断导致结果未知，先读 `state`、`history` 或 `taskget` 核对。不要用新 request 盲目重发。服务端事务由 `store.dispatch`/`core` 或 Durable Object `transactionSync` 执行，条件检查、写入和通知集合在同一提交边界内完成。

## 本地主进程 API 与 HTTPS API 的边界

主进程公开的 `social(action,{as,payload})` 还包含 `connect`、`resume`、`remember`、`deviceinfo`、`newdevice`、`savefile`、`tasklocal` 与 `disconnect`。这些是本机 IPC 控制面，不是 `/v1` 网络端点。`savefile` 在下载后使用系统保存对话框和独占新文件写入，服务端只返回文件字节。`remember` 仅保存当前服务主体 ID 的本地自动连接偏好，不保存 bearer、proof、Orca 令牌或私钥。渲染器不能选择服务主体，主进程会把 `as` 与当前官方 Orca Profile、userId 和 cloudProfileId 绑定。

HTTPS API 只处理服务身份、关系、消息、共享、空间、委托和设备授权。它不能读取 Orca 原生数据库、工作区、终端、模型密钥、个人 Profile 或加密信件私钥。只有受信主进程能使用受管 `issuer.key`，普通配对端只保存自己的设备私钥并使用受管端批准的公钥。

## 迁移、备份与成本

本机 SQLite 当前 schema v6。`005.sql` 为私聊和动态增加会话快照列，既有行迁移后读为无卡片。`006.sql` 为附件增加幂等指纹列。`maintenance.mjs` 的备份是未加密 SQLite，恢复只能写入新路径，并撤销恢复副本中全部尚未撤销的设备。旧备份可能带回当时的联系人和内容，切换前需检查时间点差异及后来撤权。`cloud/migrate.mjs` 只支持 Node SQLite 与本机 Miniflare Durable Object 之间的离线迁移，单份 JSON 快照和输入库各限 8 MiB。迁移不携带 bearer 会话、桌面 Profile、签发私钥、TLS 私钥或加密信件解密私钥。

Cloudflare Workers、Durable Objects、D1、R2 的最新额度、开通条件、超额行为和迁移限制集中记录在 [CLOUD.md](CLOUD.md)，官方来源摘录在 [`Local/QA/QQ-Beta9/checks/cloudflare-sources.md`](../../Local/QA/QQ-Beta9/checks/cloudflare-sources.md)。当前工作区没有登录 Cloudflare、部署公网服务、启用 D1/R2 或产生付费资源。免费额度不构成零费用保证，Workers/DO 支出上限和 R2 订阅也不是同一开关。
