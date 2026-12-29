# 版本兼容与验证范围

| 项目 | 桌面 Beta 1.0.0-beta.3 |
| --- | --- |
| 系统 | Windows x64 |
| 原版 Orca | 1.4.323，提交 `d0ea8932dcc60124d16507afa9c7b3b31a541d27`，默认当前用户安装 |
| 发行包运行时 | 复用本机原版的 Electron 45.8.2 x64 |
| 开发预览 | 使用独立的 Electron 45.8.2 和隔离 Profile。 |
| Profile | 使用原版 `%APPDATA%\orca` 下的 Profile 选择和持久化。请退出一个版本后再启动另一个。 |
| 安装与升级 | 解压安装。原版负责自身的自动更新。Beta 失配时从开始菜单启动原版。 |

Beta 3 本机 ZIP 为 68.54 MiB。校验 SHA-256 后，在解压副本中加入仅供验证的 Profile 隔离和 CDP 入口。用原生启动器恢复主窗口与独立小窗，验证跨窗固定、左右对照、移除后焦点、主题切换、减少动效和重复启动转交。隔离入口未打入 ZIP。

Beta 2 已验证首次发送前从 Codex 改为 Gemini 时的头像和名称。等待退出与版本不匹配使用模拟配置锁和示例清单验证。

此前的隔离预览验证了跨工作区会话、长期挂载量、原生置顶与关闭确认、聊天历史和草稿、分屏和外观持久化。性能数据为本地样本。503 条会话挂载 23–24 行，604 条消息分页滚动时最多观察到 38 个消息节点，回到末尾时为 22 个。15 秒空闲堆样本不能用于判断长时间内存增长。

真实个人 Profile、真实模型收发、跨机部署和远程会话未纳入本地验收。Windows ARM64、macOS 和 Linux 尚无桌面发行包。市场版沿用插件清单中的 Orca 版本范围，独立于桌面 Beta。

## English

The desktop Beta pairs a Windows x64 build of Orca 1.4.323 at `d0ea8932dcc60124d16507afa9c7b3b31a541d27` with Electron 45.8.2. The original app and the Beta share Orca's profile and should run sequentially. If the original auto-updates, quit the Beta and open Orca from the Start menu.

Local checks used sample data in isolated profiles. Personal profiles, live model traffic, external deployments and remote sessions were outside the test scope. The Marketplace theme has its own compatibility range. No desktop packages are provided for Windows ARM64, macOS or Linux.
