# Cloudflare Free 与本机自托管

**资料核对更新**　2027-01-01 UTC。Cloudflare 官方页面和关键摘录保存在 [cloudflare-sources.md](../../Local/QA/QQ-Beta9/checks/cloudflare-sources.md)。

**本机已验证**　同一套桌面传输和业务授权可连接 Node + SQLite，或本机 workerd 中的 Worker + SQLite Durable Object。可在两种本机数据库之间离线迁移。没有登录 Cloudflare、创建资源、开通订阅或部署公网服务。测试使用独立的协议签发材料，未核验真实 Orca 账号、跨物理设备或公网服务。

[运行与身份](README.md) · [聊天与空间](COMMUNITY.md) · [Worker](cloud/worker.mjs) · [本机入口](cloud/serve-local.mjs) · [绑定配置](cloud/wrangler.jsonc) · [数据迁移](cloud/migrate.mjs)

## 实现和边界

~~~mermaid
flowchart LR
  O[Orca 官方登录] <--> A[受管主进程]
  O <--> B[配对设备主进程]
  A -->|短时签名证明| T[桌面 HTTPS / WSS]
  B -->|已批准设备的短时证明| T
  T -->|选择其一| W[Worker 路由]
  T -->|选择其一| N[Node 服务]
  W --> D[单个 SQLite Durable Object]
  D -->|鉴权与实时失效通知| C[共用身份核验与业务事务]
  N --> C
  C -->|云端适配| Q[(DO SQLite)]
  C -->|自托管适配| S[(Node SQLite)]
~~~

- **单写入点**　Worker 只接收配置的 HTTPS origin，将 `/health`、`/v1/<操作>` 和 `/v1/live` 转发到固定的 `DIRECTORY.getByName('social')`。服务端从经过签名验证的会话取得主体。[签名核验](authenticate.mjs)和[业务逻辑](core.mjs)与 Node 共用。关系、成员、消息、文件和委托在同一 SQLite 数据库内以同步事务处理。当前选择适用于单个小团队，单个对象的吞吐量和容量限制也适用于整个团队。
- **数据库**　[DO 适配层](cloud/sql.mjs)使用 `transactionSync` 和同一组 [001](001.sql)、[002](002.sql)、[003](003.sql)、[004](004.sql)、[005](005.sql)、[006](006.sql) 迁移。当前业务 schema 为 v6。DO 不支持 `PRAGMA user_version`，用 `qq_meta` 管理业务版本。Wrangler 的 `migrations.tag` 单独管理对象类。D1 的异步查询和批处理无法直接替代当前事务里的条件读取与授权判断。暂不双写 D1，避免撤权、成员代次与消息分离。迁移到其他提供商时需保持事务隔离、外键、唯一索引、单调序号、受众校验与逐次授权。
- **附件**　沿用消息服务的独立授权，每次下载重新检查资格、历史下界和时效。单文件最多 300 KiB，每人有效附件最多 16 MiB。字节保存在 `chat_files` 中，Base64 约增加三分之一占用。过期或主动撤回会删除文件名和字节，保留 SHA-256 指纹核验同 request 重试。指纹属于附件衍生元数据，会随数据库备份和迁移保留。没有公共对象链接，也没有配置 R2。若以后另行启用对象服务，需使用私有桶、不可预测对象键、鉴权代理逐次读取和撤销后的对象清理，不能把永久访问链接写入聊天记录。
- **实时连接**　使用 [WebSocket Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)。官方文档支持 DO 作为 WebSocket server，并说明符合休眠条件的空闲对象不计持续时长。项目只交换 `ping`、`pong`、`online`、`away`、`changed`，断线恢复后重新读有权限的状态与历史。每次读取、写入、订阅和推送都核对当前会话。设备撤权在服务端使关联会话失效并关闭连接。休眠恢复后使用 `qq_access` 内 15 分钟有效的会话摘要，摘要绑定受众和签发公钥，令牌原文不会写入该表。与 Node 的进程内会话不同，DO 在本机重启后也可以在有效期内恢复。更换签发公钥会使旧会话和旧签发方证明失效，设备授权仍需单独管理。官方文档没有证明本项目公网连接已通过。
- **过期与隐私**　每次授权看当前时间。DO 在有 API 活动时按约一分钟间隔清理到期记录，无流量时物理清理会延后。日志不记录请求、令牌或正文。登录限流桶使用来源地址摘要，摘要仍需按访问数据保护。数据库含可读消息与附件，提供 TLS 传输保护，未提供端到端加密。运维者对数据库和备份有读取能力。
- **连接选择**　HTTPS/WSS 负责授权与离线重取。WebRTC 仍需信令、NAT 探测、成员密钥以及失联后的撤权机制。STUN 不保证连通，TURN 另有带宽费用。没有启用任意联系人直连、TURN 或 Orca 多方 Relay。固定宿主的账号与 Relay 范围见[源码审计](../docs/EVOLUTION-DESIGN.md)。

