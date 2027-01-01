# Orca QQ Social · 受管环境 Beta 9

**入口**　[完整 API v1](API.md) · [运行与诊断](#运行与诊断) · [数据模型与生命周期](#数据模型与生命周期) · [信任边界与通信](#信任边界与通信) · [聊天、群组与空间](COMMUNITY.md) · [委托与文件审核](TASKS.md) · [可选加密信件](SEALED.md) · [备份恢复](OPERATIONS.md) · [Cloudflare 配置、额度与迁移](CLOUD.md) · [架构审计](../docs/EVOLUTION-DESIGN.md) · [原生架构](../docs/ARCHITECTURE.md)

这是可选的独立服务，默认只在本机工作。未配置时仍可使用原生会话和 QQ 工作区。主程序仅在点击「连接好友服务」后开始身份验证。首次使用前请读[审计依据](../docs/EVOLUTION-DESIGN.md)。

## 运行与诊断

在信任所有本地进程的隔离测试机上，准备 Node 24、pnpm 12.18 和 OpenSSL 3。进入本目录。以下命令只为当前 PowerShell 设置环境变量。先选择一个**尚不存在**的目录，父目录需存在并由当前受管用户独占。

~~~powershell
$env:QQ_SOCIAL_DIR = Join-Path $env:LOCALAPPDATA 'Orca-QQ-Social-Test'
$env:QQ_SOCIAL_URL = 'https://127.0.0.1:47437'
pnpm install --ignore-scripts --frozen-lockfile
node init-local.mjs
node server.mjs
~~~

在另一个 PowerShell 设置相同的两个变量并进入本目录。首次初始化后无需再次生成证书。

~~~powershell
node diagnose.mjs --managed
pnpm test
~~~

检查证书时效、签发密钥匹配及 HTTPS 健康响应。协议测试另用临时密钥、临时库和随机端口。它不访问云端，不能证明双账号通过。测试脚本引用源码仓库内的桌面传输模块。

桌面由继承相同变量的进程启动。原版安装应精确匹配 Orca 1.4.326。常规便携启动器与原版轮流使用同一 Profile，双账号测试需另行准备两个隔离的系统用户或受管测试副本。不要将个人 Profile 拷给他人。分别完成官方 Orca 登录，点击左侧「好友 → 连接好友服务」。B 复制自己的好友 ID 或链接，A 在搜索框粘贴并查找。链接格式为 `orca-qq://friend/<18位十六进制ID>`，当前只支持粘贴，不注册系统协议。A 申请，B 在「通知」接受。A 打开一条本地结构化普通会话，点标题栏共享，核对文字和状态后选择好友、角色和时长。B 接受邀请后查看。A 从「共享会话 → 成员」管理权限。撤销后服务拒绝新读取，已下载、复制或截屏的内容无法追回。

| 变量 | 所在端 | 作用 |
| --- | --- | --- |
| QQ_SOCIAL_DIR | 两端 | 绝对路径。服务端保存 server.key、server.pem、issuer.pub 和 social.sqlite。受管签发进程需要 issuer.key 与受信 server.pem。诊断另读 issuer.pub。不要把目录放入源码、ZIP、同步盘、可被他人读取的目录。 |
| QQ_SOCIAL_URL | 两端 | 完全一致的 HTTPS origin，默认 https://127.0.0.1:47437，无尾斜杠、路径和查询。也是证明受众。 |
| QQ_SOCIAL_BIND / QQ_SOCIAL_PORT | 服务端 | 默认 127.0.0.1 和 URL 端口，省略端口时为 443。 |
| QQ_SOCIAL_SYSTEM_CA | 桌面、诊断 | 值为 1 时用 Node 默认信任根，适合公共 CA。默认加载本地证书并校验主机名。 |
| QQ_SOCIAL_MODE | 桌面 | 设置为 `device` 时使用本机独立设备私钥，只能连接同账号受管端已批准的公钥。省略时使用受管签发端，不能把 `issuer.key` 发给普通客户端。 |
| OPENSSL | 初始化 | 可指定 OpenSSL 可执行文件，Windows 优先 Git 自带版本。 |

`init-local.mjs` 只在全新目录生成 30 天有效的 127.0.0.1 测试证书、TLS 私钥和 Ed25519 签发密钥对。重启服务复用原目录。更新证书时使用匹配域名的证书链、私钥，并更新受管端的信任文件。更换签发密钥时协调切换私钥和服务公钥，重启服务使旧内存会话失效。禁止关闭 TLS 校验。

## 信任边界与通信

~~~mermaid
flowchart LR
  A["QQ 窗口 A"] -->|限权 IPC| M["A 受管主进程"]
  B["QQ 窗口 B"] -->|限权 IPC| N["B 受管主进程"]
  M <-->|官方 PKCE 与身份核验| O["Orca Cloud"]
  N <-->|官方 PKCE 与身份核验| O
  M -->|HTTPS 证明及操作| S["Social Service"]
  N -->|HTTPS 证明及操作| S
  S -->|WSS changed| M
  S -->|WSS changed| N
  S --> V["验证签名、受众、时限和 nonce"]
  V --> P["每次按主体、关系、成员、角色和范围授权"]
  P --> D[("SQLite WAL")]
~~~

- 主进程仅接受受信窗口主框架的操作，拒绝开发身份、未加密会话和组织门禁阻断。固定官方端点，以原生 capabilities 或官方刷新回复核对 userId 和 cloudProfileId，按 userId 映射同一用户。个人令牌仅供宿主访问官方端点。关系服务看到稳定主体、随机好友 ID、公开名称与用户主动提交的信息，无权读取原生数据库。
- `login` 接受受管签发方或已批准设备的短时 Ed25519 证明。字段和可选签名 `resume` 约束见 [API.md](API.md)。客户端有效期 30 秒，服务端允许最多 60 秒并持久化防重放 nonce。服务 bearer 是 32 字节随机值，15 分钟过期。Node 仅在进程内保存会话，DO 保存绑定受众与签发方的摘要。退出立即清掉本机状态并尝试注销，断网时服务端按绝对期限失效。
- **受管机本身是签发方。** 能读取 issuer.key 的人可代表任意用户签发证明。只适用于管理员控制且所有进程可信的环境。不可向普通桌面分发私钥，不可把该方案当作面向公众的身份服务。开放到不受信客户端前必须提供受信身份代理或官方面向该服务的身份票据，移除桌面签发能力，另行核对账号撤销、组织策略、审计与隐私要求。当前没有这条公网登录路径。
- 仅在受管内网部署时，配置独立服务域名、匹配证书、私有持久卷与进程管理，启用 HTTPS 和 WSS 反向代理，透传 Authorization 及 Upgrade，禁用请求体、凭据和链接日志，空闲超时大于 50 秒。服务进程只需验证公钥，不应接触签发私钥。Node 默认单进程，内存会话、在线状态和限流不跨副本。不提供多节点一致性。SQLite 含可读文本，需要操作系统访问控制和磁盘保护。传输使用 TLS 1.2 或更高版本。普通社交内容未端到端加密，可选加密信件的范围见 [SEALED.md](SEALED.md)。
- 原生 Relay 目前只在已核对的配对链路中使用。共享入口走可重新鉴权的 HTTPS，WSS 不传消息正文。暂无 WebRTC、STUN、TURN 或任意多人 Relay。引入直连前需解决成员变更、历史范围、离线重放与实时撤销。

## 数据模型与生命周期

[001.sql](001.sql) 至 [004.sql](004.sql) 由 [store.mjs](store.mjs) 在事务内依序应用，当前 SQLite schema 为 v4。新库从 v1 建立，再升级到当前版本；Beta 8 等旧库只在受控迁移时按序升级。未知版本或外键检查失败时拒绝打开。备份、恢复和本地跨后端迁移见[运维说明](OPERATIONS.md)与[云端说明](CLOUD.md)。不要单独复制正在运行的主库而丢掉 WAL。

| 对象 | 表与约束 | 生命周期 |
| --- | --- | --- |
| UserIdentity | identities，subject 唯一，随机 72 位公开 ID | 首次验证后创建，改名不改 ID。 |
| FriendRelationship | friends 双向行，blocks 单向 | 同一事务接受申请后写双向关系，备注分组仅本人可见。删除、拉黑同时撤销双方互发邀请和访问。第三方所有的房间仍按其成员表授权。 |
| FriendRequest | requests，无序用户对仅一个 Pending | 接受 Accepted、拒绝 Rejected、拉黑 Blocked、删除 Removed。解除拉黑不恢复旧权限。 |
| SharedSession | rooms，owner、title、expires、closed、request | 每次创建独立共享投影，存活 30 秒至 7 天。Owner 关闭时清标题和事件。 |
| SessionMember | members，room + user 唯一 | 接受后生效，保存角色、有效期、可读起始序号。新授权使用新邀请 ID，拒绝上一授权游标。 |
| SessionPermission | permissions，固定角色表 | 每次操作重新检查。Viewer 只读，Commenter 增加评论，Collaborator 增加发言，Operator 增加协作区任务状态，Owner 独有邀请、权限、撤销、快照追加、关闭。任何角色都不能操作宿主 Agent。 |
| ShareInvitation | invitations，room + request 唯一 | Pending 到 Accepted、Rejected 或 Revoked。新成员默认从邀请后可读，可明确授予全部已共享历史。邀请期限受房间期限限制。 |
| SessionEvent | events，全局递增 seq，room + actor + request 唯一 | 投影仅含核准的真人或 Agent 文字及状态。协作事件包含评论、发言、任务变更。到期清理或关闭时删除。 |
| AccessRevocation | revocations，room、user、actor、reason、at | 退出、撤销、删除关系、关闭、到期清理记账，成员资格删除。 |
| 防重放 | proofs | nonce 到期后在下一次登录清理。 |
| 私聊与群聊 | chats、chat_members、chat_invites、messages、chat_files、chat_audit | 每个成员携带独立 membership 代次和历史下界。服务端按当前好友、拉黑、线程成员与消息范围授权。文件字节随资格、撤回或期限撤销。 |
| 社区空间 | bios、posts、reactions、comments、hidden_posts | 帖子由作者拥有，按 private、friends、public 投影；互动保存创建时可见范围，扩大帖子范围不会公开先前私密互动。 |
| 委托 | delegations、task_decisions、task_audit | B 是授权人和原件所有者，A 是被委托的执行主体。服务保存授权快照、版本、结果报告和审核记录，不持有原生 Session 或文件路径。 |
| 配对设备 | devices | 受管账号登记 Ed25519 公钥及有效期。撤销或过期后会话失效。公钥不是设备私钥或官方账号凭据。 |

每个动作在单个 SQLite `BEGIN IMMEDIATE` 事务中重新检查资格、关系、范围和期限，失败即回滚。Node 服务每 5 秒清理；Cloudflare Durable Object 有活动时约每分钟清理，空闲时物理清理会延后。账号可由受管会话调用 `erase` 销户，要求主体 ID 二次确认且无仍有效的待写入租约。事务删除该主体的服务身份、设备、社交内容与委托，保留不可重放所需的证明 nonce；第三方有效授权下的数据按来源规则处理。提交后服务撤销该主体全部会话和实时连接。销户不会删除 Orca 原生 Session、工作区、用户设备已下载内容或既有备份。备份是独立数据副本，需按[运维说明](OPERATIONS.md)管理。

本地只保留账号分区的收藏、归档、最近访问以及来源关联，来源键含 Profile、原生工作区、Session ID。原始标识不上传。成功刷新时清理已结束的来源关联。本地历史和执行权限归 Orca。打开共享时读取当前已加载上下文，最多显示最近 40 条符合条件的普通文字，单条不超过 8000 个 UTF-16 代码单元。过滤工具、隐藏块、附件、排队内容、常见路径和凭据模式。文字过滤不能识别所有隐私，用户必须检查后勾选。Owner 可在同一来源再次打开共享，逐条追加成果或执行状态。不会自动转发未来消息。附件、工具事件、终端、环境变量和后台执行均未开放。快照中的发言类型由提交者标记，不是第三方认证的 Agent 签名。

## API v1

当前完整端点、参数、事务约束及回执见 [API.md](API.md)。Node 和 Cloudflare Worker 的 HTTPS API 都使用 `GET /health`、`POST /v1/<操作>` 与 `WSS /v1/live`。桌面 `callSocial` 是主进程专用传输函数，渲染器仅通过受限 IPC 调用，服务端主体始终从 bearer 会话取得。它不授予任意网络调用或本机文件访问。

普通文字、共享投影、空间帖子、附件和任务材料由服务端按需授权读取，服务端能够读取普通内容。可选加密信件使用私钥留在各设备的客户端端到端封装。其外层普通消息、文件名标记、发送者、线程、大小、时序、收件设备列表和下载/回执等元数据仍由服务处理。具体见[加密信件说明](SEALED.md)。

API 的时间戳为 UTC epoch 毫秒，期限参数 `seconds` 以秒计。操作错误以 JSON `{ "error": "代码" }` 返回。401 表示认证或设备身份失效，403 表示当前资格不足，404 可隐藏被屏蔽对象，409 表示并发状态或幂等内容冲突，413 表示正文或材料超限，415 表示只接受 JSON，429 表示应用限流，500/503 表示服务或后端不可用。未知写入结果先查询状态，不要生成新 request 盲目重放。

## 归属、权限与费用

| 范围 | 归属与限制 |
| --- | --- |
| 会话所有权 | Orca 原生 Session、队列、标签、工作区与来源归创建/持有它们的 Orca Profile 及宿主 Runtime。Social room 仅是经用户检查后建立的限时投影，不是原生 Session。 |
| 文件所有权 | B 保留原件及路径。委托只上传用户选中的文本快照与基准摘要。A 在自己的设备上执行获准的副本；B 单独选中并核对原件后，才可应用 Diff。服务不持有原件路径。 |
| 执行身份 | 委托双方由服务会话主体区分。实际工具或本机模型运行在 A 的 Orca 受管主进程和设备上下文。好友关系、共享角色或服务端任务状态不构成本机执行授权。 |
| 模型费用归属 | 仅 A 主动选用的本地模型路径可能产生提供方用量或费用。规则工具不构成模型调用或计费证据。服务端记录的 tokens 是 A 提交的报告，不证明供应商账单、账号主体、缓存或合同。双方另行核实模型许可、登录和结算。 |

服务基础设施本轮以本机自托管与本机 Worker/SQLite Durable Object 测试为主，未部署公网 Cloudflare 资源。最新免费额度、开通和超额风险见 [CLOUD.md](CLOUD.md)，产品说明中的免费额度不保证零费用。迁移保留 SQLite 数据，但恢复会撤销导入数据库里未撤销的设备授权；完整的范围、大小与限制见 [CLOUD.md](CLOUD.md) 和 [OPERATIONS.md](OPERATIONS.md)。

## 排查顺序

1. 未配置时核对当前进程是否继承 `QQ_SOCIAL_DIR`。未连接时先检查官方登录、组织策略与系统加密。不要复制访问令牌排查。
2. 运行诊断。`ENOENT` 检查文件位置，`ECONNREFUSED` 检查监听地址，证书错误检查系统时间、有效期、域名与信任文件。`invalid_proof` 检查签发方、受众和时钟。
3. 已连接但只显示定时刷新时，检查反向代理 WSS 升级与超时。邀请消失时检查拒绝、撤销、到期及关系状态。读取被拒绝后重新发起授权，旧邀请不能复用。
4. 服务重启后 Node 内存会话失效，客户端会重新验证。协议测试和真实账号验收应分别记录，仅保存匿名结论。
