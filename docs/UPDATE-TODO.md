# QQ-Theme 桌面版更新与优化交接

2026-12-29 · 基线 [Desktop Beta 3](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3) · 提交 `8db2fe2` · Windows x64

**下版要解决三个用户可见的问题。** 检查更新必须说明实际查到了什么，桌面包要适配官方 Orca 1.4.326，主窗口的个人头像、昵称和签名要回到一级顶栏。下方版本快照和原因分析保留接手时的记录。勾选项表示已完成开发及本地验收。

## 1. 接手时的版本快照

| 对象 | 核对结果 |
| --- | --- |
| 已发布的 QQ 桌面版 | `1.0.0-beta.3`，标签 `desktop-v1.0.0-beta.3`。当前只支持 Orca `1.4.323` 的指定构建 |
| 本机官方 Orca | 安装清单为 `1.4.323`，提交 `d0ea8932dcc60124d16507afa9c7b3b31a541d27`。与 Beta 3 匹配 |
| 上游稳定版 | [Orca v1.4.326](https://github.com/stablyai/orca/releases/tag/v1.4.326)，2026-12-28 21:09 UTC 发布。[源码提交](https://github.com/stablyai/orca/commit/27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2) 为 `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2` |
| 目标构建依赖 | [上游 package.json](https://github.com/stablyai/orca/blob/v1.4.326/package.json) 仍指定 Electron `45.8.2`、pnpm `12.18.0`。Electron 相同不能证明 Orca 的模块、IPC 或数据格式兼容 |
| 目标安装包 | [orca-windows-setup.exe](https://github.com/stablyai/orca/releases/download/v1.4.326/orca-windows-setup.exe) 的 GitHub 资产 SHA-256 为 `cf6863de9fe14456745c42846596471e520a793fbbca100b0198857674f18508`。构建时仍需核对下载文件 |
| 市场配色插件 | `1.0.3`，独立版本线，不参与桌面 ZIP 的升级比较 |

**当前影响**　Beta 3 与本机原版匹配，只说明可以启动。用户若先将原版升级到 1.4.326，Beta 3 会因版本不匹配拒绝启动。已有新版原版的用户应先使用原版，等待匹配的 QQ 包。不要为启动旧包而降级已迁移的 Profile。

## 2. P0 · 修复“检查更新”误报

### 已定位的原因

根据用户反馈和 1.4.323 代码核对，设置页存在一条**没有查询发布源就显示“已是最新”**的路径。尚未在 1.4.326 上实测。下列 `src/` 路径属于上游 Orca，持久修改需落在本仓库的补丁或 Overlay 中。

1. [desktop/index.cjs](../desktop/index.cjs) 的便携入口要求 `process.defaultApp` 为真、`app.isPackaged` 为假。这是当前复用运行时的启动方式。
2. 设置页 `src/renderer/src/components/settings/updates/run-update-check.ts` 发起 `window.api.updater.check()`。主进程 `src/main/updater/lifecycle/updater-ipc-handlers.ts` 将请求交给 `checkForUpdatesFromMenu`。
3. 同目录 `updater-menu-checks.ts` 在 `!app.isPackaged` 时直接返回 `not-available`。定时检查的 `updater-scheduling.ts` 也有同类分支。
4. 设置页 `update-status-row-model.ts` 将没有附加信息的 `not-available` 映射成 `up-to-date`，`UpdateStatusRow.tsx` 最终显示“已是最新”。

### 修复清单

- [x] **先消除误报。** 在 QQ 便携版中区分“尚未检查”“当前入口不支持检查”“检查失败”和“已成功检查”。真实查询接通之前，提供“查看官方版本”和“查看 QQ 发布页”。保留原版、开发预览和远程服务各自的更新语义。
- [x] **分开显示两个产品。** 设置 → 关于分别列出“Orca 原版”和“QQ-Theme 桌面版”。原版展示本机安装版本、官方最新稳定版；QQ 版展示自身版本、最新桌面包、所需 Orca 版本。可从 `desktop/versions.json` 与包内 `qq-desktop.json` 获取 QQ 构建信息，不能只读返回 Orca 版本的 `app.getVersion()`。
- [x] **接入只读检查。** 原版对照 [官方稳定发布](https://api.github.com/repos/stablyai/orca/releases/latest)。QQ 版查询 [仓库发布列表](https://api.github.com/repos/Arukasaeled/QQ-Theme/releases)，筛选已发布的 `desktop-v*` 及 Windows x64 ZIP，Beta 用户包含预发布版，排除市场插件标签。按语义版本比较，不能只查 `/latest`，它会漏掉 Beta 3。
- [x] **明示兼容关系。** 建议每个桌面 Release 额外附带从构建信息生成的机器可读清单，至少包含桌面版本、支持的 Orca 版本和提交、架构、ZIP 文件名及校验值。旧 Release 缺字段时显示“兼容性待确认”并链接说明，不推断可安装。
- [x] **统一入口。** 设置页、应用菜单、托盘和更新通知使用同一结果。检查失败可重试；如展示缓存，标出上次成功检查时间。不要把远程服务器或插件的更新结果写进桌面状态。
- [x] **保持手动升级。** 给出匹配包和官方发布页链接。沿用原版的安装与更新流程，不伪造 `app.isPackaged`，不从 QQ 版调用原版的下载安装或重启覆盖逻辑。

### 必须能区分的结果

| 条件 | 应显示的结果与操作 |
| --- | --- |
| 本机 1.4.323，官方 1.4.326，QQ 仅支持 1.4.323 | **Orca 1.4.326 可用。当前 QQ 版仅支持 1.4.323，升级原版后需切回原版使用。** |
| 上游已更新，也有匹配的 QQ 新包 | 显示两个版本和对应下载入口，提示先备份并退出，准备好匹配的 QQ 包再升级原版 |
| 官方与本机相同，QQ 有新包 | 原版一行显示“已是最新”，QQ 一行显示新版本及所需原版版本 |
| 无网络、接口限流、未执行检查 | 对应行显示“检查失败，重试”或“尚未检查”。另一行单独保留有效结果 |
| 本机已经升级，旧 QQ 无法启动 | 原生启动器列出当前及支持构建，提供“查看兼容版本”“返回原版”和诊断入口，无需进入设置页 |

## 3. P0 · 适配 Orca 1.4.326

- [x] **独立准备目标环境。** 保留当前 1.4.323 安装和 Beta 3 产物。用独立源码工作树及匹配的可丢弃 Windows 构建环境，核对目标安装清单、Git 提交和 Electron。现有 [构建脚本](../desktop/build.mjs) 会检查默认安装目录，仅换源码会被拦截。
- [x] **重放补丁。** 在干净的 1.4.326 上按文件名应用 [desktop/patches](../desktop/patches)，逐项处理窗口布局、聊天、会话列表、Bot 订阅和独立小窗的变更，复制 [desktop/src](../desktop/src)。重点复核窗口归属、会话移动、草稿恢复及更新 IPC。不要只改版本号或跳过提交校验。
- [x] **同步版本来源。** 更新 [versions.json](../desktop/versions.json)、[检查工作流](../.github/workflows/check.yml) 和 [Windows 构建工作流](../.github/workflows/build-windows.yml) 的目标提交、安装包地址和摘要。建议让两个工作流从同一清单取值，避免以后只改一处。核对 [portable-config.cjs](../desktop/portable-config.cjs) 和 [打包脚本](../desktop/package-portable.mjs) 依赖的原生模块、资源目录及二进制文件。
- [x] **重建并打包。** 版本跨越后按 [BUILD.md](BUILD.md) 低并发全量构建 CLI、Main、Preload、Renderer，做 Node 和 Renderer 类型检查。同步启动器 `Cargo.toml`、`Cargo.lock` 和桌面版本，保留版本独立的运行时缓存。不要复用 1.4.323 的编译输出。
- [x] **验证匹配与失配两条路径。** 在隔离 Profile 解压新 ZIP，用 `Orca QQ.exe` 启动 1.4.326 组合，确认聊天、草稿和小窗可恢复。失配组合在打开 Profile 前终止并给出可操作提示。若仍需支持 1.4.323，保留 Beta 3 下载并清楚标出两个包的适用版本。

## 4. P1 · 按用户截图修正主窗口布局

**以本次截图为准。** 早先“把个人头像放在极左导航栏”的要求已被取代。个人头像属于整扇主窗口，聊天对象头像属于具体会话。可对照 [Beta 3 深色实机图](../images/desktop-dark.png) 查看差异。

```text
┌ 应用标识   [我的头像] 昵称  个性签名…             运行状态 / 用量   窗口控制 ┐
├────────┬───────────────────┬──────────────────────────────────────────────┤
│ 会话   │ 搜索           ＋ │ 当前会话或工作区名称                 常用操作 ⋯ │
│ 通讯录 ├───────────────────┼─────────────────────────────┬────────────────┤
│ 收藏   │ 会话头像  名称 时间 │ 聊天记录                     │ 群公告         │
│ 工作区 │          消息摘要  │                             ├────────────────┤
│        │                   ├─────────────────────────────┤ 群成员    搜索 │
│        │                   │ 工具栏 / 输入区              │                │
│ 设置   │                   │                    发送  ⌄  │                │
└────────┴───────────────────┴─────────────────────────────┴────────────────┘
```

- [x] **一级顶栏。** 在 [QQNavigation.tsx](../desktop/src/qq/QQNavigation.tsx) 的 `QQNavigationRail` 移除可见的 `QQProfileMenu`。在 [01-window.patch](../desktop/patches/01-window.patch) 的 `TitlebarLeftControls` 内、应用标识右侧挂载一次，头像起点与下方会话列表内容对齐。右边保留 `QQTitlebarActions` 的运行状态、用量和窗口控制。导航栏从“会话”开始。
- [x] **个人资料。** [QQProfileMenu.tsx](../desktop/src/qq/QQProfileMenu.tsx) 当前触发器只显示头像。改成单行圆头像、昵称、弱化签名，复用已有资料存储和“显示个性签名”开关。点击打开向下对齐的编辑浮层，关闭后焦点回到触发器。窗口变窄时先隐藏签名，再截断昵称，头像始终可见。
- [x] **拖动与同步。** 在 [chrome.css](../desktop/src/qq/chrome.css) 调整原导航栏头像边距和顶栏可点击区域。资料按钮使用 `no-drag`，空白处仍能拖动、双击最大化。保留小窗 `stylesOnly` 路径，修改个人头像后同步本人消息和小窗；修改智能体头像仍只影响对应会话、标题和智能体气泡。
- [x] **二级顶栏与聊天。** 搜索框与会话标题处于同一横排。保留贴边气泡、上置工具栏和右下发送按钮。用真实会话操作填充右侧按钮，避免添加没有功能的通话、视频或天气占位。
- [x] **截图延伸建议。** 宽窗口展开右栏后，可将 [QQWorkspaceDrawer.tsx](../desktop/src/qq/QQWorkspaceDrawer.tsx) 目前互斥的公告与成员页改为上方公告摘要、下方可搜索成员列表。窄窗保留切换和收起，工具入口独立保留。优先完成头像归位，不让这项扩展阻塞兼容修复。

## 5. 交付前勾选

- [x] 记录一次“本地落后于官方”和一次“检查不可用”的界面结果，确认各入口没有误报。新版本恰好相同时也要能证明发生了真实查询。
- [x] 同一隔离示例会话输出深色、浅色主窗口以及窄窗或独立小窗截图，核对顶栏头像、签名收缩、拖动区及右侧窗口按钮。分屏不重复挂载个人资料。
- [x] 同步中英文 README、[安装说明](INSTALL.md)、[兼容矩阵](COMPATIBILITY.md)、[构建说明](BUILD.md) 和更新日志。发布说明写明精确支持版本、升级顺序、未验证范围，保留旧包与校验文件。建议下一版使用新标签，例如 `desktop-v1.0.0-beta.4`。
- [x] 分开提交版本适配、更新检查和布局改动。交接时附提交号、ZIP、SHA-256、实机截图及未完成项。真实模型和远程会话在 Beta 3 尚未验证，不能沿用为已通过结论。

**工作区边界**　只用隔离 Profile 验收，不改真实 `%APPDATA%\orca`，不强退用户进程。保留现有 `docs/HANDOFF.md`、`docs/adjust.md`、`docs/turn.md` 的本地改动。本地 Beta 4 已适配 1.4.326，未推送或发布。

## 6. 本地交付 · 2026-12-29

- 版本适配 `a7affc4`、只读检查 `36bfeea`、布局 `ea33a75`、文档与截图 `1786484`。
- [Windows x64 ZIP](../../qq-326/beta4/Orca-QQ-Theme-1.0.0-beta.4-win-x64.zip) · [SHA-256](../../qq-326/beta4/Orca-QQ-Theme-1.0.0-beta.4-win-x64.zip.sha256) · [兼容清单](../../qq-326/beta4/qq-desktop.json)。
- [模拟旧版，实际查询](../../qq-326/qa/behind.png) · [模拟官方接口不可用](../../qq-326/qa/offline.png) · [重试后版本相同](../../qq-326/qa/same.png)。
- [界面截图](../README.md)与[验证范围](COMPATIBILITY.md)。窗口按钮和拖动区做了 Windows 命中测试，未实操物理拖动和双击。未测真实模型、远程会话、真实 Profile、跨机运行和远程 CI。
