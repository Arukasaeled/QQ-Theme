# 构建 Windows x64 Beta

需要 Windows x64、Git、Node 24、pnpm 12.18.0、Rust stable MSVC x64（含 rust-docs）、Visual Studio C++ 构建工具和 Windows SDK，及一份经过校验的官方 Orca 1.4.326 Windows x64 安装或解压资源。使用独立源码目录。构建会在其中应用补丁、复制 Overlay 并写入 `out`。

在 x64 开发者 PowerShell 中进入 QQ-Theme 仓库根目录。将下面的目录换成自己的绝对路径。`$out` 是创建的输出根目录，其父目录必须已存在。打包前，`$out\portable` 必须尚不存在。

~~~powershell
$qq = (Get-Location).Path
$source = 'D:\Build\orca-326'
$original = 'D:\Build\host' # 包含 Orca.exe 和 resources
$out = 'D:\Build\qq-beta'
git clone --branch v1.4.326 --depth 1 https://github.com/stablyai/orca.git $source
New-Item -ItemType Directory -Path $out
Set-Location $source
$env:ORCA_PNPM_GLOBAL_VIRTUAL_STORE = '0'
pnpm install --frozen-lockfile --ignore-scripts
pnpm rebuild bun
if ((& .\node_modules\bun\bin\bun.exe --version) -ne (Get-Content node_modules/bun/package.json -Raw | ConvertFrom-Json).version) {
  throw 'Check the pinned Bun executable before building'
}
node node_modules/electron/install.js
$dist = "$source/node_modules/electron/dist"
node "$qq/desktop/build.mjs" $source $original $dist $out --preview
pnpm run typecheck:node
pnpm run typecheck:web
node "$qq/desktop/package-portable.mjs" $source $original $dist "$out/portable"
~~~

上游默认在本机共用虚拟存储。首次安装前将 `ORCA_PNPM_GLOBAL_VIRTUAL_STORE` 设为 `0`，让新检出的依赖和安装脚本留在本工程。已有缓存可在安装时增加 `--offline`。若 `pnpm rebuild bun` 留下 450 字节的占位文件，先确认本工程有锁定的 `@oven/bun-windows-x64`，再执行 `node node_modules/bun/install.js` 并核对实际版本。已有同版本的独立 Electron 时可直接将 `$dist` 指向含 `electron.exe` 和 `version` 的目录，跳过下载。

若 Cargo 报找不到 `link.exe`，用 `Get-Command link.exe` 确认命中 MSVC 的 `bin\Hostx64\x64`。检查当前进程的 `LIB` 同时包含该工具集的 `lib\x64` 和 Windows SDK 的 `Lib\<版本>\um\x64`、`Lib\<版本>\ucrt\x64`。Visual Studio 登记路径可能已失效，可用实际安装目录下的 x64 开发者环境。回到 QQ-Theme 仓库运行 `cargo test --manifest-path desktop/launcher/Cargo.toml --locked --jobs 2`，确认链接和启动器测试均通过。

两个工作流均从 `desktop/versions.json` 读取上游提交。Windows 工作流还按其版本和安装包 SHA-256 校验官方安装程序。本地保留旧安装时，可将校验后的 Windows 安装包解出 `$PLUGINSDIR/app-64.7z`，再解至 $original。构建与打包都显式传入源码、原版资源、Electron dist 和输出路径，不读取个人安装。脚本核对 Orca.exe SHA-256、版本、提交、架构和 Electron。测试时还必须隔离 Electron 的 appData 和 home，单改环境变量不足以隔离 Profile。

构建命令依次生成上游工作区包、CLI、Main、Preload 和 Renderer。脚本默认限制 Rayon、Rolldown 和 Go 并发为 1，Go 内存软上限为 900 MiB。`--preview` 将开发文件放在 `$out\qq-preview`，使用同级 `preview` 创建隔离 Profile。`--renderer-only` 可以在已有同版本 Main、Preload 和 CLI 的工作树中迭代 Renderer。

