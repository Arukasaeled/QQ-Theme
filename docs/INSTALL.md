# 安装、启动与恢复

## 准备

- 使用 Windows x64。桌面 Beta 支持 Orca 1.4.326 的官方匹配构建 `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2`。在当前 Windows 账户的默认位置 `%LOCALAPPDATA%\Programs\orca` 安装原版并至少启动一次。
- 两个版本轮流使用，切换时请完全退出当前版本，包括托盘进程。QQ 版和原版共用 Profile。Orca 会继续执行自己的单实例和 Profile 锁检查。

## 检查和手动升级

在「设置 → 通用 → 关于与更新」、应用菜单或托盘点击「检查更新」。两行分别查询官方稳定版和 QQ 桌面包。某一行失败可以单独重试。「兼容性待确认」表示缺少有效的发布清单，先查看发布说明。未发布的本地包可能领先于公开版本。

1. 仍使用 Orca 1.4.323 时，保留 [Beta 3 及校验文件](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3)。先确认已取得匹配目标构建的 QQ 包。
2. 从托盘完全退出当前版本，备份 Profile 和重要项目。通过官方流程升级原版，先启动一次原版，确认资料正常后完全退出。
3. 将匹配的新 QQ 包解压到新目录。若版本或提交不符，启动器会在打开 Profile 前停止，可查看兼容版本、返回原版或查看诊断。不要为使用旧包降级已迁移的 Profile。

## 启动与切回原版

1. 将完整的 `Orca-QQ-Theme-1.0.0-beta.4-win-x64.zip` 解压至新的本地可写 NTFS 目录，例如 `D:\Apps\Orca-QQ-Theme-Beta4`。保留 ZIP 中的目录结构。可用 PowerShell 的 `Get-FileHash` 将 ZIP 的 SHA-256 与同名 `.sha256` 文件核对。
2. 双击 `Orca QQ.exe`。启动器核对原版版本及提交，首次启动在 `%LOCALAPPDATA%\OrcaQQ` 创建运行时缓存。重复启动会唤醒已有窗口。
   - 原版占用配置时，可选择「返回原版」「等待退出并启动 QQ 版」或取消。选择等待后，请自行退出原版。配置锁释放后启动器会自动继续。
   - 旧版 QQ 占用配置时，可等待退出或取消。请从托盘完全退出旧版。
   - 若启动失败，可查看日志或复制脱敏诊断。启动器将最近一次错误写入 `%LOCALAPPDATA%\OrcaQQ\launcher.log`。
3. 如需恢复原版，完全退出 QQ 版，从 Windows 开始菜单打开原版。
4. 卸载时，退出 QQ 版，在资源管理器中删除解压目录。也可移除上述运行时缓存。部分目录是指向原版的联接，请勿进入联接逐个删除文件。不要删除 `%APPDATA%\orca`、原版安装目录或自己的项目文件夹。

原版自行管理更新。版本失配时 QQ 版会拒绝启动，继续使用原版即可。升级 QQ 版时解压到新目录，确认可启动后再自行清理旧目录。

QQ 版没有安装器、后台更新器或发布签名。用可信来源提供的 ZIP，保留 Windows 安全检查。启动器默认不启用调试端口。市场配色版独立安装和卸载。

## English

Beta 4 requires Orca 1.4.326. Keep [Beta 3 and its checksum](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3) for 1.4.323. Check the two feeds in Settings → General, the app menu or the tray. Retry a failed row separately. An unverified manifest means compatibility is unknown. Obtain a matching QQ ZIP first, quit completely and back up the profile. Update Orca through the official channel, open it once and exit before switching. Never downgrade a migrated profile.

1. Install and launch the official Windows x64 build of Orca 1.4.326 before using the Beta. The original app must be in `%LOCALAPPDATA%\Programs\orca` at commit `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2`.
2. Optionally compare the ZIP's SHA-256 with the accompanying `.sha256` file using PowerShell's `Get-FileHash`. Extract the entire ZIP into a new writable local NTFS directory and run `Orca QQ.exe`. The launcher reuses the installed runtime and activates the existing window on subsequent launches. If Orca holds the profile lock, return to Orca, wait for it to quit, or cancel. If a previous QQ version is running, quit it from the tray to release the lock. Launch errors offer a log and a redacted diagnostic copy.
3. To switch back, quit the Beta and use the Start menu. You can keep using the original if its version has moved ahead of the Beta.
4. To uninstall, quit the Beta and remove its extracted directory in Explorer. You can also remove the cache at `%LOCALAPPDATA%\OrcaQQ`. Leave the contents of linked directories intact. Keep the original installation, projects and `%APPDATA%\orca`.

The ZIP has no installer, auto-updater or release signature. Keep Windows security checks enabled and use a ZIP from a trusted source. The launcher does not enable a debugging port.