## 在本机运行

在 `social` 目录使用 Node 24、OpenSSL 3 和本项目已安装的 `ws`。本机模拟器需要额外的 Miniflare 5，实测版本 `5.20261217.1`，对应 workerd `1.20261217.1`。可从 Node 模块路径加载，或将 `QQ_MINIFLARE_PATH` 设为已安装的 miniflare 包绝对目录。模拟器只绑定 127.0.0.1，不访问远程绑定，关闭遥测、开发注册表和 Worker 对外请求。不需要 Cloudflare 凭证。若单独准备开发工具，请在独立工具目录按授权安装上述固定版本，保持生产自托管依赖不变。

首次使用时选择全新且仅当前用户能读取的目录与空闲端口。不要指向历史联验目录、个人 Profile 或日常安装。初始化生成临时 TLS 材料与受管签发密钥。复用当前测试环境时跳过初始化。

~~~powershell
$env:QQ_SOCIAL_DIR = Join-Path $env:LOCALAPPDATA 'Orca-QQ-Worker-Local'
$env:QQ_SOCIAL_URL = 'https://127.0.0.1:47439'
node init-local.mjs
node cloud/serve-local.mjs
~~~

在另一个同环境终端执行 `node diagnose.mjs` 检查证书和健康响应，再从同环境启动隔离桌面。用 Ctrl+C 关闭本地服务。默认持久化目录为 `QQ_SOCIAL_DIR/worker-local`，可用 `QQ_CF_LOCAL_STATE` 指向迁移得到的独立绝对路径。此目录与 Node 的 `social.sqlite` 各自独立，切换时须先核对服务端点与库。不要直接用普通便携启动器进行双开。

本机服务读取 `server.pem`、`server.key` 和 `issuer.pub`。只有受管理员控制的身份签发进程使用 `issuer.key`。测试机与其本地进程必须可信。签发权不能分发给普通客户端。

### 授权后的云端配置入口

本轮仅提供配置和本地编译，默认 `workers_dev=false`、`preview_urls=false`，无路由、D1、R2 或定时任务。受众和公钥默认为空，服务拒绝请求。Workers Free 默认向 Cloudflare 账号提供，但实际部署仍需要账号、区域和资源权限。R2 需要独立订阅结账，即使使用其免费月度额度也可能触发支付方式预授权。将来若获单独授权，先在 Cloudflare 账号核对 Workers Free 状态、其他项目已用配额、域名与数据合规要求，再在独立配置中设置以下项目。

