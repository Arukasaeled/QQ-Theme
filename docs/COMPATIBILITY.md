# 版本兼容与验证范围

| 项目 | 桌面 Beta 1.0.0-beta.4 |
| --- | --- |
| 系统 | Windows x64 |
| 原版 Orca | 1.4.326，提交 `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2`，默认当前用户安装 |
| 发行包运行时 | 复用本机原版的 Electron 45.8.2 x64 |
| 开发预览 | 使用独立的 Electron 45.8.2 和隔离 Profile。 |
| Profile | 使用原版 `%APPDATA%\orca` 下的 Profile 选择和持久化。请退出一个版本后再启动另一个。 |
| 安装与升级 | 解压安装。原版负责自身的自动更新。Beta 失配时从开始菜单启动原版。 |

Orca 1.4.323（`d0ea8932dcc60124d16507afa9c7b3b31a541d27`）请使用 [Beta 3 和校验文件](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3)。新旧包不能互换。

## Beta 4 本机验证

在独立目录解压并核对官方安装包，保留现有 1.4.323 安装。全量构建 CLI、Main、Preload、Renderer 后，通过 Node 和 Renderer 类型检查，用原生启动器运行解压的 ZIP。仅测试副本加入隔离 Profile、CDP 和更新场景控制。发行 ZIP 不含这些测试改动。

- 1.4.326 匹配构建恢复示例聊天。草稿随会话移入 560 × 620 小窗，重启后仍在，移回主窗口内容一致。1.4.323 失配时显示当前和支持构建，并在创建 Profile 前停止。
- 个人资料保存后焦点回到顶栏。搜索框和头像左边缘均为 60 px。窄窗隐藏签名，分屏仅有一个资料入口。Windows 命中测试确认空白区为标题栏、头像为客户区，右侧依次为最小化、最大化和关闭。CDP 截图不包含系统绘制的窗口按钮。
- 2026-12-29，设置页实查官方稳定版 1.4.326 和 QQ Beta 3。应用菜单用模拟的 1.4.323 版本号查询实际发布源，显示升级后需切回原版。托盘测试中仅模拟官方请求失败，QQ 查询仍成功，单独重试官方后 QQ 的检查时间未变。新清单兼容分支使用模拟发布数据验证。
- 未验证真实模型、远程会话、真实个人 Profile、跨机运行、物理鼠标拖动与双击最大化、GitHub Actions 或公开发布。

## 历史验证

Beta 3 本机 ZIP 为 68.54 MiB。校验 SHA-256 后，在解压副本中加入仅供验证的 Profile 隔离和 CDP 入口。用原生启动器恢复主窗口与独立小窗，验证跨窗固定、左右对照、移除后焦点、主题切换、减少动效和重复启动转交。隔离入口未打入 ZIP。

Beta 2 已验证首次发送前从 Codex 改为 Gemini 时的头像和名称。等待退出与版本不匹配使用模拟配置锁和示例清单验证。

此前的隔离预览验证了跨工作区会话、长期挂载量、原生置顶与关闭确认、聊天历史和草稿、分屏和外观持久化。性能数据为本地样本。503 条会话挂载 23–24 行，604 条消息分页滚动时最多观察到 38 个消息节点，回到末尾时为 22 个。15 秒空闲堆样本不能用于判断长时间内存增长。

真实个人 Profile、真实模型收发、跨机部署和远程会话未纳入本地验收。Windows ARM64、macOS 和 Linux 尚无桌面发行包。市场版沿用插件清单中的 Orca 版本范围，独立于桌面 Beta。

## English

The desktop Beta pairs a Windows x64 build of Orca 1.4.326 at `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2` with Electron 45.8.2. The original app and the Beta share Orca's profile and should run sequentially. If the original auto-updates, quit the Beta and open Orca from the Start menu.

Beta 4 restored a sample chat and its detached draft across restart and refused a mismatched installation. Settings queried both live feeds. The menu and tray checks used a simulated older local version and an injected official-feed failure, respectively. Windows hit tests covered the drag area and caption controls. Physical drag and double-click gestures and hosted CI were not exercised.

For Orca 1.4.323 keep [Beta 3](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3). Do not downgrade a migrated profile.

Local checks used sample data in isolated profiles. Personal profiles, live model traffic, external deployments and remote sessions were outside the test scope. The Marketplace theme has its own compatibility range. No desktop packages are provided for Windows ARM64, macOS or Linux.
