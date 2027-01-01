# Beta 9 · 审计与实现边界

本页保留 Beta 8 的历史依据，并补充当前 Beta 9 事实。桌面目标仍是 Orca 1.4.326 与 Electron 45.8.2，构建目录是 `Local/Build/orca-qq-beta9`。当前源码提交为 `78f0c8168764f643e421078a2967c606d1b581c3`，独立便携包已生成。旧通过日志仍只适用于其记录时的源码。

## Beta 9 当前事实

### 设计与信任边界

- 保留 QQ 主界面、会话优先布局、原生 Runtime、IPC、Store、Session、账号、移动端、队列和 Bot 侧聊，不加入 Bots + Projects 导航。
- 原生会话顶栏可逐条选择已显示文字，发成好友私聊卡片或好友动态。卡片为静态快照，没有原生会话链接、附件、工具和执行权限。Social room 仍是另一种限时授权方式。
- 普通聊天与 QQ 社交服务分开。Social room 是限时投影，不是原生 Session。普通社交内容由服务端可读。可选加密信件只在客户端加密正文和附件，服务端仍可读元数据。
- 受管端使用 `issuer.key` 签发短时证明。普通设备使用独立设备私钥和已批准公钥。签发私钥不得向普通客户端分发。服务按主体、关系、成员、角色、范围、期限和 nonce 重新授权。
- 会话所有权、文件所有权、执行身份与模型费用归属分开。B 保留原件和路径，A 在自己的设备执行获准副本，B 审核 Diff 后决定应用。规则工具不算真实模型或计费证据。

### 已实现与未实现

源码已提交，包含普通聊天、群组、空间、原生会话分享、能力目录、可选加密信件、委托、设备证明、销户与服务 API。会话分享服务测试、浏览器分享回归、Cloudflare 本机迁移、固定上游构建、便携包校验和 Node/Web 类型检查均通过。打包流程的当前类型检查通过 6,773 个文件。服务端普通文字、附件、委托材料和任务状态可读，可选端到端加密仅覆盖用户明确选择的加密信件载荷。

### 验证等级

| 等级 | 当前证据 |
| --- | --- |
| 已实现 | 源码和迁移定义存在，接口与 UI 入口已接入工作区。 |
| 本地已验证 | 会话分享服务测试 25/25、Cloudflare 本机测试 5/5、分享浏览器回归、Node/Web 类型检查、便携包校验和隔离登录态检查通过。当前打包类型检查通过 6,773 个文件。 |
| 双账号已验证 | 尚无 Beta 9 新版真实 Orca 双账号记录。 |
| 跨设备已验证 | 尚无跨物理设备记录，单机双实例和 WSL 不代表第二台物理设备。 |
| 需要外部配置 | 真实官方账号、Cloudflare 资源、匹配证书、受信身份代理、模型许可与供应商账单核对。 |
| 尚未实现 | 面向公众的受信身份代理登录、线上 DO 批量导入导出和大库分块迁移。 |

新版分享界面的实际 Electron 录屏、真实 Orca 双账号私聊与会话分享、离线补收/重启/撤权和 B→A→B 委托闭环仍待验收。便携包已有本地 SHA-256 和入口回归证据，但这些材料不构成真实账号验收。

### Cloudflare 与成本边界

本轮以本机 Node 服务和本机 Worker/SQLite 模拟为主，未部署公网 Cloudflare 资源，也未开通付费资源。Cloudflare Free 的 Workers、Durable Objects、D1 和 R2 额度及触顶行为以 [social/CLOUD.md](../social/CLOUD.md) 的 2027-01-01 核对为准。免费档仍有日限额、容量和延迟计量风险，告警不能作为零费用保证。迁移能力保留自托管路径，恢复会撤销导入库中旧设备授权。

## Beta 8 历史审计

