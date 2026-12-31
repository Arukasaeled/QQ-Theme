# QQ-Theme for Orca

[English](README.en.md) · [安装与恢复](docs/INSTALL.md) · [从源码构建](docs/BUILD.md) · [版本兼容](docs/COMPATIBILITY.md)

为 Orca 提供以会话为中心的 Windows 桌面布局。左栏集中展示当前窗口的会话，双层顶栏保留 Orca 的聊天、终端和分屏操作。桌面 Beta 与原版轮流打开同一个 Orca Profile，原版程序仍独立安装。

![Windows 桌面 Beta 深色模式，显示会话侧栏、双层顶栏和原生聊天](images/desktop-dark.png)

<details>
<summary>浅色模式、窄窗口、独立小窗与分屏</summary>

![浅色模式](images/desktop-light.png)
![窄窗口](images/desktop-narrow.png)
![独立小窗](images/desktop-popup.png)
![并排分屏](images/desktop-split.png)

</details>

以上截图使用 Beta 4 的隔离示例会话。查看 Beta 6 与 Beta 7 的[深色对照](images/beta6-beta7-dark.png)、[浅色对照](images/beta6-beta7-light.png)和[验收记录](docs/DESKTOP-HANDOFF.md)。

## 选择版本

| 版本 | 功能 | 安装方式 |
| --- | --- | --- |
| 桌面 Beta 1.0.0-beta.8 | 可选工作区、会话与任务、好友申请和受邀共享，保留群公告、引用、对照、分屏和小窗 | 解压 Windows x64 ZIP，运行 `Orca QQ.exe`。需要匹配的 Orca 1.4.326 原版。 |
| 市场配色 1.0.3 | QQ Dark 和 QQ Light 两套配色，沿用原版布局 | 在 Orca 插件市场安装 QQ-Theme，再在「设置 → 外观」选择主题。 |

Beta 8 是尚未发布的本地候选，支持注册表识别和手动选择原版。账号和跨网手机连接的验证范围见[手机远控](docs/MOBILE.md)。原版仍在 1.4.323 时请使用 [Beta 3 及其校验文件](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3)。升级前先准备匹配包，完全退出并备份 Profile，再通过官方流程更新 Orca。

桌面 ZIP 可通过[构建说明](docs/BUILD.md)在本地生成，也可在配置了对应工作流的仓库中从 Windows Beta 构建运行的 Artifacts 获取。当前项目不自动发布 GitHub Release。

## 日常使用

- 在会话顶部或右键菜单关联工作区。新会话默认继承当前关联，也能选择「不关联」。实际执行位置仍由原生启动入口决定。
- 真人好友与智能体联系人分开。请先配置[独立好友服务](social/README.md)，再登录 Orca 并点击「好友」。仅适用于受管环境。共享前须逐条核准文字，好友无权直接读取本地会话或控制 Agent。

- 左栏可筛选未读、待处理和收藏，会话摘要显示草稿和当前动作。新会话选择智能体后，默认头像和名称随之更新。手动设置的头像和别名优先。
- 按 `Ctrl+K` 搜索会话、工作区、快捷提示词和常用操作。按住 `Alt` 悬停其他会话可预览，拖到聊天区边缘可分屏，拖出主窗口可独立显示。
- 宽窗口右栏同时显示公告和可搜索的群成员，窄窗口可切换公告、成员和工具。可以置顶项目约束，右键成员派活。
- 在回复下方点图钉加入对照托盘。点击托盘中的名称可将该回复放在左侧，按列复制或移除。托盘最多保留 8 条快照，每条最多 20,000 个 UTF-16 代码单元，截断处有提示。
- 双层顶栏的会话显示开关可恢复原生标签。左栏项目按钮可回到原生项目视图。
- 点击一级顶栏头像修改头像、昵称和签名，使用外观按钮调整强调色、密度和动效。深浅色随 Orca 设置。
- 在「设置 → 通用 → 关于与更新」、应用菜单或托盘检查更新。原版与 QQ 分开查询，失败可单独重试。缺少兼容清单时请先读发布说明。
- 原版更新后若出现版本不匹配提示，完全退出 QQ 版，从开始菜单打开原版。卸载与缓存清理，详见[安装与恢复](docs/INSTALL.md)。

## 项目资料

| 目录 | 入口 |
| --- | --- |
| `desktop/` | [启动入口](desktop/index.cjs)、[原生启动器](desktop/launcher/)、[QQ 界面](desktop/src/qq/)和[宿主补丁](desktop/patches/) |
| `desktop/tests/` | [构建及验收命令](docs/BUILD.md#定向验证)，包含浏览器组件和解压候选测试 |
| `social/` | [本机服务、身份边界、架构图、API 和部署](social/README.md)，入口 `node server.mjs`，诊断 `node diagnose.mjs`，测试 `pnpm test` |
| `themes/` | [市场插件清单](orca-plugin.json)引用的配色文件 |
| `experiments/` | [工作区面板实验](experiments/workspace-panel/)和 [1.4.328 源码预移植](experiments/orca-1.4.328/)，均与当前桌面构建独立 |
| `docs/`、`images/` | 维护文档、示例截图 |

[产品演进计划](docs/PRODUCT-EVOLUTION.md) · [更新路线](docs/UPDATE-TODO.md) · [集成方式与原版扩展实测](docs/ARCHITECTURE.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)