| 配置位置 | 取值与用途 |
| --- | --- |
| Worker `QQ_AUDIENCE` | 桌面访问的单一 HTTPS origin，无路径、尾斜杠、查询参数或用户名。用自有域名时要有管理该区域及绑定路由的权限。 |
| Worker `QQ_ISSUER_SPKI` | 受管签发方 Ed25519 **公钥**的 DER SPKI，编码为无填充 base64url，59 个字符。不可填写私钥、Orca 令牌或服务会话。 |
| DO 绑定 | `DIRECTORY` → `SocialDirectory`，新对象类使用 `new_sqlite_classes`。在资产清单中保留对象名称和存储版本，改名会改变寻址。 |
| 桌面配置 | `QQ_SOCIAL_URL` 与受众完全相同。公共 CA 使用 `QQ_SOCIAL_SYSTEM_CA=1`。每个实例指定独立 `QQ_SOCIAL_DIR`。受管签发进程须核对官方身份。 |
| 普通配对设备 | 设置 `QQ_SOCIAL_MODE=device`，登录对应的 Orca 账号。在「配对此设备」复制公钥，由同账号受管端进入「设备」核对并批准。只传公钥，个人设备私钥由系统加密。授权有效期 30 天，受管端可撤销。 |

在受管端运行以下命令可生成 `QQ_ISSUER_SPKI` 的值。命令只读 `issuer.pub`，结果保留在当前 PowerShell 变量中。使用可信渠道核对公钥，避免将本机临时签发方配置为生产信任根。

~~~powershell
$issuerPublic = node -e "const file = require('node:path').join(process.env.QQ_SOCIAL_DIR, 'issuer.pub'); const key = require('node:crypto').createPublicKey(require('node:fs').readFileSync(file)); if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519'); console.log(key.export({ type: 'spki', format: 'der' }).toString('base64url'))"
if ($LASTEXITCODE -ne 0 -or $issuerPublic.Length -ne 59) { throw '验证公钥无效' }
~~~

受管签发端必须继续由可信管理员控制。配对设备只能代表被批准的主体，但设备授权有效期间持有对应私钥者具备该主体的服务权限。不能将一次配对当作官方对每次请求的独立背书。此配置没有提供面向任意公众的自助身份签发或官方跨应用票据交换。服务端不接收 Orca Access Token、模型凭据或工作区密钥。

只在本地检查 [Wrangler 配置](cloud/wrangler.jsonc)时，从 `cloud` 目录用已安装的 Wrangler 4.177.0 执行 `wrangler deploy --dry-run --outdir=.scratch/output`。保留 [--dry-run](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy) 参数，避免更新线上资源。该操作生成 Worker 代码和四份 SQL 文本，不能验证公网 TLS、真实配额或云端资源权限。

## 免费额度和费用风险

2027-01-01 UTC 核对 Cloudflare 官方说明。下表是公开文档中的共享账号产品额度。日限额于 UTC 00:00 重置。月度用量按账单周期计算。价格为美元，开通前仍需再次核对实时条款和账号仪表盘。

