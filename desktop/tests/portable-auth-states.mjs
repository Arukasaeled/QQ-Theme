import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { verifyPortableRelease } from '../maintenance/verify-portable-release.mjs'
import config from '../portable-config.cjs'
import mobile from '../mobile-web-release.json' with { type: 'json' }

if (!process.argv[2]) throw Error('Usage: node desktop/tests/portable-auth-states.mjs <candidate.zip> [orca-folder]')
const zip = path.resolve(process.argv[2])
const directory = path.dirname(zip)
const release = await verifyPortableRelease(directory)
assert.equal(path.basename(zip), release.zip)
const metadata = JSON.parse(fs.readFileSync(path.join(directory, config.releaseManifest), 'utf8'))
const name = path.basename(zip, '.zip')
const host = path.resolve(process.argv[3] ?? path.join(import.meta.dirname, '../../../Local/Build/host'))
const originalExe = path.join(host, 'Orca.exe')
const scratch = fs.realpathSync.native(path.resolve(process.env.QQ_SMOKE_ROOT ?? tmpdir()))
const work = fs.mkdtempSync(path.join(scratch, 'smoke-'))
const childPids = new Set()
try {
  await exercisePortable()
} finally {
  await disposeFixture()
}

// The host and its resource junction targets are outside this directory. Never follow them.
async function disposeFixture() {
  assert.equal(path.dirname(fs.realpathSync.native(work)), scratch)
  assert.match(path.basename(work), /^smoke-[a-zA-Z0-9]{6}$/)
  const owned = () => {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      "$root = $env:QQ_FIXTURE_PATH + [IO.Path]::DirectorySeparatorChar",
      'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,ExecutablePath,Name |',
      'Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) } |',
      'ForEach-Object { Write-Output ([string]$_.ProcessId + " " + [string]$_.ParentProcessId + " " + $_.Name) }'
    ].join('\n')
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, QQ_FIXTURE_PATH: work }, encoding: 'utf8', windowsHide: true, timeout: 12000
    }).trim().split(/\r?\n/).filter(Boolean).map((row) => {
      const [pid, parent, ...name] = row.split(' ')
      return [Number(pid), Number(parent), name.join(' ')]
    })
  }
  let remaining = owned()
  if (remaining.length) {
    await delay(1500)
    remaining = owned()
  }
  if (remaining.length) {
    console.error('Fixture did not exit normally (pid, parent, executable)', remaining)
    for (const [pid] of remaining) {
      if (pid > 0 && owned().some(([id]) => id === pid)) process.kill(pid)
    }
    await delay(500)
    assert.deepEqual(owned(), [], 'Fixture processes still running, retaining directory')
    process.exitCode = 1
  }
  console.log('PASS no running test executables, direct children', [...childPids].join(', '))
  // Windows junctions are links, including a potential self-link. Only unlink the link itself.
  function removeEntry(file) {
    const info = fs.lstatSync(file)
    if (!info.isDirectory() || info.isSymbolicLink()) return fs.unlinkSync(file)
    for (const child of fs.readdirSync(file)) removeEntry(path.join(file, child))
    fs.rmdirSync(file)
  }
  removeEntry(work)
  assert.equal(fs.existsSync(work), false)
  console.log('PASS removed isolated test directory', path.basename(work))
}

