# 版本兼容与验证范围

## Alpha 1 稳定发行

| 项目 | 桌面 Alpha 1.0.0-alpha.1 |
| --- | --- |
| 系统 | Windows x64 |
| 原版 Orca | 1.4.326，提交 `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2`，注册表、默认目录或手选原版程序 |
| 发行包运行时 | 复用本机原版的 Electron 45.8.2 x64 |
| 开发预览 | 使用独立的 Electron 45.8.2 和隔离 Profile。 |
| Profile | 日常使用沿用原版 `%APPDATA%\orca` 下的 Profile 选择和持久化，原版与 Beta 依次启动。双账号验收另用两个全新隔离 Profile、工作区、Agent 配置与凭据存储，不复制 Beta 8 登录态。 |
| 安装与升级 | 解压安装。原版负责自身的自动更新。桌面包失配时从开始菜单启动原版。 |

Alpha 1 对应实验版 Beta 9，后续 Alpha N 对应 Beta N+8。公开 ZIP 和兼容清单随 [GitHub Release](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-alpha.1) 提供。1.4.328 的源码预移植与桌面发行分离，当前不支持该版本运行时。

## Alpha 1 证据边界

- **已实现**　工作区包含 QQ 桌面改动、普通聊天/群组/空间、能力目录、可选加密信件、委托审核、设备证明、销户、服务 API 与迁移入口。
- **本次变更已验证**　Alpha/Beta 更新排序、稳定通道过滤和更新比较的定向 Node 测试 24/24 通过。Windows 发行工作流在干净 runner 执行构建、原生启动器测试及便携包校验。
- **历史本地验证**　提交 `78f0c816` 的会话分享服务测试 25/25、Cloudflare 本机测试 5/5、浏览器分享回归、Node/Web 类型检查、便携包校验和隔离 Profile 登录态检查通过。续作另已在独立 Orca 1.4.326 树通过社区及委托/回填浏览器场景与渲染器类型检查。后者不代表 Alpha 1 真实账号、原生 Session Electron 取字或完整便携构建。
- **双账号已验证**　用户从隔离 A 账号发送普通好友消息 `hi`，隔离 B 账号在毫秒级收到。`78f0c816` 对应的两套隔离 Orca 账号另以固定安全文字验证了好友卡片投递和好友动态可见性。该记录不覆盖 Alpha 1 原生 Session 分享。
- **跨设备已验证**　没有跨物理设备记录。单机双实例和 WSL 只说明本地隔离环境可运行。
- **需要外部配置**　真实官方账号、Cloudflare 公网资源、证书、受信身份代理、模型许可和供应商账单核对。Cloudflare Free 额度与超额风险见 [social/CLOUD.md](../social/CLOUD.md)。
- **尚未实现**　面向公众的受信身份代理登录、线上 DO 批量导入导出和大库分块迁移。

新版真实 Orca 双账号下的私聊、会话分享、离线补收/服务重启/撤权和 B→A→B 委托闭环仍待验收。新版分享界面实际 Electron 录屏与跨物理设备、公网、模型用量和费用也尚未验证。

普通社交内容可由服务端读取。可选加密信件只保护客户端正文和附件，元数据仍由服务处理。受管端持有 `issuer.key` 并签发短时证明，普通设备只使用独立设备私钥和批准公钥。签发私钥不得放入普通客户端、Profile、同步盘或发行 ZIP。

Orca 1.4.323（`d0ea8932dcc60124d16507afa9c7b3b31a541d27`）请使用 [Beta 3 和校验文件](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3)。新旧包不能互换。

## Beta 8 本地候选

沿用 Beta 7 的精确匹配门禁。好友服务使用独立 Node 24 进程，桌面 ZIP 不携带证书、私钥或数据库。账号验证、单机协议验证和官方跨账号联验各自独立。[配置与限制](../social/README.md)

## Beta 7 本地候选

仍需相同的 Orca 1.4.326 官方构建。此次调整桌面配色、状态反馈、面板过渡和补丁组织，保留上游账号、会话和移动端接口。[上游预检](UPSTREAM-PREFLIGHT.md)与补丁试用不能替代完整构建和真机验收。下方 Beta 6 的真机记录仅作对照。

## Beta 6 本地候选

便携版在本机版本、提交、运行资源及手机页面核对成功后配置 Orca Cloud 公开客户端。实际账号授权及手机连通性见[手机验收范围](MOBILE.md)。Beta 6 不适用于 1.4.327 或 1.4.328。请保留匹配安装，勿降级 Profile。

