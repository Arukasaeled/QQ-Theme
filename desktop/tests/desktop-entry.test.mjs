import assert from 'node:assert/strict'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { compileFunction, createContext } from 'node:vm'
import config from '../portable-config.cjs'
import mobileWeb from '../mobile-web.cjs'

const require = createRequire(import.meta.url)
const runtime = require('../runtime-files.json')
const code = readFileSync(new URL('../index.cjs', import.meta.url), 'utf8')
const { version, commit, desktopVersion, electronVersion } = config
const release = { version, commit }

function put(file, value = '') {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, value)
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'Orca QQ 测试-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const original = join(root, '工具软件', 'Orca')
  const portable = join(root, config.appDirectory)
  const resourcesPath = join(root, 'cache', 'resources')
  const profile = join(root, 'orca')
  const manifest = join(original, config.installedManifest)
  const metadata = {
    ...release, desktopVersion, electronVersion, platform: 'win32', arch: 'x64',
    entryMode: 'portable', mobilePageVersion: require('../mobile-web-release.json').pageVersion,
    qqCommit: 'b'.repeat(40)
  }
  const pe = Buffer.alloc(70)
  pe.write('MZ')
  pe.writeUInt32LE(64, 60)
  pe.write('PE', 64)
  pe.writeUInt16LE(0x8664, 68)
  put(join(original, 'Orca.exe'), pe)
  put(manifest, JSON.stringify(release))
  for (const file of runtime.runtimeFiles) put(join(original, file))
  for (const dir of config.resourceDirs) mkdirSync(join(original, 'resources', dir), { recursive: true })
  for (const file of config.resourceFiles) put(join(original, 'resources', file))
  for (const file of config.helpers) put(join(resourcesPath, file))
  for (const file of config.nativePackages) put(join(portable, 'out', file))
  put(join(portable, config.releaseManifest), JSON.stringify(metadata))
  const mobileBundle = join(realpathSync.native(original), 'resources', mobileWeb.installedBundleRelativePath)
  const mobileFile = join(mobileBundle, 'manifest.json')
  const fixtureManifest = '{"schemaVersion":1}'
  put(mobileFile, fixtureManifest)

  // Execute the real CommonJS entry with a synthetic Electron environment. No real profile or
  // window is involved and each run gets fresh process and application state.
  function start(selected = original, overrides = {}) {
    const result = { exit: 0, profileRead: false, profileSet: false, started: false }
    const app = {
      commandLine: { hasSwitch: () => false },
      getPath(name) {
        assert.equal(name, 'appData')
        result.profileRead = true
        return root
      },
      setPath(name, path) {
        assert.equal(path, profile)
        result.profileSet = true
      },
      setAppUserModelId() {},
      exit(code) { result.exit = code }
    }
    const process = {
      platform: 'win32', arch: 'x64', versions: { electron: electronVersion }, defaultApp: true,
      execPath: join(root, config.executable), resourcesPath,
      env: { APPDATA: root, LOCALAPPDATA: root, QQ_ORCA_INSTALL_DIR: selected }, ...overrides
    }
    const entry = compileFunction(code, ['require', '__dirname', 'process'], { parsingContext: createContext() })
    entry((name) => {
      if (name === 'electron') return { app, dialog: { showErrorBox() {} } }
      if (name === './out/package.json') return release
      if (name === './portable-config.cjs') return config
      if (name === './runtime-files.json') return runtime
      if (name === './mobile-web-release.json') return require('../mobile-web-release.json')
      if (name === './mobile-web.cjs') {
        return { ...mobileWeb, assertMobileWebRelease(path, host) {
          assert.equal(host.version, release.version)
          assert.equal(host.commit, release.commit)
          assert.equal(path, mobileBundle)
          assert.equal(readFileSync(mobileFile, 'utf8'), fixtureManifest)
        } }
      }
      if (name === './package.json') return { name: config.packageName, productName: config.productName, version }
      if (name === './out/main/index.js') { result.started = true; return }
      return require(name)
    }, portable, process)
    return result
  }
  return { root, original, portable, resourcesPath, profile, manifest, start, pe, mobileBundle, mobileFile }
}

function rejected(result, exit) {
  assert.deepEqual(result, { exit, profileRead: false, profileSet: false, started: false })
}

test('an absent or relative selection never falls back to the default installation', (t) => {
  const { root, original, start, profile } = fixture(t)
  const fallback = join(root, 'Programs', 'orca')
  mkdirSync(dirname(fallback))
  symlinkSync(original, fallback, 'junction')
  for (const selected of ['', 'Programs/orca', join(root, 'installer-only')]) rejected(start(selected), 11)
  assert.equal(existsSync(profile), false)
})

test('the selected original must match platform, architecture, version and full commit before profile access', (t) => {
  const { start, manifest, original, pe, profile } = fixture(t)
  for (const override of [{ platform: 'linux' }, { arch: 'arm64' }, { versions: { electron: '45.8.1' } }]) {
    rejected(start(original, override), 10)
  }
  unlinkSync(manifest)
  rejected(start(), 12)
  put(manifest, '{invalid')
  rejected(start(), 12)
  put(manifest, JSON.stringify({ version: '1.4.323', commit }))
  rejected(start(), 13)
  put(manifest, JSON.stringify({ version, commit: commit.slice(0, -1) + (commit.endsWith('0') ? '1' : '0') }))
  rejected(start(), 13)
  put(manifest, JSON.stringify(release))
  pe.writeUInt16LE(0xaa64, 68)
  put(join(original, 'Orca.exe'), pe)
  rejected(start(), 11)
  assert.equal(existsSync(profile), false)
})