async function exercisePortable() {
const roaming = path.join(work, 'roaming'), home = path.join(work, 'home'), local = path.join(work, 'local')
const root = path.join(work, name), appRoot = path.join(root, 'qq-portable')
const data = path.join(roaming, 'orca'), indexFile = path.join(data, 'orca-profile-index.json')
const launcher = path.join(root, 'Orca QQ.exe')
const logFile = path.join(work, 'status.log'), releaseFile = path.join(work, 'finish')
const readLog = () => fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : ''
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(ORCA_|QQ_|ELECTRON_|NODE_OPTIONS$|NODE_PATH$|CODEX_HOME$|CLAUDE_CONFIG_DIR$|.*(?:TOKEN|API_KEY|SECRET|PASSWORD)$)/i.test(key)
))
Object.assign(env, { APPDATA: roaming, LOCALAPPDATA: local, USERPROFILE: home, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), ORCA_BACKGROUND_LAUNCH: '1', ORCA_TELEMETRY_DISABLED: '1' })
for (const p of [data, home, local]) fs.mkdirSync(p, { recursive: true })
console.log('Fixture', work)
console.log('ZIP', zip)
console.log('Verified SHA256', release.sha256, 'QQ commit', metadata.qqCommit)
execFileSync('tar.exe', ['-xf', zip, '-C', work], { windowsHide: true })
function run(exe, args, options = {}) {
  const result = spawnSync(exe, args, { cwd: root, windowsHide: true, timeout: 40000, encoding: 'utf8', env, ...options })
  if (result.pid) childPids.add(result.pid)
  if (result.error) throw result.error
  return result
}
const manifestRel = 'resources/app.asar.unpacked/out/package.json'
const wrong = path.join(work, 'mismatched-host')
const installedMeta = JSON.parse(fs.readFileSync(path.join(host, manifestRel), 'utf8'))
fs.mkdirSync(path.dirname(path.join(wrong, manifestRel)), { recursive: true })
fs.copyFileSync(originalExe, path.join(wrong, 'Orca.exe'))
fs.writeFileSync(path.join(wrong, manifestRel), JSON.stringify({ ...installedMeta, commit: '0'.repeat(40) }))
const diagnostic = () => fs.readFileSync(path.join(local, 'OrcaQQ/launcher.log'), 'utf8')
assert.equal(run(launcher, ['--diagnose', '--orca', originalExe]).status, 0)
assert.equal(run(launcher, ['--diagnose', '--orca', path.join(work, 'missing.exe')]).status, 1)
assert.equal(run(launcher, ['--diagnose', '--orca', path.join(wrong, 'Orca.exe')]).status, 1)
assert.match(diagnostic(), /版本|提交|构建/)
fs.writeFileSync(path.join(wrong, manifestRel), JSON.stringify(installedMeta))
fs.writeFileSync(path.join(wrong, 'resources/app.asar'), 'fixture')
const missingPage = path.join(wrong, 'resources/app.asar.unpacked/out/mobile-web/manifest.json')
assert.equal(run(launcher, ['--diagnose', '--orca', path.join(wrong, 'Orca.exe')]).status, 1)
assert.match(diagnostic(), /手机页面清单缺失/)
fs.mkdirSync(path.dirname(missingPage))
fs.writeFileSync(missingPage, JSON.stringify({ ...mobile, desktopVersion: config.version, pageVersion: -1 }))
assert.equal(run(launcher, ['--diagnose', '--orca', path.join(wrong, 'Orca.exe')]).status, 1)
assert.match(diagnostic(), /手机页面或协议版本不匹配/)
fs.writeFileSync(path.join(wrong, manifestRel), JSON.stringify({ ...installedMeta, commit: '0'.repeat(40) }))
assert.equal(fs.existsSync(indexFile), false)
console.log('PASS launcher diagnostics, missing executable, wrong commit, missing page, wrong page before Profile')

