import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const localRoot = path.resolve(import.meta.dirname, '../../../Local')
const here = path.join(localRoot, 'QA/Agent-IM-Round1')
const name = 'Orca-QQ-Theme-1.0.0-beta.5-win-x64'
const work = fs.mkdtempSync(path.join(path.resolve(process.env.QQ_SMOKE_ROOT ?? here), 'smoke-'))
const host = path.join(localRoot, 'Build/host')
const originalExe = path.join(host, 'Orca.exe')
const roaming = path.join(work, 'roaming'), home = path.join(work, 'home'), local = path.join(work, 'local')
const root = path.join(work, name), appRoot = path.join(root, 'qq-portable')
const data = path.join(roaming, 'orca'), indexFile = path.join(data, 'orca-profile-index.json')
const launcher = path.join(root, 'Orca QQ.exe')
const logFile = path.join(work, 'status.log'), releaseFile = path.join(work, 'finish')
const readLog = () => fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : ''
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(ORCA_|QQ_|ELECTRON_|NODE_OPTIONS$|NODE_PATH$|CODEX_HOME$|CLAUDE_CONFIG_DIR$|.*(?:TOKEN|API_KEY|SECRET|PASSWORD)$)/i.test(key)
))
Object.assign(env, { APPDATA: roaming, LOCALAPPDATA: local, USERPROFILE: home, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), ORCA_BACKGROUND_LAUNCH: '1' })
for (const p of [data, home, local]) fs.mkdirSync(p, { recursive: true })
console.log('Fixture', work)
const zip = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, '../Candidate-2026-12-30/portable-final', name + '.zip')
console.log('ZIP', zip)
const digest = createHash('sha256').update(fs.readFileSync(zip)).digest('hex')
console.log('SHA256', digest)
assert.equal(digest, 'ed24ed94d4b9e698143e8c4b856850ed4287cfa210d94a1652d101242fcd258a', 'wrong candidate')
execFileSync('tar.exe', ['-xf', zip, '-C', work], { windowsHide: true })
function run(exe, args, options = {}) {
  const result = spawnSync(exe, args, { cwd: root, windowsHide: true, timeout: 40000, encoding: 'utf8', env, ...options })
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
assert.equal(fs.existsSync(indexFile), false)
console.log('PASS launcher diagnostics, missing executable, same-version wrong commit before Profile')

const index = { schemaVersion: 1, activeProfileId: 'local-default', profiles: ['local-default', 'local-qa-b'].map((id, i) => ({
  id, name: 'Fixture ' + (i + 1), avatar: { kind: 'initials', initials: 'F', color: 'neutral' }, kind: 'local',
  createdAt: 1760000000000, updatedAt: 1760000000000, lastOpenedAt: 1760000000000
})) }
const writeIndex = () => fs.writeFileSync(indexFile, JSON.stringify(index))
writeIndex()
const entry = path.join(appRoot, 'index.cjs')
fs.renameSync(entry, path.join(appRoot, 'original.cjs'))
fs.writeFileSync(entry, `
const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const fixture = ${JSON.stringify({ work, host, data, roaming, home, local, logFile, releaseFile, wrong })}
const log = (line) => fs.appendFileSync(fixture.logFile, line + '\\n')
assert.equal(path.resolve(__dirname, '../..'), fixture.work)
assert.equal(process.env.APPDATA, fixture.roaming)
assert.equal(process.env.LOCALAPPDATA, fixture.local)
assert.equal(process.env.USERPROFILE, fixture.home)
assert.ok([fixture.host, fixture.wrong].includes(process.env.QQ_ORCA_INSTALL_DIR))
app.setPath('appData', fixture.roaming)
app.setPath('home', fixture.home)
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
  assert.equal(process.versions.electron, '45.8.2')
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
    await expectCard('当前构建未配置')
    const base = { activeProfileId: 'local-default', configured: true, persistence: 'none' }
    const managedGate = { managed: true, blocked: true, reason: 'org-mismatch', offlineGraceHours: 0, source: 'default' }
    for (const [value, expected] of [
      [{ ...base, state: 'local' }, '未登录'],
      [{ ...base, state: 'connected', managedGate: { ...managedGate, blocked: false, reason: undefined } }, '已连接'],
      [{ ...base, state: 'reconnect-required' }, '需重新登录'],
      ['error', '状态暂不可用'],
      [null, '当前构建未配置']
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
    await expectCard('当前构建未配置')
    log('PASS synthetic auth organization policy recovery restored QQ controls')
    await wc.executeJavaScript(trigger + '.click()')
    await waitFor('Profile card did not close', '!' + card)
  }
  const result = await wc.executeJavaScript(\`(async () => {
    const waitFor = async (predicate) => {
      for (let i = 0; i < 100; i++) { const result = predicate(); if (result) return result; await new Promise(r => setTimeout(r, 75)); }
      throw Error('renderer assertion timed out: ' + predicate.toString());
    };
    const list = await window.api.orcaProfiles.list();
    const auth = await window.api.orcaProfiles.authStatus();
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
    const card = await waitFor(() => [...document.querySelectorAll('section')].find(node => node.textContent.includes('QQ 本地资料') && node.textContent.includes('当前构建未配置')));
    const paths = [...card.querySelectorAll('button')].map(b => b.textContent.trim());
    const pane = mode === 'b' ? 'mobile' : 'orca-account';
    [...card.querySelectorAll('button')].find(b => b.textContent.trim() === (mode === 'b' ? '移动端设置' : 'Orca 账号')).click();
    await waitFor(() => document.getElementById(pane)?.getBoundingClientRect().height > 0 && !document.querySelector('.qq-profile-popover'));
    return { active: list.activeProfileId, count: list.profiles.length, auth: auth.state, update: update.qq, before, after: localStorage.getItem(key), paths, pane, settingsBefore, settingsAfter: (await window.api.settings.get()).terminalFontSize };
  })()\`)
  assert.equal(result.active, run === 'b' ? 'local-qa-b' : 'local-default')
  assert.equal(result.count, 2)
  assert.equal(result.auth, 'unconfigured')
  assert.equal(result.update.entryMode, 'portable')
  assert.equal(result.update.desktopVersion, '1.0.0-beta.5')
  assert.equal(result.update.version, '1.4.326')
  if (run !== 'again') {
    assert.deepEqual(result.paths, ['Orca 账号', '移动端设置'])
    assert.match(result.before, /本地用户/)
  }
  assert.equal(JSON.parse(result.after).nickname, run === 'b' ? 'Workbench Green' : 'Workbench Blue')
  assert.equal(result.settingsAfter, run === 'b' ? 21 : 17)
  if (run === 'b') assert.notEqual(result.settingsBefore, 17)
  log('PASS renderer profile ' + run + ' ' + JSON.stringify({ active: result.active, auth: result.auth, entry: result.update.entryMode, visible: win.isVisible(), pane: result.pane, fontSize: result.settingsAfter, notificationId: 'electron.exe' }))
  if (run === 'a') {
    const timer = setInterval(() => { if (fs.existsSync(fixture.releaseFile)) { clearInterval(timer); app.quit() } }, 100)
  } else if (run === 'b') await switchProfile('local-default')
  else app.quit()
}
const poll = setInterval(() => { void verify().catch(error => { log('FAIL ' + error.stack); app.exit(0) }) }, 250)
app.once('will-quit', () => clearInterval(poll))
setTimeout(() => { log('FAIL timeout'); app.exit(0) }, 30000).unref()
require('./original.cjs')
`)

execFileSync(process.execPath, ['--check', entry], { windowsHide: true })
const first = spawn(launcher, ['--orca', originalExe], { cwd: root, windowsHide: true, env: { ...env, QQ_SMOKE_RUN: 'a' }, stdio: 'ignore' })
const firstExit = new Promise((resolve, reject) => { first.once('error', reject); first.once('exit', resolve) })
let cached
try {
  for (let i = 0; i < 330 && !/PASS renderer profile a |FAIL/.test(readLog()) && first.exitCode === null; i++) await delay(100)
  assert.match(readLog(), /PASS renderer profile a /)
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
