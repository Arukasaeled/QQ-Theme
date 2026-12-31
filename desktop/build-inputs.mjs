import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import config from './portable-config.cjs'
import versions from './versions.json' with { type: 'json' }
import files from './runtime-files.json' with { type: 'json' }

// A dirty preview is useful for development, but cannot attest to a source commit.
export function desktopRevision() {
  const git = (...args) => execFileSync('git', args, {
    cwd: join(import.meta.dirname, '..'), encoding: 'utf8', windowsHide: true
  }).trim()
  if (git('status', '--porcelain', '--untracked-files=all', '--', 'desktop', 'LICENSE', 'docs/INSTALL.md')) {
    return null
  }
  return git('rev-parse', 'HEAD')
}

export async function checkHost(original) {
  const release = JSON.parse(readFileSync(join(original, config.installedManifest), 'utf8'))
  if (!config.matchesOrca(release)) {
    throw new Error('Expected Orca ' + config.version + ' at ' + config.commit)
  }
  const exe = join(original, 'Orca.exe')
  config.requireWindowsX64(exe)
  const sha = createHash('sha256')
  for await (const chunk of createReadStream(exe)) sha.update(chunk)
  if (sha.digest('hex') !== versions.executableSha256) throw new Error('Orca.exe SHA-256 mismatch')
  const resources = join(original, 'resources')
  for (const dir of config.resourceDirs) {
    if (!statSync(join(resources, dir)).isDirectory()) throw new Error('Missing directory ' + dir)
  }
  for (const path of [...config.resourceFiles.map(file => join(resources, file)),
    ...files.runtimeFiles.map(file => join(original, file))]) {
    if (!statSync(path).isFile()) throw new Error('Missing runtime file ' + path)
  }
  return resources
}

export const entryFiles = [
  'index.cjs', 'portable-config.cjs', 'versions.json', 'runtime-files.json',
  'mobile-web.cjs', 'mobile-web-release.json'
]
