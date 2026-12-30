const { closeSync, openSync, readSync } = require('node:fs')

const { version, commit, electronVersion, desktopVersion } = require('./versions.json')
const productName = 'Orca (QQ UI)'
const packageName = 'orca-qq-theme'
const executable = 'electron.exe'
const appDirectory = 'qq-portable'
const launcher = 'Orca QQ.exe'
const { resourceDirs, helpers, nativePackages, otherPackages } = require('./runtime-files.json')
const resourceFiles = [...helpers, ...nativePackages, ...otherPackages]
const installedManifest = 'resources/app.asar.unpacked/out/package.json'
const releaseManifest = 'qq-desktop.json'

const matchesOrca = (release) => release?.version === version && release?.commit === commit

// Inspect the original without executing it. The release manifest alone has no architecture field.
function requireWindowsX64(exe) {
  const fd = openSync(exe, 'r')
  try {
    const dos = Buffer.alloc(64)
    const pe = Buffer.alloc(6)
    if (readSync(fd, dos, 0, dos.length, 0) !== dos.length || dos.toString('ascii', 0, 2) !== 'MZ' ||
        readSync(fd, pe, 0, pe.length, dos.readUInt32LE(60)) !== pe.length ||
        pe.readUInt32LE(0) !== 0x4550 || pe.readUInt16LE(4) !== 0x8664) {
      throw new Error('Expected a Windows x64 executable: ' + exe)
    }
  } finally {
    closeSync(fd)
  }
}

module.exports = {
  version, commit, electronVersion, desktopVersion, productName, packageName, executable,
  appDirectory, launcher, resourceDirs, helpers, nativePackages, resourceFiles,
  installedManifest, releaseManifest, matchesOrca, requireWindowsX64
}