test('original, cache and bundled resources are all required before reading the profile', (t) => {
  const { start, original, portable, resourcesPath, profile } = fixture(t)
  for (const file of [
    join(original, runtime.runtimeFiles.at(-1)),
    join(original, 'resources', config.resourceFiles.at(-1)),
    join(resourcesPath, config.helpers[0]),
    join(portable, 'out', config.nativePackages[0])
  ]) {
    unlinkSync(file)
    rejected(start(), 14)
    put(file)
  }
  assert.deepEqual(start(), { exit: 15, profileRead: true, profileSet: false, started: false })
  assert.equal(existsSync(profile), false)
})

test('mixed portable build metadata is rejected before profile access', (t) => {
  const { start, portable } = fixture(t)
  const file = join(portable, config.releaseManifest)
  const original = JSON.parse(readFileSync(file))
  for (const changed of [{ entryMode: 'preview' }, { mobilePageVersion: 0 }, { qqCommit: 'unknown' }]) {
    put(file, JSON.stringify({ ...original, ...changed }))
    rejected(start(), 10)
  }
})

test('the runtime and workers follow the selected installation without modifying old junction targets', (t) => {
  const { start, original, portable, resourcesPath, root, profile, mobileBundle } = fixture(t)
  const old = join(root, 'old')
  const sentinel = join(old, 'keep')
  put(sentinel, 'old')
  symlinkSync(old, join(portable, 'node_modules'), 'junction')
  symlinkSync(old, join(resourcesPath, 'skills'), 'junction')
  put(join(profile, 'orca-profile-index.json'), '{}')
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(start(), { exit: 0, profileRead: true, profileSet: true, started: true })
    for (const name of config.resourceDirs) {
      assert.equal(realpathSync.native(join(resourcesPath, name)), realpathSync.native(join(original, 'resources', name)))
    }
    assert.equal(realpathSync.native(join(portable, 'node_modules')), realpathSync.native(join(original, 'resources/node_modules')))
    assert.equal(realpathSync.native(join(portable, mobileWeb.bundleRelativePath)), realpathSync.native(mobileBundle))
  }
  assert.equal(readFileSync(sentinel, 'utf8'), 'old')
})

test('missing or altered mobile pages and occupied link paths fail before profile access', (t) => {
  const { start, portable, mobileFile } = fixture(t)
  const original = readFileSync(mobileFile)
  unlinkSync(mobileFile)
  rejected(start(), 16)
  put(mobileFile, '{"schemaVersion":2}')
  rejected(start(), 16)
  put(mobileFile, original)
  const sentinel = join(portable, mobileWeb.bundleRelativePath, 'keep')
  put(sentinel, 'local')
  rejected(start(), 16)
  assert.equal(readFileSync(sentinel, 'utf8'), 'local')
})

test('real directories are never removed to replace a stale link', (t) => {
  const { start, portable } = fixture(t)
  const sentinel = join(portable, 'node_modules', 'keep')
  put(sentinel, 'local')
  rejected(start(), 14)
  assert.equal(readFileSync(sentinel, 'utf8'), 'local')
})

test('the launcher and Electron must agree on the directory containing the profile lock', (t) => {
  const { start, original, profile } = fixture(t)
  put(join(profile, 'orca-profile-index.json'), '{}')
  const env = { APPDATA: original, QQ_ORCA_INSTALL_DIR: original }
  assert.deepEqual(start(original, { env }), { exit: 15, profileRead: true, profileSet: false, started: false })
})

test('only a verified portable launch supplies Orca Cloud defaults and ignores development overrides', (t) => {
  const { profile, root, original, start } = fixture(t)
  const env = {
    APPDATA: root, QQ_ORCA_INSTALL_DIR: original, LANG: 'zh_CN',
    ORCA_CLOUD_API_URL: 'http://127.0.0.1:8787', ORCA_CLOUD_CLIENT_ID: 'test',
    ORCA_CLOUD_SESSION_URL: 'https://example.invalid', ORCA_CLOUD_DEV_AUTH: '1',
    ORCA_CLOUD_ALLOW_PLAINTEXT_SESSION: '1', ORCA_RELAY_URL: 'http://127.0.0.1',
    ORCA_MANAGED_POLICY_JSON: '{}', ORCA_MANAGED_POLICY_FILE: 'fixture',
    ORCA_PUSH_GATEWAY_URL: 'http://127.0.0.1'
  }
  assert.equal(start(original, { env }).exit, 15)
  assert.equal(env.ORCA_CLOUD_CLIENT_ID, 'test')
  put(join(profile, 'orca-profile-index.json'), '{}')
  assert.equal(start(original, { env }).started, true)
  assert.equal(env.LANG, 'zh_CN')
  assert.deepEqual(Object.fromEntries(Object.entries(env).filter(([name]) =>
    /^ORCA_(CLOUD|RELAY|MANAGED_POLICY|PUSH)/.test(name))), {
    ORCA_CLOUD_API_URL: 'https://login.onorca.dev', ORCA_CLOUD_CLIENT_ID: 'orca-desktop'
  })
})
