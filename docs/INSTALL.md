# 安装、启动与恢复

## 准备

- 使用 Windows x64。桌面 Beta 支持 Orca 1.4.323 的官方匹配构建 `d0ea8932dcc60124d16507afa9c7b3b31a541d27`。在当前 Windows 账户的默认位置 `%LOCALAPPDATA%\Programs\orca` 安装原版并至少启动一次。
- 完全退出正在运行的 Orca，包括托盘中可能保留的原版进程。QQ 版和原版共用 Profile。Orca 会继续执行自己的单实例和 Profile 锁检查。

## 启动与切回原版

1. 将完整的 `Orca-QQ-Theme-1.0.0-beta.1-win-x64.zip` 解压至独立目录，例如 `D:\Apps\Orca-QQ-Theme`。保留 ZIP 中的目录结构。
2. 双击 `Orca (QQ UI).cmd`。启动器会核对原版版本及提交，并打开 Orca 的 Profile 选择和会话恢复流程。
3. 如需恢复原版，完全退出 QQ 版，再运行同目录中的 `Open Original Orca.cmd`，也可以使用 Windows 开始菜单。
4. 卸载时，退出 QQ 版并删除解压目录。不要删除 `%APPDATA%\orca`、原版安装目录或自己的项目文件夹。

原版自行管理更新。版本失配时 QQ 版会拒绝启动，继续使用原版即可。升级 QQ 版时解压到新目录，确认可启动后再自行清理旧目录。

QQ 版没有安装器、后台更新器或发布签名。用可信来源提供的 ZIP，保留 Windows 安全检查。启动器默认不启用调试端口。市场配色版独立安装和卸载。

## English

1. Install and launch the official Windows x64 build of Orca 1.4.323 before using the Beta. The original app must be in `%LOCALAPPDATA%\Programs\orca` at commit `d0ea8932dcc60124d16507afa9c7b3b31a541d27`.
2. Fully quit the original Orca. Extract the complete Windows x64 ZIP to its own directory and run `Orca (QQ UI).cmd`. Orca keeps its original profile selection and single-instance locking.
3. To switch back, quit the Beta and run `Open Original Orca.cmd` or use the Start menu. You can keep using the original if its version has moved ahead of the Beta.
4. To uninstall, quit the Beta and remove only its extracted directory. Keep the original installation, projects and `%APPDATA%\orca`.

The ZIP has no installer, auto-updater or release signature. Keep Windows security checks enabled and use a ZIP from a trusted source. The launcher does not enable a debugging port.
