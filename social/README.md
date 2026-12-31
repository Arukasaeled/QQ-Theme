# Orca QQ Social · 受管环境 Beta 8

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
- `login` 只接受受信签发方证明。格式为 base64url(JSON) 加点号与其 Ed25519 签名的 base64url。字段为 iss=orca-qq:managed、aud=服务 origin、sub=已核验主体、nonce=一次性 UUID、exp=毫秒时间戳。客户端有效期 30 秒，服务端允许最多 60 秒并持久化防重放记录。服务会话是 32 字节随机值，15 分钟过期，仅主进程与服务内存持有。退出立即清掉本机状态并尝试注销，断网时服务端按绝对期限失效。
- **受管机本身是签发方。** 能读取 issuer.key 的人可代表任意用户签发证明。只适用于管理员控制且所有进程可信的环境。不可向普通桌面分发私钥，不可把该方案当作面向公众的身份服务。开放到不受信客户端前必须提供受信身份代理或官方面向该服务的身份票据，移除桌面签发能力，另行核对账号撤销、组织策略、审计与隐私要求。当前没有这条公网登录路径。
- 仅在受管内网部署时，配置独立服务域名、匹配证书、私有持久卷与进程管理，启用 HTTPS 和 WSS 反向代理，透传 Authorization 及 Upgrade，禁用请求体、凭据和链接日志，空闲超时大于 50 秒。服务进程只需验证公钥，不应接触签发私钥。默认单进程，内存会话、在线状态和限流不跨副本。不提供多节点一致性。SQLite 含可读文本，需要操作系统访问控制和磁盘保护。传输使用 TLS 1.2 或更高版本，未提供 E2EE。
- 原生 Relay 目前只在已核对的配对链路中使用。共享入口走可重新鉴权的 HTTPS，WSS 不传消息正文。暂无 WebRTC、STUN、TURN 或任意多人 Relay。引入直连前需解决成员变更、历史范围、离线重放与实时撤销。

## 数据模型与生命周期

[001.sql](001.sql) 在第一次打开空库时于事务内执行，依据 SQLite user_version 识别版本 1。未知版本拒绝打开，避免静默改写。升级需停服，使用 SQLite 一致性备份，按序执行迁移并核对外键及权限，再恢复服务。不要单独复制正在运行的主库而丢掉 WAL。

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

每次请求检查当前时间，清理周期 5 秒。超时后禁止继续读取。身份、关系历史、已结束房间的元数据和撤销记录保留，尚无账户注销和自动审计留存期限。关闭只清除在线库的投影，无法抹去备份。需要彻底清除隔离测试数据时，须经数据所有者确认后停服，由管理员按本地策略处理整个专用目录及备份。

本地只保留账号分区的收藏、归档、最近访问以及来源关联，来源键含 Profile、原生工作区、Session ID。原始标识不上传。成功刷新时清理已结束的来源关联。本地历史和执行权限归 Orca。打开共享时读取当前已加载上下文，最多显示最近 40 条符合条件的普通文字，单条不超过 8000 个 UTF-16 代码单元。过滤工具、隐藏块、附件、排队内容、常见路径和凭据模式。文字过滤不能识别所有隐私，用户必须检查后勾选。Owner 可在同一来源再次打开共享，逐条追加成果或执行状态。不会自动转发未来消息。附件、工具事件、终端、环境变量和后台执行均未开放。快照中的发言类型由提交者标记，不是第三方认证的 Agent 签名。

## API v1

`GET /health` 返回 service 与 version。其他操作统一为 `POST /v1/<操作>`，Content-Type 为 application/json，无 Origin。除 login 外带 Authorization Bearer 服务会话。无参数时发送空对象。正文上限 512 KiB。响应成功为 200 JSON，时间为 UTC epoch 毫秒。下表中的 peer 是公开 ID，id 是对应请求或邀请 ID，room 是共享 ID，request 为发送方生成的非空唯一字符串，建议 UUID。操作失败返回 error 代码。

| 操作 | 输入 | 回执 |
| --- | --- | --- |
| login / logout | proof / 空 | token、user、expires / 空 |
| state | 空 | me、friends、blocked、requests、invitations、rooms。只列待处理申请、有效待收邀请与当前授权房间。 |
| profile / search | name 最多 32 / peer | id、name |
| request / answer | peer / id、accept 布尔值 | 申请 id / 空 |
| note | peer、note 最多 40、category 最多 24 | 空 |
| block / unblock / delete | peer | 空 |
| create | request、peer、title 最多 80、role、seconds、rows | 原子创建房间和邀请，返回 room。rows 最多 50 条，每条 kind 为 human、agent 或 status，body 为普通文字。 |
| invite / respond | room、peer、role、seconds、history 布尔值、request / id、accept 布尔值 | 邀请 id / room |
| read | room、after 可选、membership 可选 | grant、members、pending、rows、more。成员可见在场名单，仅 Owner 可见待处理邀请。after 为排他序号，按 seq 升序，分页最多 100 条。 |
| post | room、request、kind、body | seq。除快照外，kind 支持 comment、message、task。任务状态限待处理、进行中、已完成、已搁置。 |
| role / revoke | room、peer、role / room、peer | 空 |
| leave / close | room | 空 |

`WSS /v1/live` 仅接收有效服务会话，客户端发送 online 或 away。服务端发送 changed 失效提示和心跳，不广播房间正文或具体对象。客户端重新拉取 state，再按新权限与当前 membership 增量 read。离线清除阅读视图，重连使用指数退避和抖动，15 秒刷新兜底。多设备登录同一主体从同一数据库恢复，用户偏好不跨设备同步。重试相同事件使用相同 request，结果未知时先刷新核实再发。收到 401 需重验身份，403 表示无权或过期，404 也用于屏蔽被拉黑对象，409 表示状态或幂等冲突，413 表示正文过大，415 要求 JSON，429 需等待当前分钟限流窗口，500 表示服务异常。

## 排查顺序

1. 未配置时核对当前进程是否继承 QQ_SOCIAL_DIR。未连接时先检查官方登录、组织策略与系统加密。不要复制访问令牌排查。
2. 运行诊断。ENOENT 检查文件位置，ECONNREFUSED 检查监听地址，证书错误检查系统时间、有效期、域名与信任文件。invalid_proof 检查签发方、受众和时钟。
3. 已连接但显示定时刷新时，检查反向代理 WSS 升级与超时。邀请消失时检查拒绝、撤销、到期及关系状态。读取被拒绝后重新发起授权，旧邀请不能复用。
4. 服务重启后内存会话失效。客户端在下一次请求时重新验证。协议测试和真机验收应分别记录，仅保存匿名结论。
