const { app, dialog } = require('electron')
const { existsSync, mkdirSync, readFileSync } = require('node:fs')
const { basename, join } = require('node:path')

const preview = basename(__dirname) === 'qq-preview' || process.env.ORCA_BACKGROUND_LAUNCH === '1'
if (preview) process.env.ORCA_BACKGROUND_LAUNCH = '1'
const previewRoot = join(__dirname, '..', 'preview')
const data = preview
  ? join(previewRoot, 'profile')
  : join(app.getPath('appData'), 'orca')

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
  dialog.showErrorBox('Orca · QQ 布局', error.message)
  app.exit(1)
  return
}

// Use Orca's own profile selection, single-instance lock, daemon and persistence.
delete process.env.ELECTRON_RENDERER_URL
process.env.ORCA_DEV_USER_DATA_PATH = data
app.setPath('userData', data)
app.setPath('sessionData', data)
require('./out/main/index.js')
