# QQ-Theme 的桌面集成方式

Windows 实验基线为 Orca 1.4.323，提交 [d0ea8932](https://github.com/stablyai/orca/tree/d0ea8932dcc60124d16507afa9c7b3b31a541d27)。以下结果对应 2026 年 12 月 27 日的本地安装包。

**选择两种交付形式。** 市场插件直接给原版换色。完整界面保留匹配版本的源码补丁与 React 组件，沿用 Orca 的会话、工作区、权限和数据写入路径。CDP 只用于隔离开发验证。普通启动不需要调试端口。

## Windows 轻量包

`Orca QQ.exe` 读取配置锁并校验原版清单，在 `%LOCALAPPDATA%\OrcaQQ\1.0.0-beta.3` 创建单独的运行目录。可执行文件、DLL 和语言资源优先使用硬链接，文件系统不支持时复制到缓存。应用通过目录联接访问原版自带的模块与资源。Orca 要求 Windows 安全与注册表模块位于应用真实路径内，因此 ZIP 单独保留 `out/node_modules/@orca`。

启动器用匹配的 `default_app.asar` 加载 `qq-portable`，沿用 Orca 的单实例、配置锁和窗口恢复逻辑。原版安装目录、应用归档和更新程序保持原样。启动器等待应用退出，异常时显示退出码和版本。缓存占用与 ZIP 下载体积取决于不同因素，跨卷或重定向目录下的缓存可能占用更多空间。

## 原版实测

在单独的测试 Home 和 Profile 内，先用源码版保存三条原生聊天、一个普通终端、四条示例消息和一份未发送草稿。退出后用同版本的已安装 Orca 打开这份测试数据。全程使用隐藏窗口，调试端口由系统分配，核实仅监听 IPv4 回环地址。未连接个人 Profile，未发送模型请求。

| 问题 | 观察与判断 |
| --- | --- |
| 能直接用已安装的 Orca 吗 | 能运行市场配色，也能做临时 CSS 实验。安装版从内置 Renderer 加载主窗口，开发用的 `ELECTRON_RENDERER_URL` 仅在非打包模式生效。 |
| 能省去额外的 Electron 吗 | Beta 2 起在本地缓存目录复用已安装的 Electron，开发构建仍需要独立运行时。 |
| 数据如何继承 | 两个程序依次打开同一个隔离 Profile，原生标题、置顶、四条消息和草稿均可见。个人账户、在途任务、远程连接和全部终端的续接仍需单独验收。 |
| 能否稳定列出全部会话 | 测试工作区有三条聊天。官方 CLI 的 `agent list` 只返回 Claude 一条，`truncated` 为 false。折叠项目后左栏工作区卡片从一变为零。切换到第二个文件夹工作区后，原工作区的三个智能体标签全部退出 DOM，切回后恢复。仅依赖已渲染页面或状态查询会漏项。 |
| 原生操作能否复用 | 对测试聊天执行 `orca chat rename` 后原生标签即时改名，恢复原名后再次确认。公开插件可打开工作区、定位终端，未找到对任意结构化聊天执行定向切换、置顶、确认关闭的完整接口。源码版调用原生命令。 |
| 双层顶栏能否实现 | 源码版测得全宽 40 px 顶栏和 52 px 会话栏，聊天工具位于第二行。插件面板无法控制系统窗口控件与拖动区。未对安装版模拟原生窗口操作。 |
| 能否恢复 | 移除实验样式后，用户气泡恢复原颜色和 14 px 圆角，四条消息仍在。退出隐藏窗口后安装版进程退出。正式桌面版与原版分开存放，完全退出后直接从原版入口启动。 |

## 为什么保留源码适配

- [插件清单](https://github.com/stablyai/orca/blob/d0ea8932dcc60124d16507afa9c7b3b31a541d27/docs/reference/plugin-manifest.md)允许贡献面板、编辑器和状态栏，`sidebarCards` 仍为保留字段。[主题](https://github.com/stablyai/orca/blob/d0ea8932dcc60124d16507afa9c7b3b31a541d27/docs/reference/plugin-themes.md)使用规定的颜色令牌。市场插件继续使用 data 模式，不申请 Worker 权限。
- [插件 Host API 1.10](https://github.com/stablyai/orca/blob/d0ea8932dcc60124d16507afa9c7b3b31a541d27/docs/reference/plugin-host-api.md)的 `workspace.list` 上限 500，`agents.list` 和 `terminal.list` 在一个工作区内各有 50 条限制。`agent.listSessions` 是本机历史。状态、历史和仍存在的标签分别回答不同问题。远程主机还受连接和能力协商限制。
- [原生 Renderer](https://github.com/stablyai/orca/blob/d0ea8932dcc60124d16507afa9c7b3b31a541d27/src/renderer/src/runtime/local-structured-session-tabs-sync/subscription.ts)已通过 `session.tabs.subscribeAll` 接收标签变更，工作区 Store 管理布局和窗口归属。复用它可保留权限、锁、关闭确认和 Bot 主机规则。这些客户端内部 RPC 不应当作插件公开授权。
- 关闭标签、取消本次执行、停止 Bot 和删除历史是不同操作。只显示归属当前窗口的会话。后台侧聊以所属主机的有效状态和用户可见列表为准，保留未知状态，不从远程断连推断删除。

## 样式实验和升级

[visual-preview.css](../runtime/visual-preview.css) 是独立的开发样式，仅针对 1.4.323 的原生 DOM。复验时用隔离测试窗口的开发工具临时加载该文件，再移除同一张样式表。实测用户气泡为蓝色、回复区为灰色、输入框圆角为 12 px。它不枚举会话，不建立连接，不改安装文件。页面标记变化时应停止实验。不要在真实工作窗口开启调试服务。

升级前核对安装目录下的编译清单版本及提交、在对应源码上重放补丁，并在隔离环境复验打开、置顶、关闭、恢复和分屏。失配时使用原版。若未来上游提供带宿主身份的完整标签订阅、原生布局命令及窗口贡献点，可以替换数据适配层，沿用现有界面。
