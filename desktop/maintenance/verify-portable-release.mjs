import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import config from '../portable-config.cjs'
import mobile from '../mobile-web-release.json' with { type: 'json' }

const metadata = {
  entryMode: 'portable', mobilePageVersion: mobile.pageVersion,
  desktopVersion: config.desktopVersion, version: config.version, commit: config.commit,
  electronVersion: config.electronVersion, platform: 'win32', arch: 'x64'
}

export async function verifyPortableRelease(directory, readEmbedded = (zip, entry) => {
  return execFileSync('tar.exe', ['-xOf', zip, entry], {
    encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024
  })
}) {
  const root = 'Orca-QQ-Theme-' + metadata.desktopVersion + '-win-x64'
  const zip = root + '.zip'
  const file = join(resolve(directory), zip)
  const external = JSON.parse(await readFile(join(directory, config.releaseManifest), 'utf8'))
  if (typeof external?.qqCommit !== 'string' || !/^[a-f0-9]{40}$/.test(external.qqCommit)) {
    throw new Error('Public manifest has no full QQ commit')
  }
  for (const [key, value] of Object.entries(metadata)) {
    if (external?.[key] !== value) throw new Error('Public manifest does not match the pinned ' + key)
  }
  if (external.zip !== zip || !/^[a-f0-9]{64}$/.test(external.sha256)) {
    throw new Error('Public manifest has an invalid ZIP name or SHA-256')
  }
  const checksum = await readFile(file + '.sha256', 'utf8')
  if (checksum.replace(/\r?\n$/, '') !== external.sha256 + '  ' + zip) {
    throw new Error('SHA-256 sidecar does not match the public manifest')
  }
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  const sha256 = hash.digest('hex')
  if (sha256 !== external.sha256) throw new Error('ZIP SHA-256 differs from the public manifest')
  const embedded = JSON.parse(await readEmbedded(file, [root, config.appDirectory, config.releaseManifest].join('/')))
  for (const [key, value] of Object.entries({ ...metadata, qqCommit: external.qqCommit })) {
    if (embedded?.[key] !== value) throw new Error('Embedded manifest does not match the pinned ' + key)
  }
  return { zip, sha256 }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node desktop/maintenance/verify-portable-release.mjs <output directory>')
    const result = await verifyPortableRelease(process.argv[2])
    console.log('Verified ' + result.zip + ' with SHA-256 ' + result.sha256)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