构建从固定原版安装取用手机页面，通过目录摘要和上游校验器后复制到 `out/mobile-web`，启用 `--preview` 时也复制到预览目录。打包前再次校验原版和构建输出。ZIP 带手机页面校验代码及摘要，启动时连接选定原版中的页面目录。页面版本、协议和联机验收见[手机远控](MOBILE.md)。

打包脚本从 Cargo 的构建记录收集 Windows 启动器及构建依赖的许可文件，另附 Rust 标准库和 node-addon-api 声明。若使用最小 Rust 工具链，请先用 rustup component add rust-docs 补齐许可原文。打包脚本用 Cargo 锁定依赖并静态链接 C 运行库，生成 `Orca QQ.exe`。ZIP 包含编译后的 Orca 应用、QQ 入口、Electron 45.8.2 的 `default_app.asar`、许可证与少量需要校验真实路径的原生模块。启动时复用本机原版的 Electron 和其他资源。输出目录包含暂存文件、最终 ZIP 和同名 `.zip.sha256` 校验文件。Cargo 默认使用一个编译任务，可用 `CARGO_BUILD_JOBS` 调整。版本固定在 `desktop/versions.json`，升级桌面版时同步修改 `desktop/launcher/Cargo.toml` 和锁文件。

构建会把 `desktop/main` 复制到上游 `src/main/updater`，把 `desktop/src` 复制到 `src/renderer/src`。发布时保留安装包外的清单，其中包含 ZIP 文件名及摘要。

如需单独验证补丁，在固定提交的干净 Orca 源码中，按文件名顺序执行 `git apply`。重复构建时，`desktop/build.mjs` 从最后一份补丁向前检查，把每份补丁和已确认的后续补丁一起交给 `git apply --reverse --check`，再按原顺序应用缺少的补丁。06 和 07 修改了 02 的代码，单独反查 02 可能失败。反查不会改写源码。

Windows Desktop 工作流由手动触发，在临时 Windows runner 安装固定版本的原版 Orca，编译并依次检查 Node、Renderer 类型，再将 ZIP、SHA-256 校验文件和外部兼容清单 `qq-desktop.json` 上传为 CI artifact。工作流不会启动桌面版或自动发布 GitHub Release。检查工作流由 PR 或手动触发，验证补丁、市场插件清单和主题 JSON，并检查打包与入口脚本的语法。

## 定向验证

独立好友服务的依赖与密钥不放入桌面 ZIP。另见[本地服务测试和部署](../social/README.md)。

请在干净的 QQ-Theme 提交上运行完整构建和打包。只构建渲染器无法为其他提交的主进程补记来源。发布清单中的 `qqCommit` 对应完整构建提交，`commit` 对应上游 Orca。外部清单还记录原始 ZIP 的摘要。任何一次用于交付的构建都应使用新的隔离目录。

在上面的构建环境中完成覆盖层复制后，从 QQ-Theme 根目录运行以下命令。浏览器测试使用匹配上游的 Vite、Playwright 和本机 Chrome，不访问真实工作区或模型。设置可选的 `QQ_SCREEN_DIR` 可输出合成界面截图。仅测单项可在 browser.mjs 后加 `checkSettings`、`checkConversation`、`checkTranscript`、`checkSpaces`、`checkFeedback` 或 `checkComposer`。

~~~powershell
Set-Location $qq
$env:ORCA_CHECKOUT = $source
node --test desktop/tests/workspace.test.mjs desktop/tests/projection.test.mjs desktop/tests/agent-im.test.mjs desktop/tests/qq-updater-bridge.test.mjs
node desktop/tests/ui/browser.mjs
node desktop/maintenance/verify-portable-release.mjs "$out/portable"
$zip = (Get-ChildItem "$out/portable/*.zip").FullName
node desktop/tests/portable-auth-states.mjs $zip $original
~~~

