const { app, dialog } = require('electron')
const { existsSync, mkdirSync, readFileSync, realpathSync, statSync, symlinkSync } = require('node:fs')
const { basename, isAbsolute, join } = require('node:path')

// The portable package and developer build use separate entry points and layouts.
const entry = require('./package.json')
const portable = entry.name === 'orca-qq-theme' || basename(__dirname) === 'qq-portable'
const preview = !portable && (basename(__dirname) === 'qq-preview' || process.env.ORCA_BACKGROUND_LAUNCH === '1')
if (preview) process.env.ORCA_BACKGROUND_LAUNCH = '1'
const previewRoot = join(__dirname, '..', 'preview')
const data = preview
  ? join(previewRoot, 'profile')
  : join(app.getPath('appData'), 'orca')

function checkPortable() {
  const config = require('./portable-config.cjs')
  const metadata = JSON.parse(readFileSync(join(__dirname, config.releaseManifest), 'utf8'))
  const windowsExecutable = basename(process.execPath).toLowerCase()
  if (process.platform !== 'win32' || process.arch !== 'x64' || app.isPackaged || !process.defaultApp ||
      windowsExecutable !== config.executable.toLowerCase() ||
      entry.name !== config.packageName || entry.productName !== config.productName ||
      entry.version !== config.version || metadata?.desktopVersion !== config.desktopVersion ||
      metadata?.platform !== 'win32' || metadata.arch !== 'x64' ||
      metadata.electronVersion !== config.electronVersion ||
      process.versions.electron !== config.electronVersion || !config.matchesOrca(metadata) ||
      !config.matchesOrca(require('./out/package.json'))) {
    throw new Error('QQ 便携版的程序、架构或运行时版本不匹配。请重新解压完整的 ZIP。')
  }
  const local = process.env.LOCALAPPDATA
  if (!local || !isAbsolute(local)) throw new Error('无法找到当前 Windows 账户的本地应用目录。')
  const original = config.installedRoot(local)
  const installed = join(original, config.installedManifest)
  if (!statSync(join(original, 'Orca.exe'), { throwIfNoEntry: false })?.isFile() ||
      !statSync(installed, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('找不到原版 Orca。请先在当前 Windows 账户安装并打开一次原版。')
  }
  const release = JSON.parse(readFileSync(installed, 'utf8'))
  if (!config.matchesOrca(release)) {
    throw new Error('此 QQ 便携版需要原版 Orca ' + config.version + ' 的匹配构建。请继续使用原版，直到 QQ 便携版支持当前安装。')
  }
  if (!statSync(join(data, 'orca-profile-index.json'), { throwIfNoEntry: false })?.isFile()) {
    throw new Error('当前 Windows 账户没有已初始化的 Orca Profile。请先打开原版 Orca。')
  }

  // Only the verified portable entry opts in. Do not leak this mode to child processes.
  globalThis.qqDesktopUpdates = {
    version: release.version, commit: release.commit, desktopVersion: metadata.desktopVersion,
    orca: { phase: 'unchecked' }, qq: { phase: 'unchecked' }
  }

  // Keep the original app.asar and updater out of Electron's app search path.
  const resources = realpathSync.native(join(original, 'resources'))
  for (const name of config.resourceDirs) {
    const dest = join(process.resourcesPath, name)
    if (!existsSync(dest)) symlinkSync(join(resources, name), dest, 'junction')
  }
  // Workers and the CLI resolve modules relative to the unpacked application.
  const modules = join(__dirname, 'node_modules')
  if (!existsSync(modules)) symlinkSync(join(resources, 'node_modules'), modules, 'junction')

  // Orca uses the executable path for Windows notifications in unpackaged runs.
  // Keep its own startup, profile lock and identity rules in charge after this point.
  app.setAppUserModelId(process.execPath)
  process.env.ORCA_DEV_INSTANCE_LABEL = config.productName
  process.env.ORCA_DEV_DOCK_TITLE = config.productName
  for (const name of ['ORCA_DEV_BRANCH', 'ORCA_DEV_REPO_ROOT', 'ORCA_DEV_WORKTREE_NAME']) {
    delete process.env[name]
  }
}

function checkProfile() {
  if (process.env.ORCA_E2E_USER_DATA_DIR || app.commandLine.hasSwitch('user-data-dir')) {
    throw new Error('请从 Orca (QQ UI) 入口启动，勿传入额外的用户目录。')
  }
  if (preview) {
    const home = join(previewRoot, 'home')
    mkdirSync(home, { recursive: true })
    mkdirSync(data, { recursive: true })
    process.env.HOME = process.env.USERPROFILE = home
    app.setPath('home', home)
    return
  }
  if (portable) {
    checkPortable()
    process.env.ORCA_DEV_SHOW_FIRST_RUN_EDUCATION = '1'
    return
  }
  const installed = join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'resources',
    'app.asar.unpacked', 'out', 'package.json')
  if (!existsSync(installed) || !existsSync(join(data, 'orca-profile-index.json'))) {
    throw new Error('找不到原版 Orca 的安装或配置。请先在此 Windows 账户中打开一次原版 Orca。')
  }
  const release = JSON.parse(readFileSync(installed, 'utf8'))
  const built = require('./out/package.json')
  if (release.version !== built.version || release.commit !== built.commit) {
    throw new Error('原版 Orca 已更新。请先使用原版，待 QQ 布局匹配新版后再启动。')
  }
  // Let the normal first-run flow respect the original profile’s education preferences.
  process.env.ORCA_DEV_SHOW_FIRST_RUN_EDUCATION = '1'
}

try {
  checkProfile()
} catch (error) {
  if (preview) throw error
  if (!portable) dialog.showErrorBox('Orca · QQ 布局', error.message)
  app.exit(portable ? 10 : 1)
  return
}

// Use Orca's own profile selection, single-instance lock, daemon and persistence.
delete process.env.ELECTRON_RENDERER_URL
process.env.ORCA_DEV_USER_DATA_PATH = data
app.setPath('userData', data)
app.setPath('sessionData', data)
require('./out/main/index.js')
