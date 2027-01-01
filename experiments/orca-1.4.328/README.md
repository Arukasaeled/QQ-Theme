# 1.4.328 源码预移植

[桌面交接](../../docs/DESKTOP-HANDOFF.md) · [8 份宿主补丁](328-patches/) · [QQ 侧补丁](328-overlay.patch) · [导入复核](imports.md)

**仅供下次升级使用。** 未下载 1.4.328 安装包，没有修改 1.4.326 的版本门禁。桌面 ZIP 只使用 1.4.326 补丁。1.4.328 目标提交为 `4f816346f01766765b7f5898dac160e3fed0160a`，取自[上游版本](https://github.com/stablyai/orca/tree/4f816346f01766765b7f5898dac160e3fed0160a)。对固定 Git 树复核 142 个相关源码文件的对象摘要，包括全部补丁落点、64 个有变动的直接导入来源和补查依赖。没有完整检出目标版本。

| 阶段 | 补丁数 | 涉及文件 | 跨补丁重叠文件 | 在目标片段上失败的补丁 / 不同文件 |
|---|---:|---:|---:|---:|
| Beta 6 基线 | 8 | 71 | 3 | 5 / 15 |
| Beta 7 正式源码的 326 补丁 | 8 | 68 | 0 | 5 / 12 |
| 本目录 328 专用补丁 | 8 | 69 | 0 | 0 / 0 |

直接导入按 [仓库预检](../../docs/UPSTREAM-PREFLIGHT.md)口径仍为 416 项。升级后接口语义仍需人工检查。首次生成三方合并工作文件至 8 份补丁重放记录约 39 分钟（09:04 至 09:43 UTC），到 QQ 侧补丁约 70 分钟（10:14 UTC）。期间穿插视觉修改、构建和测试。这是工作文件时间跨度，未单独计人工分钟。

## 冲突处理

1. 以 326 原始文件、应用 QQ 的文件及 328 原始文件三方对照。整合 02、06、07 的共同落点后，NativeChatTranscriptRow 的后续上下文依赖已消失，NativeChatStructuredSession 与 NativeChatComposerActions 只在 02 处理。另移除三个纯数字动效接入点，两个原冲突路径不再需要移植。
2. 12 个不同失败路径里，AppRootSurfaces、AppWorkspaceShell、updater-status-ipc-bridge、NativeChatMessageList 可三方自动合并。手动处理 tab-bar-surface、SortableTab、NativeChatStructuredSession、NativeChatComposerActions、NativeChatComposerField、NativeChatPaneHeader、use-native-chat-transcript-slots、NativeChatContextUsageRing。保留上游面板显隐、临时建议、工具状态、交接与停止等路径。上游拆出的 NativeChatComposerSendStopButton 单独接收发送与停止标记，因此增加一个路径。
3. 从核对完的原始片段按文件名依次执行 git apply --check、git apply。重放结果和移植后的 69 个文件按 LF 对照一致。静态解析宿主 67 份 TS/TSX、1 份 CSS、中文 JSON，另解析 QQ 覆盖层 68 份 TS/TSX 与 10 份 CSS。核对 QQComposerSlot 仍接收正文和动作两个子节点，单行启动及排队编辑不启用停靠布局。实际布局、参数类型与传递依赖需要完整宿主复验。
4. [120 项变化导入](imports.md)包含 183 次符号引用。Bot 新话题调用现在返回对象，独立 QQ 补丁按 sessionId 记录，完整对象交回宿主打开。历史预览改用方法重载推断。两个 Bot 订阅别名由 04 补丁提供，窗口标识经二次导出追溯。

## 下次升级

复现本目录的历史结果时，在独立的 QQ `3884e406` 副本中应用 `328-overlay.patch`，并用 `328-patches/` 替代该副本的 `desktop/patches/`。适配当前 QQ 源码时，按[预检迁移顺序](../../docs/UPSTREAM-PREFLIGHT.md#宿主适配的迁移顺序)处理当前补丁和好友服务接入。Bot 返回值适配已进入当前源码，历史读取也已移到宿主适配层。原生草稿适配器新增了 draft insertion、draft store 和 draft scope 三项宿主导入，这三项不在本报告的旧快照导入清单中。切换到 1.4.328 时须对目标源码逐项核对其导出和调用签名，再做确认回填场景验证。当前 1.4.328 证据仍仅为目标树比较、补丁重放和静态解析。升级仍需核对目标源码、资源、移动页面与原生模块，并完成相应隔离验收。

[公开接口退出条件](../../docs/UPSTREAM-PROPOSALS.md)仍缺窗口归属、原生标签顺序、跨主机身份与完整动作结果。[实验面板](../workspace-panel/)用 API 1.11 模拟返回验证截断、离线、超时、重复标识和历史区分。无法证明远程工作区完整性，因而保留内部依赖与独立 data 配色。20 个文件、100 项导入是后续探索值。预检第 4 版在源码仓库内，已通过[离线测试](../../desktop/maintenance/upstream-preflight.test.mjs)。
