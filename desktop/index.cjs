const { app, dialog } = require('electron')
const {
  lstatSync, mkdirSync, readFileSync, realpathSync, statSync, symlinkSync, unlinkSync
} = require('node:fs')
const { basename, isAbsolute, join, parse, relative, sep } = require('node:path')
const { assertMobileWebRelease, bundleRelativePath, installedBundleRelativePath } = require('./mobile-web.cjs')
const mobile = require('./mobile-web-release.json')

// The portable package and developer build use separate entry points and layouts.
const entry = require('./package.json')
const portable = entry.name === 'orca-qq-theme' || basename(__dirname) === 'qq-portable'
const preview = !portable && (basename(__dirname) === 'qq-preview' || process.env.ORCA_BACKGROUND_LAUNCH === '1')
const previewRoot = join(__dirname, '..', 'preview')
let qqCommit

// Keep these exit codes in sync with launcher/src/main.rs. The launcher owns diagnostics.
function fail(exitCode, message) {
  throw Object.assign(new Error(message), { exitCode })
}

function checkInstallation(config) {
  // Never fall back to another install, even if the selected one was updated or removed.
  const selected = process.env.QQ_ORCA_INSTALL_DIR
  let original
  try {
    if (!selected || !isAbsolute(selected) || (sep === '\\' && parse(selected).root.length < 2)) throw new Error()
    original = realpathSync.native(selected)
    config.requireWindowsX64(join(original, 'Orca.exe'))
  } catch {
    fail(11, '找不到选定的 Windows x64 原版 Orca。请从启动器选择 Orca.exe。')
  }
  let release
  try {
    release = JSON.parse(readFileSync(join(original, config.installedManifest), 'utf8'))
    if (typeof release?.version !== 'string' || typeof release.commit !== 'string') throw new Error()
  } catch {
    fail(12, '选定的原版 Orca 安装清单缺失或无法读取。')
  }
  if (!config.matchesOrca(release)) {
    fail(13, '需要原版 Orca ' + config.version + ' 的匹配构建。请继续使用原版，勿降级 Profile。')
  }
  const resources = join(original, 'resources')
  try {
    for (const file of require('./runtime-files.json').runtimeFiles) {
      if (!statSync(join(original, file)).isFile()) throw new Error()
    }
    for (const dir of config.resourceDirs) {
      if (!statSync(join(resources, dir)).isDirectory()) throw new Error()
    }
    for (const file of config.resourceFiles) {
      if (!statSync(join(resources, file)).isFile()) throw new Error()
    }
  } catch {
    fail(14, '选定的原版 Orca 运行资源不完整。')
  }
  return { resources, release }
}

