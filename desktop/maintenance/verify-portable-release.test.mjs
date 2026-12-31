import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { verifyPortableRelease } from './verify-portable-release.mjs'
import config from '../portable-config.cjs'
import mobile from '../mobile-web-release.json' with { type: 'json' }

const name = 'Orca-QQ-Theme-' + config.desktopVersion + '-win-x64'
const zip = name + '.zip'
const metadata = {
  qqCommit: 'c'.repeat(40), entryMode: 'portable', mobilePageVersion: mobile.pageVersion,
  desktopVersion: config.desktopVersion, version: config.version, commit: config.commit,
  electronVersion: config.electronVersion, platform: 'win32', arch: 'x64'
}

test('checks the archive, public manifest, sidecar, and embedded manifest', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'qq-portable-release-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const fixture = 'archive fixture'
  const sha256 = createHash('sha256').update(fixture).digest('hex')
  const zipFile = join(dir, zip)
  const sidecar = zipFile + '.sha256'
  const external = join(dir, config.releaseManifest)
  const manifest = JSON.stringify({ ...metadata, zip, sha256 })
  const embedded = (file, entry) => {
    assert.equal(file, zipFile)
    assert.equal(entry, [name, config.appDirectory, config.releaseManifest].join('/'))
    return JSON.stringify(metadata)
  }
  await writeFile(zipFile, fixture)
  await writeFile(sidecar, sha256 + '  ' + zip + '\n')
  await writeFile(external, manifest)
  assert.deepEqual(await verifyPortableRelease(dir, embedded), { zip, sha256 })
  await assert.rejects(verifyPortableRelease(dir, () => JSON.stringify({ ...metadata, qqCommit: 'a'.repeat(40) })), /Embedded manifest.*qqCommit/)
  await assert.rejects(verifyPortableRelease(dir, () => JSON.stringify({ ...metadata, mobilePageVersion: 0 })), /Embedded manifest.*mobilePageVersion/)
  await assert.rejects(verifyPortableRelease(dir, () => JSON.stringify({ ...metadata, electronVersion: '1.0.0' })), /Embedded manifest/)
  await writeFile(zipFile, 'corrupt')
  await assert.rejects(verifyPortableRelease(dir, embedded), /ZIP SHA-256/)
  await writeFile(zipFile, fixture)
  await writeFile(sidecar, sha256 + '  other.zip\n')
  await assert.rejects(verifyPortableRelease(dir, embedded), /sidecar/)
  await writeFile(external, JSON.stringify({ ...metadata, zip: '../other.zip', sha256 }))
  await assert.rejects(verifyPortableRelease(dir, embedded), /invalid ZIP name/)
})
