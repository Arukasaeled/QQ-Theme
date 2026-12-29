# QQ-Theme for Orca

[English](README.en.md) · [安装与恢复](docs/INSTALL.md) · [从源码构建](docs/BUILD.md) · [版本兼容](docs/COMPATIBILITY.md)

为 Orca 提供以会话为中心的 Windows 桌面布局。左栏集中展示当前窗口的会话，双层顶栏保留 Orca 的聊天、终端和分屏操作。桌面 Beta 与原版轮流打开同一个 Orca Profile，原版程序仍独立安装。

![Windows 桌面 Beta 深色模式，显示会话侧栏、双层顶栏和原生聊天](images/desktop-dark.png)

<details>
<summary>浅色模式、独立小窗、分屏与回复对照</summary>

![浅色模式](images/desktop-light.png)
![独立小窗](images/desktop-popup.png)
![并排分屏](images/desktop-split.png)
![对照托盘](images/desktop-compare.png)

[更换头像后的侧栏、标题与气泡](images/desktop-avatar.png) · [切换前的 Codex](images/switch-before.png) · [切换后的 Gemini](images/switch-after.png)

</details>

截图来自运行中的 Orca 隔离预览，使用示例会话、消息和任务状态。

## 选择版本

| 版本 | 功能 | 安装方式 |
| --- | --- | --- |
| 桌面 Beta 1.0.0-beta.3 | 跨工作区会话、群公告和成员、引用回复、对照托盘、分屏和小窗 | 解压 Windows x64 ZIP，运行 `Orca QQ.exe`。需要匹配的 Orca 1.4.323 原版。 |
| 市场配色 1.0.3 | QQ Dark 和 QQ Light 两套配色，沿用原版布局 | 在 Orca 插件市场安装 QQ-Theme，再在「设置 → 外观」选择主题。 |

本次 Windows x64 ZIP 实测 68.54 MiB，较 Beta 1 的 357.82 MiB 减少约 81%。启动时复用原版运行时。

桌面 ZIP 可通过[构建说明](docs/BUILD.md)在本地生成，也可在配置了对应工作流的仓库中从 Windows Beta 构建运行的 Artifacts 获取。当前项目不自动发布 GitHub Release。

## 日常使用

- 左栏可筛选未读、待处理和收藏，会话摘要显示草稿和当前动作。新会话选择智能体后，默认头像和名称随之更新。手动设置的头像和别名优先。
- 按 `Ctrl+K` 搜索会话、工作区、快捷提示词和常用操作。按住 `Alt` 悬停其他会话可预览，拖到聊天区边缘可分屏，拖出主窗口可独立显示。
- 打开右侧栏查看群公告、Git 变更和群成员。可以置顶项目约束，右键成员派活。
- 在回复下方点图钉加入对照托盘。点击托盘中的名称可将该回复放在左侧，按列复制或移除。托盘最多保留 8 条快照，每条最多 20,000 个 UTF-16 代码单元，截断处有提示。
- 双层顶栏的会话显示开关可恢复原生标签。左栏项目按钮可回到原生项目视图。
- 点击左侧头像修改头像、昵称和签名，使用外观按钮调整强调色、密度和动效。深浅色随 Orca 设置。
- 原版更新后若出现版本不匹配提示，完全退出 QQ 版，从开始菜单打开原版。卸载与缓存清理，详见[安装与恢复](docs/INSTALL.md)。

## 项目资料

[集成方式与原版扩展实测](docs/ARCHITECTURE.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)

<details>
<summary>早期布局设计稿</summary>

这些图片是独立的 HTML 设计稿。上面的实际运行截图可用于判断桌面版的界面和功能。

![深色设计稿](images/qq-theme-dark-latest.png)
![浅色设计稿](images/qq-theme-light-latest.png)

</details>