const index = { schemaVersion: 1, activeProfileId: 'local-default', profiles: ['local-default', 'local-qa-b'].map((id, i) => ({
  id, name: 'Fixture ' + (i + 1), avatar: { kind: 'initials', initials: 'F', color: 'neutral' }, kind: 'local',
  createdAt: 1760000000000, updatedAt: 1760000000000, lastOpenedAt: 1760000000000
})) }
const writeIndex = () => fs.writeFileSync(indexFile, JSON.stringify(index))
writeIndex()
const entry = path.join(appRoot, 'index.cjs')
fs.renameSync(entry, path.join(appRoot, 'original.cjs'))
fs.writeFileSync(entry, `
const { app, BrowserWindow, ipcMain, shell } = require('electron')
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const fixture = ${JSON.stringify({ work, host, data, roaming, home, local, logFile, releaseFile, wrong, metadata, mobile })}
const log = (line) => fs.appendFileSync(fixture.logFile, line + '\\n')
assert.equal(path.resolve(__dirname, '../..'), fixture.work)
assert.equal(process.env.APPDATA, fixture.roaming)
assert.equal(process.env.LOCALAPPDATA, fixture.local)
assert.equal(process.env.USERPROFILE, fixture.home)
assert.ok([fixture.host, fixture.wrong].includes(process.env.QQ_ORCA_INSTALL_DIR))
app.setPath('appData', fixture.roaming)
app.setPath('home', fixture.home)
log('START ' + process.env.QQ_SMOKE_RUN + ' pid=' + process.pid + ' parent=' + process.ppid)
let requestedLogin = false
// Observe the native browser hand-off without opening a real browser or recording the URL.
shell.openExternal = async (url) => {
  const target = new URL(url)
  const params = target.searchParams
  if (target.origin !== 'https://login.onorca.dev' || target.pathname !== '/v1/desktop/auth/authorize' ||
      params.get('client_id') !== 'orca-desktop' || params.get('response_type') !== 'code' ||
      params.get('code_challenge_method') !== 'S256' || !params.has('code_challenge') ||
      !params.has('nonce') || !params.has('state')) throw Error('unexpected browser request')
  const callback = new URL(params.get('redirect_uri'))
  if (callback.protocol !== 'http:' || callback.hostname !== '127.0.0.1' || !callback.port ||
      callback.pathname !== '/auth/callback') throw Error('unexpected callback origin')
  requestedLogin = true
}
process.env.ORCA_BACKGROUND_LAUNCH = '1'
app.setAsDefaultProtocolClient = () => { log('FAIL attempted protocol registration'); throw Error('protocol registration prohibited in smoke') }
let relaunchRequested = false
// The isolated harness owns the next process and enforces Known Folder overrides again.
app.relaunch = () => { relaunchRequested = true }
let notificationId
const setAppUserModelId = app.setAppUserModelId.bind(app)
app.setAppUserModelId = (value) => { notificationId = value; return setAppUserModelId(value) }
let tested = false
let fixtureAuth
// Plain quit keeps detached terminals available for a later launch. Only in this
// disposable app, notify Orca's dev-parent handler to close the isolated daemon too.
function finishFixture() {
  assert.equal(app.getPath('userData'), fixture.data)
  if (!process.emit('SIGTERM')) app.quit()
}
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (key, callback) => {
  if (key === 'orcaProfiles:authStatus') return handle(key, (event, ...args) => {
    if (!fixtureAuth) return callback(event, ...args)
    if (fixtureAuth === 'error') throw Error('isolated fixture read failed')
    return fixtureAuth
  })
  if (/^mobile:(?:getPairingQR|getRuntimePairingUrl)$/i.test(key)) return handle(key, () => ({ available: false }))
  if (key === 'mobile:listDevices') return handle(key, () => ({ devices: [] }))
  if (key === 'mobile:getWindowsFirewallStatus') return handle(key, () => ({ supported: false }))
  if (key === 'mobile:repairWindowsFirewall') return handle(key, () => { throw Error('not part of smoke') })
  return handle(key, callback)
}
// Verify the actual renderer through its preload. Each app uses the same isolated fixture across restarts.
async function verify() {
  if (tested) return
  const win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))
  if (!win || win.webContents.isLoading()) return
  const wc = win.webContents
  const ready = await wc.executeJavaScript(\"Boolean(window.api?.orcaProfiles && document.body)\").catch(() => false)
  if (!ready || tested) return
  tested = true
  assert.equal(win.isVisible(), false)
  assert.equal(app.isPackaged, false)
  assert.equal(app.getPath('appData'), fixture.roaming)
  assert.equal(app.getPath('userData'), fixture.data)
  assert.equal(app.getPath('sessionData'), fixture.data)
  assert.equal(process.versions.electron, fixture.metadata.electronVersion)
  assert.equal(notificationId, process.execPath)
  const run = process.env.QQ_SMOKE_RUN
  async function switchProfile(profileId) {
    const result = await wc.executeJavaScript('window.api.orcaProfiles.switchProfile({profileId:' + JSON.stringify(profileId) + '}).catch(error => ({ error: String(error) }))');
    assert.equal(result.status, 'relaunching')
    assert(relaunchRequested)
    log('PASS native profile switch IPC requested relaunch to ' + profileId)
  }
  if (run === 'switch') { await switchProfile('local-qa-b'); return }
  if (run === 'a') {
    const card = 'document.querySelector(".qq-profile-popover section")'
    const trigger = 'document.querySelector(".qq-profile-trigger")'
    const gate = 'document.querySelector(' + JSON.stringify('[data-testid="managed-signin-gate"]') + ')'
    async function waitFor(label, expression) {
      for (let i = 0; i < 100; i++) {
        if (await wc.executeJavaScript('Boolean(' + expression + ')')) return
        await new Promise(resolve => setTimeout(resolve, 65))
      }
      const observed = await wc.executeJavaScript('JSON.stringify({ card: ' + card + '?.innerText, trigger: !!' + trigger + ', gate: ' + gate + '?.innerText })')
      throw Error(label + '; observed ' + observed)
    }
    async function expectCard(expected) {
      await waitFor(expected, card + '?.innerText.includes(' + JSON.stringify(expected) + ')')
    }
    async function openCard() {
      await waitFor('Profile card trigger did not mount', trigger)
      await wc.executeJavaScript('if (!' + card + ') ' + trigger + '.click()')
    }
    const setAuth = (value) => {
      fixtureAuth = value
      wc.send('orcaProfiles:authStatusChanged')
    }
    await openCard()
    await expectCard('未登录')
    const base = { activeProfileId: 'local-default', configured: true, persistence: 'none' }
    const managedGate = { managed: true, blocked: true, reason: 'org-mismatch', offlineGraceHours: 0, source: 'default' }
    for (const [value, expected] of [
      [{ ...base, configured: false, state: 'unconfigured' }, '当前构建未配置'],
      [{ ...base, state: 'connected', managedGate: { ...managedGate, blocked: false, reason: undefined } }, '已连接'],
      [{ ...base, state: 'reconnect-required' }, '需重新登录'],
      ['error', '状态暂不可用'],
      [null, '未登录']
    ]) {
      setAuth(value)
      await expectCard(expected)
      assert.equal(win.isVisible(), false)
      log('PASS synthetic auth presentation ' + expected)
    }
    setAuth({ ...base, state: 'connected', managedGate })
    await waitFor('Organization policy must show the native blocking dialog and unmount QQ controls',
      gate + '?.matches(' + JSON.stringify('[aria-modal="true"][aria-labelledby="managed-signin-gate-title"]') + ') && !' + card + ' && !' + trigger)
    await waitFor('Organization mismatch reason must be rendered',
      '/Organization account required|组织/.test(document.getElementById("managed-signin-gate-title")?.textContent ?? "")')
    assert.equal(win.isVisible(), false)
    log('PASS synthetic auth organization policy native gate, QQ card and trigger absent')
    setAuth(null)
    await waitFor('Organization policy gate did not clear', '!' + gate + ' && ' + trigger)
    await openCard()
    await expectCard('未登录')
    log('PASS synthetic auth organization policy recovery restored QQ controls')
    await wc.executeJavaScript(trigger + '.click()')
    await waitFor('Profile card did not close', '!' + card)
  }
  const result = await wc.executeJavaScript(\`(async () => {
    const waitFor = async (predicate) => {
      for (let i = 0; i < 100; i++) { const result = await predicate(); if (result) return result; await new Promise(r => setTimeout(r, 75)); }
      throw Error('renderer assertion timed out: ' + predicate.toString());
    };
    const list = await window.api.orcaProfiles.list();
    const auth = await window.api.orcaProfiles.authStatus();
    if (!auth.configured || auth.signInOrigin !== 'https://login.onorca.dev') throw Error('Unexpected sign-in configuration');
    const update = await window.api.updater.getStatus();
    const mode = \${JSON.stringify(run)};
    const key = 'orca-qq-profile-v1-' + list.activeProfileId;
    const settingsBefore = (await window.api.settings.get()).terminalFontSize;
    if (mode === 'again') {
      return { active: list.activeProfileId, count: list.profiles.length, auth: auth.state, update: update.qq, after: localStorage.getItem(key), settingsAfter: settingsBefore };
    }
    const trigger = () => document.querySelector('.qq-profile-trigger');
    const before = (await waitFor(trigger)).innerText;
    if (mode === 'a' || mode === 'b') {
      const newValue = JSON.stringify({ nickname: mode === 'a' ? 'Workbench Blue' : 'Workbench Green', motto: 'Fixture only', avatar: null });
      localStorage.setItem(key, newValue); window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
      await waitFor(() => trigger()?.innerText.includes(mode === 'a' ? 'Workbench Blue' : 'Workbench Green'));
      await window.api.settings.set({ terminalFontSize: mode === 'a' ? 17 : 21 });
    }
    trigger().click();
    const card = await waitFor(() => [...document.querySelectorAll('section')].find(node => node.textContent.includes('QQ 本地资料') && node.textContent.includes('未登录')));
    const paths = [...card.querySelectorAll('button')].map(b => b.textContent.trim());
    const pane = mode === 'b' ? 'mobile' : 'orca-account';
    [...card.querySelectorAll('button')].find(b => b.textContent.trim() === (mode === 'b' ? '移动端设置' : 'Orca 账号')).click();
    await waitFor(() => document.getElementById(pane)?.getBoundingClientRect().height > 0 && !document.querySelector('.qq-profile-popover'));
    const target = document.getElementById(pane);
    if (mode === 'a') {
      const button = await waitFor(() => [...target.querySelectorAll('button:enabled')].find(
        el => /Sign in to Orca|登录.*Orca|Orca.*登录/i.test(el.textContent)));
      button.click();
      await waitFor(async () => Boolean((await window.api.orcaProfiles.signInProgress())?.link));
      await window.api.orcaProfiles.cancelSignIn();
      await waitFor(async () => !(await window.api.orcaProfiles.signInProgress()));
    } else {
      const radios = () => target.querySelector('[data-qq-mobile-help]')?.parentElement.querySelector('[role=radiogroup]');
      const relay = await waitFor(() => radios()?.querySelector('[role=radio][aria-posinset="1"][aria-disabled=false]'));
      const lan = await waitFor(() => radios()?.querySelector('[role=radio][aria-posinset="2"][aria-disabled=false]'));
      lan.click();
      await waitFor(() => lan.getAttribute('aria-checked') === 'true');
      relay.click();
      await waitFor(() => relay.getAttribute('aria-checked') === 'true' && radios().querySelector('[data-testid="anywhere-sign-in-panel"] button:enabled'));
      const runtime = await window.api.runtime.getStatus();
      if (!runtime.capabilities.includes('mobileWeb.bundle.v1') ||
          runtime.protocolVersion !== update.qq.mobileProtocolVersion ||
          runtime.minCompatibleMobileVersion !== update.qq.mobileMinProtocolVersion) throw Error('mobile service not ready');
      const reply = await window.api.runtime.call({method:'mobileWeb.bundle.manifest'});
      if (!reply.ok || reply.result.manifest.pageVersion !== update.qq.mobilePageVersion ||
          !reply.result.manifest.assets.length) throw Error('mobile page unavailable');
    }
    return { active: list.activeProfileId, count: list.profiles.length, auth: auth.state, update: update.qq, before, after: localStorage.getItem(key), paths, pane, settingsBefore, settingsAfter: (await window.api.settings.get()).terminalFontSize };
  })()\`)
  assert.equal(result.active, run === 'b' ? 'local-qa-b' : 'local-default')
  assert.equal(result.count, 2)
  assert.equal(result.auth, 'local')
  for (const key of ['entryMode', 'desktopVersion', 'qqCommit', 'commit', 'version', 'electronVersion', 'mobilePageVersion']) {
    assert.equal(result.update[key], fixture.metadata[key], key)
  }
  assert.equal(result.update.mobileProtocolVersion, fixture.mobile.runtimeProtocolVersion)
  assert.equal(result.update.mobileMinProtocolVersion, fixture.mobile.minCompatibleRuntimeProtocolVersion)
  if (run === 'a') {
    assert.ok(requestedLogin)
    log('PASS enabled Sign in to Orca, PKCE browser hand-off, loopback callback URL and cancel')
  }
  if (run === 'b') log('PASS LAN, Relay selection and sign-in control, desktop mobile page RPC')
  if (run !== 'again') {
    assert.deepEqual(result.paths, ['Orca 账号', '移动端设置'])
    assert.match(result.before, /本地用户/)
  }
  assert.equal(JSON.parse(result.after).nickname, run === 'b' ? 'Workbench Green' : 'Workbench Blue')
  assert.equal(result.settingsAfter, run === 'b' ? 21 : 17)
  if (run === 'b') assert.notEqual(result.settingsBefore, 17)
  log('PASS renderer profile ' + run + ' ' + JSON.stringify({ active: result.active, auth: result.auth, entry: result.update.entryMode, visible: win.isVisible(), pane: result.pane, fontSize: result.settingsAfter, notificationId: 'electron.exe' }))
  if (run === 'a') {
    const timer = setInterval(() => { if (fs.existsSync(fixture.releaseFile)) { clearInterval(timer); finishFixture() } }, 100)
  } else if (run === 'b') await switchProfile('local-default')
  else finishFixture()
}
function abortFixture(reason) {
  clearInterval(poll)
  log('FAIL ' + reason)
  setTimeout(() => app.exit(0), 3500).unref()
  finishFixture()
}
const poll = setInterval(() => { void verify().catch(error => abortFixture(error.stack)) }, 250)
app.once('will-quit', () => clearInterval(poll))
setTimeout(() => abortFixture('timeout'), 30000).unref()
require('./original.cjs')
`)

