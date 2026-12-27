const path = require('node:path')

const { version, commit, electronVersion, desktopVersion } = require('./versions.json')
const productName = 'Orca (QQ UI)'
const packageName = 'orca-qq-theme'
const executable = 'electron.exe'
const appDirectory = 'qq-portable'
const launcher = 'Orca QQ.exe'
const resourceDirs = [
  'node_modules', 'computer-use-windows', 'native-chat-visuals', 'onboarding',
  'orcad-template', 'plugins', 'relay', 'ripgrep', 'runtime', 'skill-data', 'skills'
]
const installedManifest = 'resources/app.asar.unpacked/out/package.json'
const releaseManifest = 'qq-desktop.json'

const installedRoot = (localAppData) => path.join(localAppData, 'Programs', 'orca')
const matchesOrca = (release) => release?.version === version && release?.commit === commit

module.exports = {
  version, commit, electronVersion, desktopVersion, productName, packageName, executable,
  appDirectory, launcher, resourceDirs, installedManifest, releaseManifest, installedRoot, matchesOrca
}
