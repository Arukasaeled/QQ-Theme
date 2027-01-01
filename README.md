# QQ-Theme for Orca · Desktop Beta 9

[English](README.en.md) · [安装与恢复](docs/INSTALL.md) · [从源码构建](docs/BUILD.md) · [版本兼容](docs/COMPATIBILITY.md)

为 Orca 提供以会话为中心的 Windows 桌面布局。左栏集中展示当前窗口的会话，双层顶栏保留 Orca 的聊天、终端和分屏操作。桌面 Beta 与原版轮流打开同一个 Orca Profile，原版程序仍独立安装。

Beta 9 双账号验收使用两个全新隔离实例，各自使用独立 Profile、工作区、Agent 配置和凭据存储，由用户亲自登录不同 Orca 账号。验收不复制 Beta 8 登录态，也不读取日常个人 Profile。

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
| 桌面 Beta 1.0.0-beta.9 | 会话优先 QQ 界面、好友私聊和动态、选定文字组成的原生会话卡片、群组、可选加密信件、能力模板、好友委托审核和销户入口，保留原生工作区、队列、移动端与 Bot 侧聊 | 未发布的本地候选。匹配 Orca 1.4.326 与 Electron 45.8.2，源码提交为 `78f0c816`。便携包与校验记录见 [`Local/QA/QQ-Beta9/beta9-78f0c81/`](../Local/QA/QQ-Beta9/beta9-78f0c81/)。 |
| 市场配色 1.0.3 | QQ Dark 和 QQ Light 两套配色，沿用原版布局 | 在 Orca 插件市场安装 QQ-Theme，再在「设置 → 外观」选择主题。 |

Beta 9 仍是尚未发布的本地候选。普通 QQ 会话属于原生 Session。点会话顶栏「分享」后，可以选取部分可见文字发到好友私聊或好友动态。好友收到的是固定快照，不能沿链接读取原会话、附件、工具、后续消息或执行权限。动态仅限好友或仅自己可见。限时协作共享保留为另一条明确授权流程。普通社交内容由服务端可读，可选加密信件只在客户端加密正文与附件，服务端仍可见元数据。受管端才可读取 `issuer.key` 签发短时证明，普通设备只使用独立设备私钥和已批准公钥，签发私钥不得随包分发。

当前状态按证据分列如下。

| 范围 | 状态 |
| --- | --- |
| 已实现 | Beta 9 桌面改动、社交聊天/群组/空间、原生会话文字快照到私聊或好友动态、能力目录、委托界面与服务端事务、可选加密信件、服务 API 和本机迁移入口已在工作区实现。 |
| 本地已验证 | 会话卡片私聊与动态的服务测试 25/25、Cloudflare 本机测试 5/5、浏览器分享回归、Node/Web 类型检查、便携 ZIP 校验及隔离 Profile 登录态检查通过。记录见 [本地验收页](../Local/QA/QQ-Beta9/README.md)。 |
| 双账号已验证 | `78f0c816` 的两个隔离 Orca 账号已用固定测试文字验证好友卡片发送、接收和好友动态可见性。记录见 [双账号验收](../Local/QA/QQ-Beta9/accounts.md)。 |
| 跨设备已验证 | 尚无跨物理设备记录。单机双实例和 WSL 不能代表跨设备。 |
| 需要外部配置 | 真实官方账号、Cloudflare 公网资源、证书与受信身份代理、模型许可及账单核对。Cloudflare Free 的额度与超额风险见 [social/CLOUD.md](social/CLOUD.md)。 |
| 尚未实现 | 面向公众的受信身份代理登录、线上 DO 批量导入导出和大库分块迁移。 |

原生 Session 实际取字和逐条选择到发送、私聊离线补收、撤权和 B→A→B 委托闭环仍待真实双账号 Electron 验收。社交浏览器回归使用隔离协议身份，分享流程的实际 Electron 录屏尚未完成。

受管部署必须分开会话所有权、文件所有权、执行身份和模型费用归属。B 保留原件和路径，A 在自己的设备执行获准副本，B 审核 Diff 后才应用。规则工具不构成真实模型调用或计费证据。原版仍在 1.4.323 时请使用 [Beta 3 及其校验文件](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3)。升级前先准备匹配包，完全退出并备份 Profile，再通过官方流程更新 Orca。

桌面 ZIP 可通过[构建说明](docs/BUILD.md)在本地生成，也可在配置了对应工作流的仓库中从 Windows Beta 构建运行的 Artifacts 获取。当前项目不自动发布 GitHub Release。

## 日常使用

- 在会话顶部或右键菜单关联工作区。新会话默认继承当前关联，也能选择「不关联」。实际执行位置仍由原生启动入口决定。
- 真人好友与智能体联系人分开。请先配置[独立好友服务](social/README.md)，再登录 Orca 并点击「好友与消息」或「好友动态」。在本地原生会话顶部点「分享」，逐条勾选文字后发给好友或发到动态。发送的只是静态文字卡片，不共享原生会话、附件、工具、后续内容或 Agent 控制权限。需要限时共同查看已选择的投影时，打开卡片页内的「限时协作共享」。
- 当前源码支持在限时协作中将一条发言或评论引用回原生会话。所有者预览并确认后，引用追加到来源草稿。委托方审核完成后也可回填成果摘要。这两条路径都会保留现有草稿，由本人决定是否发给 Agent。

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

[产品演进计划](docs/PRODUCT-EVOLUTION.md) · [更新路线](docs/UPDATE-TODO.md) · [设计系统](docs/DESIGN-SYSTEM.md) · [集成方式与原版扩展实测](docs/ARCHITECTURE.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)