- [本地构建](DESKTOP-HANDOFF.md)的隔离解压副本可从 QQ 资料卡发起登录。已核对 PKCE 浏览器请求及本机临时回调地址，随后取消。未领取真实令牌。组织限制使用合成状态，确认原生门禁会接管界面。两个测试 Profile 来回切换后，昵称和终端字号各自保留。
- 原生移动端设置可选 LAN 与 Relay，桌面能读取手机页面清单。缺件、错误协议和错误提交在访问 Profile 前停止。用户另行确认本轮真机验收全部通过，涵盖账号、同网和移动数据 Relay 操作。反馈范围及复测步骤见[手机远控](MOBILE.md)。
- 隔离副本使用模拟发布数据和文档焦点验证设置页、应用菜单和托盘回调。Orca 离线、QQ 服务返回 503 时均可单独重试，另一来源的结果和时间保持不变。详情页外可打开通知，详情页内无同内容提示，重新加载后仍有最后一次结果。未实测 Windows 前台焦点与托盘点击。
- 未打包 Electron 加载匹配原版的未修改归档，与 QQ 的解压副本交替启动四次。同一合成 Profile 保留项目组、工作区、备注、置顶与未读、终端字号、快捷键、两份中文草稿和两张重排图片。QQ 右键新话题获独立 ID，新会话历史为空，旧草稿和附件未带入。新话题重启后收到首个模拟回复，分隔标记可见。正式原版程序的前台往返另验。
- 在 QQ 便携副本内，将 Claude 命令指定为上游测试程序，核对真实宿主回执。排队后删除的消息没有送出，停止任务会暂停队列，继续后只投递一次，追加未产生额外中断。未调用真实模型。
- 使用相同模拟程序验证 Bot。完成主聊天的首轮设置前，右键菜单不显示「新话题」。完成后，新话题在 Bot 自己的工作区创建独立侧聊。主聊天内容、草稿和附件未带入侧聊，回到主聊天仍能看到原草稿和图片。侧聊收到一次回复，分隔标记仅在侧聊显示。
- 可复现的浏览器夹具覆盖联系人隔离、搜索展开、窄窗输入区、资料编辑、两区独立滚动和最大化还原。使用真实模型的 Agent 和 Bot 回执、输入法选词、物理触控板及跨窗拖动仍需实测。

## Beta 5 本地候选（历史）

原生启动器自动发现 D 盘中文路径，手动指定匹配安装通过，指定不存在的程序时不创建 Profile。测试覆盖默认安装、多安装、清单和主包缺失、同版本不同完整提交、缺资源、锁持有者与联接切换。Electron 45.8.2 跨盘检查使用隔离 Profile 和测试入口。解压候选 ZIP 后，仅在测试副本中指定隔离目录并加入后台测试，原生启动器拉起真实主进程，更新状态接口返回预期版本和完整提交。未实测个人 Profile、原版前台切换、真实输入法或跨机部署。1.4.327 尚无兼容包。

## Beta 4 本机验证（历史）

在独立目录解压并核对官方安装包，当时保留 1.4.323 安装。全量构建 CLI、Main、Preload、Renderer 后，通过 Node 和 Renderer 类型检查，用原生启动器运行解压的 ZIP。仅测试副本加入隔离 Profile、CDP 和更新场景控制。发行 ZIP 不含这些测试改动。

- 1.4.326 匹配构建恢复示例聊天。草稿随会话移入 560 × 620 小窗，重启后仍在，移回主窗口内容一致。1.4.323 失配时显示当前和支持构建，并在创建 Profile 前停止。
- 个人资料保存后焦点回到顶栏。搜索框和头像左边缘均为 60 px。窄窗隐藏签名，分屏仅有一个资料入口。Windows 命中测试确认空白区为标题栏、头像为客户区，右侧依次为最小化、最大化和关闭。CDP 截图不包含系统绘制的窗口按钮。
- 2026-12-29，设置页实查官方稳定版 1.4.326 和 QQ Beta 3。应用菜单用模拟的 1.4.323 版本号查询实际发布源，显示升级后需切回原版。托盘测试中仅模拟官方请求失败，QQ 查询仍成功，单独重试官方后 QQ 的检查时间未变。新清单兼容分支使用模拟发布数据验证。
- 未验证真实模型、远程会话、真实个人 Profile、跨机运行、物理鼠标拖动与双击最大化、GitHub Actions 或公开发布。

