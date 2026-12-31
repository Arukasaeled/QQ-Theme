# Changelog

## 1.0.0-beta.8 · 本地候选

- 保留 QQ 导航，调整深浅层次、筛选、点击反馈、磁吸和拖动归位，支持系统和应用两种减少动效设置。
- 工作区按 Profile 关联会话，支持目录、Git 分支、固定与最近、继承和解除。保留原生运行位置和会话 ID。
- 增加[受管好友服务](social/README.md)，提供独立关系存储、邀请、文字和状态快照、角色协作与服务端撤销。未配置服务时不影响普通会话。
- Windows x64 仍精确匹配 Orca 1.4.326。[设计边界](docs/EVOLUTION-DESIGN.md)

## 1.0.0-beta.7 · 本地候选

- 调整深色表面层次和浅色气泡对比度，统一控件反馈、键盘焦点和减少动态效果设置。见[前后对照与验收范围](docs/DESKTOP-HANDOFF.md)。
- 合并输入与消息展示的接入点，宿主补丁涉及文件由 71 个降为 68 个，跨补丁重复路径由 3 个降为 0 个。升级预检增加冲突行和后续影响提示。
- Windows x64 继续精确匹配 Orca 1.4.326。1.4.328 仅有独立源码预移植。

## 1.0.0-beta.6 · 本地候选

- 在验证匹配的原版资源后启用原生账号登录与手机连接。真机反馈范围见[手机远控](docs/MOBILE.md)。

- 同一联系人可以保留多个独立会话。新话题只沿用宿主确认的模型和推理强度。Ctrl+K 支持查找联系人、切换会话和新建话题。
- 仅在宿主确认完成并给出耗时后自动收起过程。失败、取消和状态不明的回合保持展开。详见[集成方式](docs/ARCHITECTURE.md)。
- 这些 Agent IM 改动从 Beta 6 开始随本地候选提供。

## 1.0.0-beta.5 · 本地候选

- 自动识别用户及全局安装，支持手选 Orca.exe。启动、诊断与返回原版复用同一目录，重新校验 1.4.326 完整构建和运行资源。
- 校验并连接同一构建官方安装中的手机网页资源。已验证桌面资源读取，手机配对、远控与 Relay 仍待[真机验收](docs/MOBILE.md)。
- 集中聊天、工作区和窗口归属接口。市场配色仍为 1.0.3。
- 构建和打包使用明确输入目录，启动缓存按版本、完整提交和路径隔离。

## Desktop 1.0.0-beta.4 (unreleased)

- Requires the official Windows x64 build of Orca 1.4.326 at `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2` with Electron 45.8.2. Keep Beta 3 for 1.4.323.
- Settings, the app menu and the tray share read-only checks for stable Orca and QQ desktop ZIP releases. Each feed has its own result and retry. The external `qq-desktop.json` names the required build, architecture, ZIP and SHA-256. A missing or invalid manifest leaves compatibility unconfirmed.
- The main title bar holds the avatar, nickname and optional signature. Wide workspace panels show announcements and searchable members together.
- Prepare a matching ZIP, quit completely, back up the profile, update through Orca and extract QQ to a fresh folder. On mismatch the launcher offers release information, diagnostics and a return to Orca.
- Local validation used isolated sample data. Live models, remote sessions, personal profiles, cross-machine deployment and hosted CI remain unverified. See [compatibility](docs/COMPATIBILITY.md).

## Desktop 1.0.0-beta.3

- The QQ layout uses edge-aligned bubbles, a top composer toolbar, a slim navigation rail and a compact usage indicator. Detached chats share the same layout.
- Search commands with Ctrl+K, preview another chat with Alt, drag to split or detach, and open the right sidebar for project notes and workspace members.
- Quote replies and code or pin snapshots from different chats. Pick a snapshot from the tray, compare two columns, and copy or remove each independently.
- Counters roll by digit. Theme changes reveal from the click position. Both respect reduced motion.
- The native launcher distinguishes an older QQ instance from the original Orca and shows build revisions in diagnostics. ZIP builds include a separate SHA-256 checksum.

## Desktop 1.0.0-beta.2

- The Windows launcher reuses the matching Orca installation and can wait for the original app to exit. Launch failures include a log and redacted diagnostics.
- Chat avatars follow the selected agent before the first message and live agent changes afterwards. Custom avatars appear in the sidebar, heading, assistant messages and detached windows.
- The sidebar shows pending work, drafts, previews and activity. Chats gain a compact resizable composer, clearer message boundaries and reduced-motion-aware transitions.

## Desktop 1.0.0-beta.1

- Orca 1.4.323 support on Windows x64 through a portable ZIP, with installed-build checks and an original-app shortcut.
- Conversation-first navigation across workspaces within the current Orca window. Pin, rename, open and close through native Orca actions.
- Two-level header, switching between conversation and native views, custom profile and conversation display, appearance settings, and an adjustable composer.
- Virtual scrolling in the conversation sidebar. The chat uses Orca's native pagination and message virtualization.

## Marketplace 1.0.3

- QQ Dark and QQ Light palettes updated for Orca's contrast checks. The standard Orca layout is retained.