便携测试在系统临时目录或指定的 `QQ_SMOKE_ROOT` 下创建独立目录，覆写仅限测试副本的 Electron 路径，检查两个本地 Profile、单实例、登录请求与移动端选项。浏览器交接在测试进程内被接收并取消，不会进行账号授权或手机配对。测试退出时检查本轮进程并移除临时副本，保留宿主和原 ZIP。

## 独立便携包评估

按 1.4.326 的运行文件、辅助程序、原生模块、清单及许可证统计，自带资源约增加 687 MiB，按逐文件 DEFLATE 估算 ZIP 增加约 298 MiB，合计约 369 MiB。这个估算不含 ZIP 目录开销。原版的 app.asar、安装器和更新器不在范围内。

Orca 和 Electron 使用 MIT 许可，需保留声明及 Chromium notices。agent-browser 采用 Apache-2.0，还需保留 axe-core 的 MPL-2.0 与第三方声明。ripgrep 自带 licenses。固定上游的 config/packaged-runtime-node-modules.cjs 包含 @anthropic-ai/claude-agent-sdk 0.3.346，其 LICENSE.md 保留所有权利并指向[使用条款](https://code.claude.com/docs/en/legal-and-compliance)，没有确认可任意转发该二进制包。Bun AOT、orcad-template 及各原生依赖的传递许可也需要复核。随包分发意味着需持续跟踪 Electron、Chromium、Bun、SDK 和原生组件的安全更新并重建。

Beta 8 继续从用户指定或自动发现的同构建目录读取资源。只有许可核对完成，并通过无原版、断网、隔离 Profile 的实测后，才适合发布自带资源版本。独立运行也需要保留 Profile 兼容检查。

## 更新预检

新版本出现时先运行 `node desktop/maintenance/upstream-preflight.mjs <报告目录>`，或使用 GitHub 的 [Orca upstream preflight](../.github/workflows/upstream-preflight.yml)。支持定时和手动检查，详见[预检与跳版规则](UPSTREAM-PREFLIGHT.md)。报告核对官方稳定版及标签提交。若与固定基线不同，比较公开插件接口、补丁文件、直接导入和运行时资源，再按顺序重放补丁。限流、断网和无法确认的摘要会保留在报告里。预检读取 GitHub 提供的 SHA-256 元数据，实际安装包字节仍由 Windows 构建流程验证。

本地候选与同名留档版本放在不同目录。建议把预检、候选 ZIP、验证日志和构建所用的 QQ-Theme 提交放在同一验证目录下。基线变更必须等候选版本的构建、类型检查、安装资源校验和隔离验收通过。

## English

On Windows x64 install Git, Node 24, pnpm 12.18.0, stable Rust for x64 MSVC, C++ Build Tools, the Windows SDK and a matching directory extracted from the verified Orca 1.4.326 Windows x64 installer. Run the PowerShell commands above from the QQ-Theme checkout. The paths are examples. The build applies the overlay and patches to a dedicated Orca checkout. It produces the workspace packages, CLI, Main, Preload and Renderer. The commands create the output root. Its parent must exist, and its `portable` child must be new when staging begins.

Stage from an x64 Developer PowerShell. Cargo builds a native launcher with a static CRT. The ZIP reuses the installed Electron 45.8.2 runtime and matching Orca resources. The `--preview` build keeps its data in a separate `preview` directory. Use `--renderer-only` after a matching full build for UI changes. The manual Windows Desktop workflow installs the pinned original Orca on a disposable Windows runner, builds the overlay, typechecks Node and Renderer sequentially, and uploads the ZIP, SHA-256 checksum and qq-desktop.json as a CI artifact. It does not launch the desktop app or automatically publish a GitHub Release. The check workflow runs on pull requests or manually and checks patch application, the Marketplace manifest and theme JSON, and the syntax of the build and entry scripts.