// A previously extracted ZIP may have been used with another matching installation.
// Only unlink the junction itself. Never remove a real directory or its contents.
function ensureJunction(source, dest) {
  const target = realpathSync.native(source)
  const link = lstatSync(dest, { throwIfNoEntry: false })
  if (link) {
    if (!link.isSymbolicLink()) throw new Error('Unexpected resource directory')
    try {
      if (!relative(realpathSync.native(dest), target)) return
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    unlinkSync(dest)
  }
  symlinkSync(target, dest, 'junction')
}

function checkMobileWeb(host, resources) {
  const dest = join(__dirname, bundleRelativePath)
  try {
    const source = portable ? join(resources, installedBundleRelativePath) : dest
    assertMobileWebRelease(source, host)
    if (portable) ensureJunction(source, dest)
  } catch (error) {
    console.error('[mobile-web]', error.message)
    fail(16, '手机页面资源缺失、损坏或无法连接。请修复同构建的原版 Orca 或重新构建 QQ。')
  }
}

function checkPortable(config, { resources }) {
  const metadata = JSON.parse(readFileSync(join(__dirname, config.releaseManifest), 'utf8'))
  if (entry.name !== config.packageName || entry.productName !== config.productName ||
      metadata?.entryMode !== 'portable' || metadata.mobilePageVersion !== mobile.pageVersion ||
      typeof metadata.qqCommit !== 'string' || !/^[a-f0-9]{40}$/.test(metadata.qqCommit) ||
      metadata?.desktopVersion !== config.desktopVersion ||
      metadata?.platform !== 'win32' || metadata.arch !== 'x64' ||
      metadata.electronVersion !== config.electronVersion || !config.matchesOrca(metadata)) {
    fail(10, 'QQ 便携版清单不匹配。请重新解压完整的 ZIP。')
  }
  qqCommit = metadata.qqCommit
  try {
    for (const file of config.helpers) {
      if (!statSync(join(process.resourcesPath, file)).isFile()) throw new Error()
    }
    for (const file of config.nativePackages) {
      if (!statSync(join(__dirname, 'out', file)).isFile()) throw new Error()
    }
    // Keep the original app.asar and updater out of Electron's app search path.
    for (const name of config.resourceDirs) {
      ensureJunction(join(resources, name), join(process.resourcesPath, name))
    }
    // Workers and the CLI resolve modules relative to the unpacked application.
    ensureJunction(join(resources, 'node_modules'), join(__dirname, 'node_modules'))
  } catch {
    fail(14, 'QQ 便携版运行资源不完整或无法连接到所选安装。')
  }

  // Orca uses the executable path for Windows notifications in unpackaged runs.
  app.setAppUserModelId(process.execPath)
  process.env.ORCA_DEV_INSTANCE_LABEL = config.productName
  process.env.ORCA_DEV_DOCK_TITLE = config.productName
  for (const name of ['ORCA_DEV_BRANCH', 'ORCA_DEV_REPO_ROOT', 'ORCA_DEV_WORKTREE_NAME']) {
    delete process.env[name]
  }
}

// The verified portable app runs unpackaged. Use Orca's public PKCE client without
// inheriting development endpoints, dev logins, plaintext storage or test policies.
function configurePortableCloud() {
  for (const name of Object.keys(process.env)) {
    if (/^ORCA_(?:CLOUD_|RELAY_URL$|PUSH_GATEWAY_URL$|MANAGED_POLICY_(?:JSON|FILE)$)/i.test(name)) {
      delete process.env[name]
    }
  }
  process.env.ORCA_CLOUD_API_URL = 'https://login.onorca.dev'
  process.env.ORCA_CLOUD_CLIENT_ID = 'orca-desktop'
}

function checkProfile() {
  if (process.env.ORCA_E2E_USER_DATA_DIR || app.commandLine.hasSwitch('user-data-dir')) {
    fail(15, '请从 Orca (QQ UI) 入口启动，勿传入额外的用户目录。')
  }
  if (preview) {
    checkMobileWeb(require('./portable-config.cjs'))
    process.env.ORCA_BACKGROUND_LAUNCH = '1'
    const data = join(previewRoot, 'profile')
    const home = join(previewRoot, 'home')
    mkdirSync(home, { recursive: true })
    mkdirSync(data, { recursive: true })
    process.env.HOME = process.env.USERPROFILE = home
    app.setPath('home', home)
    return data
  }

  const config = require('./portable-config.cjs')
  if (process.platform !== 'win32' || process.arch !== 'x64' || app.isPackaged || !process.defaultApp ||
      basename(process.execPath).toLowerCase() !== config.executable.toLowerCase() ||
      process.versions.electron !== config.electronVersion || entry.version !== config.version ||
      !config.matchesOrca(require('./out/package.json'))) {
    fail(10, 'QQ 程序、架构或运行时版本不匹配。请检查构建或重新解压完整的 ZIP。')
  }
  const installation = checkInstallation(config)
  checkMobileWeb(installation.release, installation.resources)
  if (portable) checkPortable(config, installation)

  // Do not even resolve the real profile directory until all build and resource checks pass.
  const appData = app.getPath('appData')
  const data = join(appData, 'orca')
  try {
    // The launcher inspected the lock under APPDATA. A redirected Windows known folder
    // must still resolve to that directory, never to a different user's profile.
    if (portable && (!process.env.APPDATA || !isAbsolute(process.env.APPDATA) ||
        relative(realpathSync.native(appData), realpathSync.native(process.env.APPDATA)))) throw new Error()
    if (!statSync(join(data, 'orca-profile-index.json')).isFile()) throw new Error()
  } catch {
    fail(15, '当前 Windows 账户没有可读取的 Orca Profile。请先打开原版 Orca。')
  }
  process.env.ORCA_DEV_SHOW_FIRST_RUN_EDUCATION = '1'
  return data
}

let data
try {
  data = checkProfile()
} catch (error) {
  if (preview) throw error
  if (!portable || !process.env.QQ_ORCA_INSTALL_DIR) dialog.showErrorBox('Orca · QQ 布局', error.message)
  app.exit(portable ? error.exitCode ?? 10 : 1)
  return
}

// Every QQ launch identifies its embedded build. This stays in the main process.
const qqBuild = require('./portable-config.cjs')
globalThis.qqDesktopUpdates = {
  entryMode: portable ? 'portable' : preview ? 'preview' : 'development',
  qqCommit: portable ? qqCommit : require('./qq-desktop.json').qqCommit,
  mobilePageVersion: mobile.pageVersion, mobileProtocolVersion: mobile.runtimeProtocolVersion,
  mobileMinProtocolVersion: mobile.minCompatibleRuntimeProtocolVersion,
  version: qqBuild.version, commit: qqBuild.commit, desktopVersion: qqBuild.desktopVersion,
  electronVersion: process.versions.electron, revision: 0,
  orca: { phase: 'unchecked' }, qq: { phase: 'unchecked' }
}

// Use Orca's own profile selection, single-instance lock, daemon and persistence.
if (portable) configurePortableCloud()
delete process.env.ELECTRON_RENDERER_URL
process.env.ORCA_DEV_USER_DATA_PATH = data
app.setPath('userData', data)
app.setPath('sessionData', data)
require('./out/main/index.js')
