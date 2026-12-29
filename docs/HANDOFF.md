# QQ-Theme 开发交接

## 2026 年 12 月 29 日 · Windows Beta 3

Phase A `6eb5582`、Phase B `00a11ab`、Phase C `472a3c0` 已完成。Phase D 的轻量 ZIP 和 SHA-256 校验文件在仓库外的 `../qq-turn-d/portable/`。构建复用 `../qq-turn-a/src` 的 Orca 1.4.323 工作树和已验证的 Main、Preload、CLI，已重建 Renderer。旧版 Main 构建问题已解决。

详见[兼容与验证范围](COMPATIBILITY.md)及[构建步骤](BUILD.md)。后续如需验证真实模型或远程会话，请使用专门的测试账户和远程目标。

## 历史记录 · Phase 6 快照

更新于 2026 年 12 月 27 日。开发暂停在 Phase 6 快照 `7b00cd9`。最后完成本机隔离验证的 Windows x64 Beta 来自 Phase 5。恢复工作时，优先解决 Electron Main 构建，再验收 Phase 6 的交互。

## 阶段进度

| 阶段 | 提交 | 已完成和验证范围 |
| --- | --- | --- |
| 0 · 会话侧栏 | `7c15fac` | 隔离重启恢复 3 条会话、4 条示例消息及草稿。 |
| 1 · 集成方式 | `72ee978` | 原版 CSS 注入可撤销。CLI 和 DOM 枚举会漏会话，所以桌面完整布局采用上游源码补丁，市场配色仍单独维护，CDP 用于验证。 |
| 2 · 会话数据 | `6899340` | 将会话 UI 与 Orca 原生的会话数据及操作分离。 |
| 3 · 界面布局 | `09301bf` | 双层顶栏、外观与别名、聊天样式和输入区。已验证深浅色、窄布局和分屏。 |
| 4 · 渲染性能 | `192b822` | 增量索引、行复用及虚拟列表。503 条会话仅挂载 23–24 行，604 条消息滚动时最多观察到 38 个消息节点。短时堆样本不足以判断长期内存增长。 |
| 5 · Windows Beta | `43e20b7` | ZIP 已解压并在隔离 Profile 中启动和重启。验证了第二实例退出与版本失配时拒绝启动。恢复脚本仅用替代程序验证调用路径。 |
| 6 · 工作区功能 | `7b00cd9` | 已提交通讯录与群协作入口、收藏与未读、全局及会话内搜索、快捷提示词、任务状态、小窗、外观导入导出。完整构建失败，交互待验收。 |

## Phase 6 当前阻塞

- **已验证。** 全量构建已通过 CLI 产物检查。小窗补丁在已有的 Orca 工作树上通过反向应用检查，说明该修改已在那里应用。
- **失败。** Electron Main 首次构建退出码为 `3221226505`。关闭隔离预览后用低并发单独重试，在 `transforming...` 后退出，记录为 `-1073741571`（`0xC00000FD`，Windows 栈溢出）。两次均无可用的编译诊断，根因尚未确认。
- **未验证。** 干净基线上的整套补丁、Phase 6 完整构建和交互、GitHub Actions 远程运行、真实个人 Profile、真实模型收发、远程会话及跨机部署。Phase 6 ZIP 未生成。

## 恢复顺序

1. **定位 Main 构建异常。** 核对官方 Orca 安装及构建源码都匹配 Orca `1.4.323` 和提交 `d0ea8932dcc60124d16507afa9c7b3b31a541d27`。使用独立源码目录，参考 [检查工作流](../.github/workflows/check.yml) 按文件名顺序检查并应用所有补丁。将 `desktop/src/` 的内容复制到上游 `src/renderer/src/`，在上游运行 `pnpm run typecheck:node` 和 `pnpm run typecheck:web`。分开记录类型错误与打包进程异常。如果类型检查通过而 Main 仍退出，可在独立目录对比 Phase 5 与 Phase 6 的 Main 构建以缩小范围。
2. **生成新包。** 小窗新增了 Main 和共享 RPC 的改动。按 [构建文档](BUILD.md) 完成 CLI、Main、Preload 与 Renderer 全量构建，打包时使用锁定的 Electron `45.8.2` x64。将新 ZIP 解压到独立目录，以隔离 Profile 启动。
3. **先验收跨窗和输入行为。** 核对小窗初始尺寸 `560×620`，会话及未发送草稿能移入小窗再移回。验证快捷提示词只插入当前分屏的草稿且不会发送。
4. **验收其余功能。** 验证全局和会话内历史搜索、收藏重启后保留、未读筛选与标为已读、任务状态、通讯录与已有群入口及外观导出后再导入。创建群或加入成员可能启动智能体，先用已有群验证入口。完成本地验收后，再安排 [Windows Beta 工作流](../.github/workflows/build-windows.yml) 和跨机检查。

## 本机资料与保护范围

以下路径只适用于当前开发机。原交接文档保留完整目标和历史约束。

| 项目 | 本机路径 |
| --- | --- |
| 现有 Orca 源码工作树 | `D:/Anything/Orca-Theme/orca-323` |
| 用户现有桌面入口及产物 | `D:/Anything/Orca-Theme/QQ-Theme-Desktop/qq` |
| 原交接文档 | `D:/Anything/Orca-Theme/QQ-Theme-Desktop/QQ-Theme-HANDOFF.md` |
| Phase 6 日志 | `D:/Anything/Orca-Theme/QQ-Theme-Desktop/beta-validation/` 下的 `phase6-build.log` 和 `phase6-main.log` |
| Phase 5 ZIP | `D:/Anything/Orca-Theme/QQ-Theme-Desktop/beta-validation/Phase 5 Distribution/Orca-QQ-Theme-1.0.0-beta.1-win-x64.zip` |

保留现有工作树改动及用户运行的桌面产物。验收使用隔离 Profile，避免向真实 `%APPDATA%\orca` 写入测试数据。日志、测试资料与本地 ZIP 留在仓库外。
