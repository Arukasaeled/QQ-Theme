const path = require('node:path')

const version = '1.4.323'
const commit = 'd0ea8932dcc60124d16507afa9c7b3b31a541d27'
const electronVersion = '45.8.2'
const desktopVersion = '1.0.0-beta.1'
const productName = 'Orca (QQ UI)'
const packageName = 'orca-qq-theme'
const executable = 'electron.exe'
const appDirectory = 'qq-portable'
const launcher = 'Orca (QQ UI).cmd'
const recovery = 'Open Original Orca.cmd'
const installedManifest = 'resources/app.asar.unpacked/out/package.json'
const releaseManifest = 'qq-desktop.json'

const installedRoot = (localAppData) => path.join(localAppData, 'Programs', 'orca')
const matchesOrca = (release) => release?.version === version && release?.commit === commit

module.exports = {
  version, commit, electronVersion, desktopVersion, productName, packageName, executable,
  appDirectory, launcher, recovery, installedManifest, releaseManifest, installedRoot, matchesOrca
}
