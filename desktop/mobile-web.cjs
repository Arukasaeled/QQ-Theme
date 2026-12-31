const { createHash } = require('node:crypto')
const { lstatSync, readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')

const release = require('./mobile-web-release.json')
const bundleRelativePath = 'out/mobile-web'
const installedBundleRelativePath = 'app.asar.unpacked/' + bundleRelativePath
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

function readBundleFingerprint(root, limits = release) {
  const files = []
  let bytes = 0
  const readDirectory = (dir, prefix = '') => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix + entry.name
      const path = join(dir, entry.name)
      if (entry.isDirectory()) readDirectory(path, relative + '/')
      else if (entry.isFile() && files.length < limits.files) {
        const stat = lstatSync(path)
        bytes += stat.size
        if (!stat.isFile() || bytes > limits.bytes) throw new Error('Unexpected mobile page file: ' + relative)
        files.push([relative, sha256(readFileSync(path))])
      } else {
        throw new Error('Unexpected mobile page file: ' + relative)
      }
    }
  }
  if (!lstatSync(root).isDirectory()) throw new Error('Expected a regular mobile page directory: ' + root)
  readDirectory(root)
  files.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  return { files: files.length, bytes, sha256: sha256(JSON.stringify(files)) }
}

function assertMobileWebRelease(root, host) {
  if (host?.version !== release.version || host?.commit !== release.commit) {
    throw new Error('Mobile page fingerprint is not pinned to the selected Orca build')
  }
  const actual = readBundleFingerprint(root)
  if (actual.files !== release.files || actual.bytes !== release.bytes || actual.sha256 !== release.sha256) {
    throw new Error('Official mobile page files are missing or changed: ' + root)
  }
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
  if (manifest.desktopVersion !== release.version || manifest.pageVersion !== release.pageVersion ||
      manifest.runtimeProtocolVersion !== release.runtimeProtocolVersion ||
      manifest.minCompatibleRuntimeProtocolVersion !== release.minCompatibleRuntimeProtocolVersion) {
    throw new Error('Mobile page or protocol does not match the release metadata')
  }
}

module.exports = { assertMobileWebRelease, readBundleFingerprint, bundleRelativePath, installedBundleRelativePath }