以下保留 Beta 8 当时的审计范围。基线为 QQ 3884e406 和 [Orca 1.4.326](https://github.com/stablyai/orca/tree/27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2)。后续两次本地提交未动 desktop。核对过 Beta 7 清单、8 份补丁的干净重放、独立检出和离线依赖。下文的 src 和 cloud 均相对固定上游。

## 从入口到数据所有者

| 入口 | 依据与决定 |
| --- | --- |
| 登录 | desktop/index.cjs 验证原版后配置公开客户端。src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts 指向 login.onorca.dev，scope 为 openid profile email offline_access。profile-cloud-pkce.ts 使用 S256、临时本机回调、state 和 nonce，profile-cloud-client.ts 以 code、verifier 等换取会话，禁止跟随重定向。保留原生授权与组织门禁。 |
| 身份与存储 | src/shared/orca-profiles/orca-profiles.ts 的 OrcaProfileCloudSummary.userId 是用户主体，cloudProfileId 区分云资料。cloud-session/profile-cloud-session-exchange.ts 返回 accessToken、refreshToken、expiresAt、cloud 和 capabilities，未见专为 QQ 签发的 ID token。profile-cloud-session-store.ts 使用系统加密或内存保存，开发明文选项不可用于共享。profile-cloud-session-refresh.ts 合并刷新并处理拒绝，退出时 profile-cloud-service.ts 使在途操作失效。 |
| 好友和中继 | 查阅上述端点、docs/reference、cloud/apps 和 src/shared/remote-runtime/relay。现有令牌面向 Relay、connector 等具体用途，relayed-client-audience.ts 和 client/paired-e2ee-v2-physical-channel.ts 描述配对的手机或电脑。未找到公开好友、任意跨账号参与者 ACL 或面向独立服务的多方 Relay 契约。此判断限于固定源码，不推断未公开 API。 |
| 会话 | desktop/src/qq/conversation-service.ts 与 host/ownership.ts 用主机、工作区及实体辨别对象。07-agent-im-topics.patch 在 start-thread.ts 的 structured 成功回执交还新 ID。null 目的地由宿主分配 Thread Home。运行时拥有历史，原生 Store 拥有标签和草稿。QQ 关联是 Profile 侧表，不搬动 worktree，不触发目录授权。 |
| 投递与侧聊 | 02-chat.patch 和 QQSendOptions 使用原生队列、追加、停止、恢复。qq-new-topic.ts 对 Bot 使用 startWorkspaceAgentSession 与 openBotChatTab。共享不自动发送提示词，不共享侧聊、终端、房间和远程代理。ConversationNativeMenu.tsx 展示已挂载消息读取入口，投影另做白名单，不复用含上下文的导出。 |

## 设计决定

保留双层顶栏与 QQ 会话栏。现有联系人是 Agent 目录，真人好友独立入口。会话搜索旁保留新建，筛选结果直接可见和可取消。用浅色冷纸面、深色蓝灰材质区分导航、阅读面与浮层。控制可点击区域，行内状态降低噪声。高频导航图标用带阻尼跟随，拖拽命中仍用原生几何，释放只移动装饰层。键盘焦点和消息布局不参与回弹。

工作区可在新建前选择，也可从会话标题或右键打开。来源与当前关联分开保存。目录只作元数据，实际启动位置仍由原生选择器明确决定。Git 信息优先从已打开的宿主仓库获取。删除实体级联解除关联，保留来源标识与原生历史。

好友服务单独运行。优先验证同一台受管理测试机的两个独立官方账号。在可信主进程通过官方服务核验后出具短时签名证明，服务端验证受信签发方、用途、时效与重放。签发私钥仅限管理员控制的受信环境，不随包发布，不能将持有签发权的桌面分发给不受信用户。开放网络需要受控身份代理或官方面向该服务的凭据。好友 ID 为随机公开标识。服务只接收明确预览和确认的文本与有限状态。先做 Viewer 再加角色。WSS 只提示数据有变，HTTPS 重读始终重新授权。断开时清除可见内容。无可靠授权、顺序或撤销机制的 P2P 路径暂不启用。