## 历史验证

### 早期 1.4.326 候选

本地候选来自 QQ-Theme 提交 `f04dab1`，与上表的 Orca 版本、完整提交、架构及 Electron 完全匹配。候选沿用 Beta 4 版本号，保存在 `Local/QA/Roadmap-Checks/candidate-1.4.326/verified-portable/`。留档的 Beta 3 和 Beta 4 ZIP 及清单保持原样。

- 在固定 Orca 1.4.326 重放 6 份补丁，完整构建 CLI、Main、Preload、Renderer。Node 和 Renderer 类型检查通过，打包后独立计算的 SHA-256 与发布清单一致。
- Chrome 通过 8 项聊天检查，覆盖 QQ 和原生布局、编辑器数量、Tab 顺序、用户和助手消息、缺失标记回退。12 项窗口转移模拟检查及 3 项会话行投影测试通过。
- 解压候选，仅在测试副本中设置隔离 Profile 和后台启动。1.4.326 匹配启动，实际更新 IPC 返回官方 1.4.327 和 QQ Beta 3，后者缺少独立清单，兼容性待确认。以 1.4.323 资源启动时入口返回 10，隔离 Profile 目录未创建。此次检查未调用会显示窗口的原生启动器。
- 未验证候选的中文输入法、附件重排、跨窗草稿、远程会话、正式 Profile 或公开发布。1.4.327 只做上游源码预检，4 份补丁未应用，未构建 1.4.327 的 QQ 包。

### 早期版本

Beta 3 本机 ZIP 为 68.54 MiB。校验 SHA-256 后，在解压副本中加入仅供验证的 Profile 隔离和 CDP 入口。用原生启动器恢复主窗口与独立小窗，验证跨窗固定、左右对照、移除后焦点、主题切换、减少动效和重复启动转交。隔离入口未打入 ZIP。

Beta 2 已验证首次发送前从 Codex 改为 Gemini 时的头像和名称。等待退出与版本不匹配使用模拟配置锁和示例清单验证。

此前的隔离预览验证了跨工作区会话、长期挂载量、原生置顶与关闭确认、聊天历史和草稿、分屏和外观持久化。性能数据为本地样本。503 条会话挂载 23–24 行，604 条消息分页滚动时最多观察到 38 个消息节点，回到末尾时为 22 个。15 秒空闲堆样本不能用于判断长时间内存增长。

真实个人 Profile、真实模型收发、跨机部署和远程会话未纳入本地验收。Windows ARM64、macOS 和 Linux 尚无桌面发行包。市场版沿用插件清单中的 Orca 版本范围，独立于桌面 Beta。

## English

Desktop Alpha 1 is the stable release track paired with experimental Beta 9. It targets the exact Windows x64 Orca 1.4.326 and Electron 45.8.2 pairing. Alpha 1 maps to Beta 9, and later Alpha N versions map to Beta N+8. The current update logic ranks these tracks together and keeps Beta prereleases out of the Alpha stable feed.

The user confirmed ordinary friend message delivery between isolated accounts A and B. That check does not verify native Session text selection or card sharing. The original app and the desktop Alpha share Orca's profile and should run sequentially. If the original auto-updates, quit the desktop app and open Orca from the Start menu.

Focused update tests passed 24/24. The Windows Desktop workflow builds and checks the ZIP, SHA-256 and compatibility manifest on a clean runner. Historical Beta 9 service, Cloudflare, browser and package results apply only to the source recorded at each test run. Native Session sharing, offline catch-up, revocation, the B→A→B delegation loop, physical cross-device use, public deployment and billing evidence remain unverified.

Beta 4 restored a sample chat and its detached draft across restart and refused a mismatched installation. Settings queried both live feeds. The menu and tray checks used a simulated older local version and an injected official-feed failure, respectively. Windows hit tests covered the drag area and caption controls. Physical drag and double-click gestures and hosted CI were not exercised.

For Orca 1.4.323 keep [Beta 3](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3). Do not downgrade a migrated profile.

Local checks used sample data in isolated profiles. Personal profiles, live model traffic, external deployments and remote sessions were outside the test scope. The Marketplace theme has its own compatibility range. No desktop packages are provided for Windows ARM64, macOS or Linux.
