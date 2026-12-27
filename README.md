# QQ-Theme for Orca

[English](README.en.md) · [安装与恢复](docs/INSTALL.md) · [从源码构建](docs/BUILD.md) · [版本兼容](docs/COMPATIBILITY.md)

为 Orca 提供以会话为中心的 Windows 桌面布局。左栏集中展示当前窗口的会话，双层顶栏保留 Orca 的聊天、终端和分屏操作。桌面 Beta 与原版轮流打开同一个 Orca Profile，原版程序仍独立安装。

![Windows 桌面 Beta 深色模式，显示会话侧栏、双层顶栏和原生聊天](images/desktop-dark.png)

<details>
<summary>浅色模式、独立小窗与头像同步</summary>

![浅色模式](images/desktop-light.png)
![独立小窗](images/desktop-popup.png)

[更换头像前](images/avatar-before.png) · [更换头像后](images/desktop-dark.png) · [切换前的 Codex](images/switch-before.png) · [切换后的 Gemini](images/switch-after.png)

</details>

截图来自运行中的 Orca 隔离预览，使用示例会话、消息和任务状态。

## 选择版本

| 版本 | 功能 | 安装方式 |
| --- | --- | --- |
| 桌面 Beta 1.0.0-beta.2 | 跨工作区会话、置顶和重命名、自定义头像和目录别名、双层顶栏、可调整的输入区、外观设置 | 解压 Windows x64 ZIP，运行 `Orca QQ.exe`。需要匹配的 Orca 1.4.323 原版。 |
| 市场配色 1.0.3 | QQ Dark 和 QQ Light 两套配色，沿用原版布局 | 在 Orca 插件市场安装 QQ-Theme，再在「设置 → 外观」选择主题。 |

本次 Windows x64 ZIP 实测 68.52 MiB，较 Beta 1 的 357.82 MiB 减少约 81%。启动时复用原版运行时。

桌面 ZIP 可通过[构建说明](docs/BUILD.md)在本地生成，也可在配置了对应工作流的仓库中从 Windows Beta 构建运行的 Artifacts 获取。当前项目不自动发布 GitHub Release。

## 日常使用

- 左栏可筛选未读、待处理和收藏，会话摘要显示草稿和当前动作。新会话选择智能体后，默认头像和名称随之更新。手动设置的头像和别名优先。
- 从左栏搜索会话名称、项目目录或显示别名。右键会话可执行 Orca 的置顶、重命名和关闭操作。
- 双层顶栏的会话显示开关可恢复原生标签。左栏项目按钮可回到原生项目视图。
- 点击顶部个人资料修改头像、昵称和签名，使用外观按钮调整强调色、密度和动效。深浅色随 Orca 设置。
- 原版更新后若出现版本不匹配提示，完全退出 QQ 版，从开始菜单打开原版。卸载与缓存清理，详见[安装与恢复](docs/INSTALL.md)。

## 项目资料

[集成方式与原版扩展实测](docs/ARCHITECTURE.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)

<details>
<summary>早期布局设计稿</summary>

这些图片是独立的 HTML 设计稿。上面的实际运行截图可用于判断桌面版的界面和功能。

![深色设计稿](images/qq-theme-dark-latest.png)
![浅色设计稿](images/qq-theme-light-latest.png)

</details>