execFileSync(process.execPath, ['--check', entry], { windowsHide: true })
const first = spawn(launcher, ['--orca', originalExe], { cwd: root, windowsHide: true, env: { ...env, QQ_SMOKE_RUN: 'a' }, stdio: 'ignore' })
if (first.pid) childPids.add(first.pid)
const firstExit = new Promise((resolve, reject) => { first.once('error', reject); first.once('exit', resolve) })
let cached
try {
  for (let i = 0; i < 330 && !/PASS renderer profile a |FAIL/.test(readLog()) && first.exitCode === null; i++) await delay(100)
  assert.match(readLog(), /PASS renderer profile a /, readLog())
  const runtime = path.join(local, 'OrcaQQ')
  cached = fs.readdirSync(runtime, { withFileTypes: true }).filter(f => f.isDirectory()).map(f => path.join(runtime, f.name, 'electron.exe')).find(f => fs.existsSync(f))
  assert.ok(cached)
  const duplicate = run(cached, [appRoot], { env: { ...env, QQ_ORCA_INSTALL_DIR: host, QQ_SMOKE_RUN: 'duplicate' } })
  assert.equal(duplicate.status, 3, duplicate.stderr)
  assert.match(duplicate.stderr, /single.instance|already running/i)
  console.log('PASS real Electron single-instance lock refused a hidden duplicate')
} finally {
  fs.writeFileSync(releaseFile, '')
  const timer = setTimeout(() => first.kill(), 10000)
  try { assert.equal(await firstExit, 0, readLog()) } finally { clearTimeout(timer) }
}

const active = () => JSON.parse(fs.readFileSync(indexFile, 'utf8')).activeProfileId
function runProfile(mode) {
  assert.equal(run(cached, [appRoot], { env: { ...env, QQ_ORCA_INSTALL_DIR: host, QQ_SMOKE_RUN: mode } }).status, 0, readLog())
}
runProfile('switch'); assert.equal(active(), 'local-qa-b', readLog())
runProfile('b'); assert.equal(active(), 'local-default', readLog())
runProfile('again')
const before = fs.readFileSync(indexFile)
assert.equal(run(cached, [appRoot], { env: { ...env, QQ_ORCA_INSTALL_DIR: wrong } }).status, 13)
assert.deepEqual(fs.readFileSync(indexFile), before)
assert.match(readLog(), /PASS renderer profile b /)
assert.match(readLog(), /PASS renderer profile again /)
assert.equal((readLog().match(/PASS synthetic auth presentation /g) ?? []).length, 5)
assert.match(readLog(), /PASS synthetic auth organization policy native gate/)
assert.match(readLog(), /PASS synthetic auth organization policy recovery/)
assert.doesNotMatch(readLog(), /FAIL/)
console.log('PASS portable entry refused mismatched commit without changing the isolated index')
console.log(readLog().trim())
}
