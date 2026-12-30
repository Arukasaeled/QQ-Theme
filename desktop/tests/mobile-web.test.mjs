import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import mobileWeb from '../mobile-web.cjs'
import config from '../portable-config.cjs'

test('fingerprint covers exact relative names and file bytes independent of creation order', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'Orca QQ mobile pages-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const asset = join(root, 'assets', 'page.br')
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'manifest.json'), 'manifest')
  writeFileSync(asset, 'content')
  const actual = mobileWeb.readBundleFingerprint(root)
  assert.equal(actual.files, 2)
  assert.equal(actual.bytes, 15)
  assert.equal(actual.sha256, '6766743182bd12a49f80fe77f568e7336608b6b357414939c789989e0fb26c65')
  writeFileSync(asset, 'corrupt')
  assert.notEqual(mobileWeb.readBundleFingerprint(root).sha256, actual.sha256)
  assert.throws(() => mobileWeb.assertMobileWebRelease(root, config), /missing or changed/)
  rmSync(asset)
  assert.equal(mobileWeb.readBundleFingerprint(root).files, 1)
  assert.throws(() => mobileWeb.assertMobileWebRelease(root, { ...config, version: '0.0.0' }), /selected Orca build/)
})

test('a directory junction cannot hide arbitrary files from the mobile page fingerprint', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'Orca QQ mobile link-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pages = join(root, 'pages')
  mkdirSync(pages)
  symlinkSync(root, join(pages, 'assets'), 'junction')
  assert.throws(() => mobileWeb.readBundleFingerprint(pages), /Unexpected mobile page file: assets/)
})