| 产品 | 开通条件与免费额度 | 触顶或升级的影响 |
| --- | --- | --- |
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [限制](https://developers.cloudflare.com/workers/platform/limits/) | [Cloudflare 账号](https://developers.cloudflare.com/workers/get-started/guide/)默认可使用 Free。每天 100,000 次请求，每次调用 10 ms CPU，单隔离区 128 MB。 | 超日限额时文档说明返回 Error 1027。路由可选择 fail open 或 fail closed。Workers Paid 账号最低 $5/月，含 1,000 万请求和 3,000 万 CPU 毫秒，超出部分每百万次 $0.30、每百万 CPU 毫秒 $0.02。 |
| [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [限制](https://developers.cloudflare.com/durable-objects/platform/limits/) | Free 只支持 SQLite 类。每天 100,000 次请求、13,000 GB-s、500 万读行、10 万写行。账号共 5 GB。官方限制页说明 Free 单个 DO 为 1 GB，容量满后写入返回 `SQLITE_FULL`。 | 超过读写日额度后，账号内 SQLite 对象可能无法启动，直到额度重置。Paid 每月含 100 万请求、400,000 GB-s、250 亿读行、5,000 万写行和 5 GB-month。超出按百万请求 $0.15、百万 GB-s $12.50、百万读行 $0.001、百万写行 $1、每 GB-month $0.20。 |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) · [限制](https://developers.cloudflare.com/d1/platform/limits/) | Workers Free 可创建 10 个数据库，每个最多 500 MB，合计 5 GB。每天 500 万读行、10 万写行，Time Travel 为 7 天。此实现不创建 D1。 | 超日额度后查询报错。达到 Free 存储上限后不能继续插入、改表、建索引或建触发器。Paid 每月含 250 亿读行、5,000 万写行和 5 GB，超出按百万读行 $0.001、百万写行 $1、每 GB-month $0.75。 |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) · [限制](https://developers.cloudflare.com/r2/platform/limits/) | 需完成 [R2 独立订阅结账](https://developers.cloudflare.com/r2/get-started/)。每月 10 GB-month Standard 存储、Class A 100 万次、Class B 1,000 万次，互联网出站免费。单对象最多 5 TiB。低频存储不享受该免费档。 | 超量按计费单位向上取整。Class A 每百万次 $4.50，Class B 每百万次 $0.36。新订阅自 2027-01-01 起 Standard 为 $0.0185/GB-month，原有按量订阅维持 $0.015 至 2027-03-15。 |

[账单规则](https://developers.cloudflare.com/billing/understand/billing-policy/)说明按量服务可能预授权支付方式，支付失败可能暂停 R2 桶访问。不要为测试完成 R2 结账或切换到 Paid。[Workers](https://developers.cloudflare.com/workers/platform/spend-management/) 与 [DO](https://developers.cloudflare.com/durable-objects/platform/spend-management/) 的费用限制需分别设置。官方说明已有请求、已建立 WebSocket、存储数据和计量拦截延迟，可能继续产生影响。订阅费、DO 存储费及其他产品可能仍会发生。**不能把告警或费用上限视为零费用保证。**

### 如何估算和排查用量

- 两台客户端若全天每 15 秒刷新一次，单是 `state` 就有 `2 × 86,400 ÷ 15 = 11,520` 次请求。阅读页若每轮另取一页历史，再增加 11,520 次。还需加上登录、WebSocket 握手、额外历史页、主动操作、送达与已读、失效通知后的重取。不要按消息条数推算请求数。
- DO 入站 WebSocket 文本按 20:1 折算计费请求。若两台设备每 20 秒发一次文本心跳，约为每日 8,640 条、432 次计费请求。协议层 ping 和出站消息不计这部分。DO 时长按活跃时间和 128 MB 计量，满足休眠条件可停止时长收费。官方文档明确现有 WebSocket 连接在达到 DO 支出上限后可能继续发送消息。
- SQLite 按扫描行与写入行计量，索引更新和持久限流桶也有开销。以 23,040 次查询请求为例，若每次平均读 220 行，已达 5,068,800 行。该数字展示可能触顶的条件，实际读写量须查产品仪表盘。附件存储还要计算编码、索引和历史保留，一份 300 KiB 原件约占 400 KiB 编码空间。
- 排查顺序为 HTTPS `/health`、登录证明与受众、WS 握手与休眠恢复、账号日额度、对象容量和读写行数。请求体上限 512 KiB。应用层按分钟限制登录来源 60 次、同主体搜索和申请各 30 次、WebSocket 建连 60 次、普通请求 600 次。命中时返回 429，DO 无法启动等错误返回 503，建议至少等 60 秒再试。平台可在代码运行前拦截。遇到日额度耗尽应断开自动重试、等额度恢复并核对历史，结果未知时沿用原请求号。不要自动升级或静默切换到另一份空库。

## 离线迁移与恢复

先停服，保留可信的一致性源库和完整 WAL。Beta 8 的 v1 库会在独立副本中按顺序迁移到当前 v5。不得把旧资料原件作为试验库。每次迁移仅支持本机小型数据库，输入数据库与序列化镜像分别不得超过 8 MiB。使用与运行模拟器相同的 Miniflare 版本和独立状态目录。下例要求 `QQ_SOCIAL_DIR` 为当前测试目录，源库存在，两个目标路径均不存在。

v5 在消息和动态表中加入会话快照列。旧版服务不能安全地把 v5 库降回 v4。若需回到旧版，先从可信备份恢复到全新路径并确认会丢失 v5 新数据，或保持当前版本向前修复。不要让旧版程序直接打开 v5 数据库。

~~~powershell
$source = Join-Path $env:QQ_SOCIAL_DIR 'social.sqlite'
$env:QQ_CF_LOCAL_STATE = Join-Path $env:QQ_SOCIAL_DIR 'migrated-do'
$restored = Join-Path $env:QQ_SOCIAL_DIR 'restored.sqlite'
node cloud/migrate.mjs to-do $source $env:QQ_CF_LOCAL_STATE
if ($LASTEXITCODE -ne 0) { throw '导入本机 DO 失败' }
node cloud/migrate.mjs to-node $env:QQ_CF_LOCAL_STATE $restored
if ($LASTEXITCODE -ne 0) { throw '恢复 Node 库失败' }
~~~

[传输逻辑](cloud/transfer.mjs)在内存中按依赖顺序传递业务行，使用参数绑定、目标空库检查、外键检查和单事务导入，保留自增高水位及已撤权记录。角色表使用本版预置值。设备公钥记录保留，目标端已有设备授权全部失效，须换新设备公钥并再次批准。不会迁移私钥、活跃登录会话、限流桶或桌面 Profile。失败后不得启用不完整的目标，先核对错误和源库，改用新目标重试。恢复旧备份可能带回旧关系和内容，切换前需对照最新撤权记录、委托和文件基准，先在隔离环境复查。

[离线入口](cloud/offline.mjs)仅供本机模拟器的维护 RPC，所有 HTTP 请求均拒绝。线上 Worker 不引用该入口。本轮未实现线上 DO 的批量导入导出或大库分块搬迁，未验证线上 [PITR](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)。

## 复验与证据

在 `social` 目录运行 `node --test --test-concurrency=1 cloud/*.test.mjs`。本轮本机 Cloudflare 测试 5/5 通过。每组只使用隔离密钥和测试数据，不需要 Cloudflare 登录或付费模型。

| 记录 | 直接观测范围 |
| --- | --- |
| [桌面协议与本机 TLS](cloud/transport.test.mjs) | 桌面 `callSocial` 经真实回环 HTTPS 请求两套后端。群聊只见入群后消息、送达与已读区分、移除后拒读、扩大动态范围后仍隐藏旧评论与赞，两端结果相同。真实 WSS 收到 pong、changed，退出连接后拒读。 |
| [workerd 与 SQLite DO](cloud/protocol.test.mjs) | 错误受众和证明重放被拒，正文超限 413，限流 429。离线消息只补收一次，第三人拒读，回执更新。模拟器强制对象休眠后原 WS 恢复，撤销附件及配对设备生效。委托接受前隐藏文件正文、接受后可见、撤销后拒绝启动。 |
| [往返恢复](cloud/migration.test.mjs) | 用临时 v1 关系库升级到当前 v5，导入本机 DO。关闭并重开 workerd 后原未读、回执和已撤权共享保持。更换签发公钥后旧会话与旧证明失效，主体映射稳定。新回复迁回全新 Node 库，通过 SQLite 完整性与外键检查，原库未接收目标端变更。 |

初测中，过早按 Content-Length 拒绝超限请求会截断本机 413 响应。改为按实际流式字节限制，已复测。离线迁移在 RPC 边界遇到 SQLite 行对象不可克隆，改为内存中的 JSON 传输后往返检查通过。以上均为同一台 Windows 机器上的本地验证，不能替代双账号、虚拟机、真实公网或跨物理设备测试。
