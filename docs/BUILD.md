# 构建 Windows x64 Beta

需要 Windows x64、Git、Node 24、pnpm 12.18.0、Rust stable MSVC x64、Visual Studio C++ 构建工具和 Windows SDK，及位于默认用户目录的官方 Orca 1.4.326 Windows x64 安装。使用独立源码目录。构建会在其中应用补丁、复制 Overlay 并写入 `out`。

在 x64 开发者 PowerShell 中进入 QQ-Theme 仓库根目录。将下面两个目录换成自己的绝对路径。`$out` 是创建的输出根目录，其父目录必须已存在。打包前，`$out\portable` 必须尚不存在。

~~~powershell
$qq = (Get-Location).Path
$source = 'D:\Build\orca-326'
$out = 'D:\Build\qq-beta'
git clone --branch v1.4.326 --depth 1 https://github.com/stablyai/orca.git $source
New-Item -ItemType Directory -Path $out
Set-Location $source
pnpm install --frozen-lockfile --ignore-scripts
pnpm rebuild bun
node node_modules/electron/install.js
node "$qq/desktop/build.mjs" $source $out --preview
pnpm run typecheck:node
pnpm run typecheck:web
node "$qq/desktop/package-portable.mjs" $source "$source/node_modules/electron/dist" "$out/portable"
~~~

两个工作流均从 `desktop/versions.json` 读取上游提交。Windows 工作流还按其版本和安装包 SHA-256 校验官方安装程序。本地保留旧安装时，可将校验后的 Windows 安装包解出 `$PLUGINSDIR/app-64.7z`，再解至独立目录下的 `Programs/orca`。仅在本次构建及打包进程中将 `LOCALAPPDATA` 指向该独立目录。脚本仍核对版本、提交、架构和 Electron。测试时还必须隔离 Electron 的 appData 和 home，单改环境变量不足以隔离 Profile。

构建命令依次生成上游工作区包、CLI、Main、Preload 和 Renderer。脚本默认限制 Rayon、Rolldown 和 Go 并发为 1，Go 内存软上限为 900 MiB。`--preview` 将开发文件放在 `$out\qq-preview`，使用同级 `preview` 创建隔离 Profile。`--renderer-only` 可以在已有同版本 Main、Preload 和 CLI 的工作树中迭代 Renderer。

打包脚本用 Cargo 锁定依赖并静态链接 C 运行库，生成 `Orca QQ.exe`。ZIP 包含编译后的 Orca 应用、QQ 入口、Electron 45.8.2 的 `default_app.asar`、许可证与少量需要校验真实路径的原生模块。启动时复用本机原版的 Electron 和其他资源。输出目录包含暂存文件、最终 ZIP 和同名 `.zip.sha256` 校验文件。Cargo 默认使用一个编译任务，可用 `CARGO_BUILD_JOBS` 调整。版本固定在 `desktop/versions.json`，升级桌面版时同步修改 `desktop/launcher/Cargo.toml` 和锁文件。

构建会把 `desktop/main` 复制到上游 `src/main/updater`，把 `desktop/src` 复制到 `src/renderer/src`。发布时保留安装包外的清单，其中包含 ZIP 文件名及摘要。

如需单独验证补丁，在固定提交的干净 Orca 源码中，按文件名顺序执行 `git apply`。重复构建时，`desktop/build.mjs` 从最后一份补丁向前检查，把每份补丁和已确认的后续补丁一起交给 `git apply --reverse --check`，再按原顺序应用缺少的补丁。06 和 07 修改了 02 的代码，单独反查 02 可能失败。反查不会改写源码。

Windows Beta 工作流由手动触发，在临时 Windows runner 安装固定版本的原版 Orca，编译并依次检查 Node、Renderer 类型，再将 ZIP、SHA-256 校验文件和外部兼容清单 `qq-desktop.json` 上传为 CI artifact。工作流不会启动 QQ 版或发布 GitHub Release。检查工作流由 PR 或手动触发，验证补丁、市场插件清单和主题 JSON，并检查打包与入口脚本的语法。

## English

On Windows x64 install Git, Node 24, pnpm 12.18.0, stable Rust for x64 MSVC, C++ Build Tools, the Windows SDK and the official matching Orca 1.4.326 Windows x64 release. Run the PowerShell commands above from the QQ-Theme checkout. The paths are examples. The build applies the overlay and patches to a dedicated Orca checkout. It produces the workspace packages, CLI, Main, Preload and Renderer. The commands create the output root. Its parent must exist, and its `portable` child must be new when staging begins.

Stage from an x64 Developer PowerShell. Cargo builds a native launcher with a static CRT. The ZIP reuses the installed Electron 45.8.2 runtime and matching Orca resources. The `--preview` build keeps its data in a separate `preview` directory. Use `--renderer-only` after a matching full build for UI changes. The manual Windows Beta workflow installs the pinned original Orca on a disposable Windows runner, builds the overlay, typechecks Node and Renderer sequentially, and uploads the ZIP, SHA-256 checksum and qq-desktop.json as a CI artifact. It does not launch the Beta or publish a GitHub Release. The check workflow runs on pull requests or manually and checks patch application, the Marketplace manifest and theme JSON, and the syntax of the build and entry scripts.
