import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

// Exercise the applied overlay with synthetic windows. No personal Electron profile is needed.
const checkout = resolve(process.env.ORCA_CHECKOUT ?? 'orca-base')
const skip = !process.env.ORCA_CHECKOUT && !existsSync(checkout) && 'Set ORCA_CHECKOUT to a patched checkout'
function fromCheckout(file, symbol, imports) {
  const source = readFileSync(join(checkout, 'src', file), 'utf8')
  const code = stripTypeScriptTypes(source)
    .replace(/^import\s+(?:\{[^}]*\}|[^'"\n]+)\s+from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export /gm, '')
  return runInNewContext(code + '\n' + symbol, imports, { filename: file })
}

function snapshot(revision, phase = 'checked') {
  return { state: 'idle', qq: { revision, orca: { phase }, qq: { phase } } }
}

function windowBridge() {
  const status = { updateStatus: { state: 'idle' }, setUpdateStatus: (value) => { status.updateStatus = value } }
  let initial
  let push
  let focused = false
  const notifications = []
  const register = fromCheckout(
    'renderer/src/app-shell/ipc-events/native-app/updater-status-ipc-bridge.ts',
    'registerUpdaterStatusIpcBridge',
    {
      document: { hasFocus: () => focused },
      notifyQQUpdates: (value) => notifications.push(value.revision),
      useAppStore: { getState: () => status },
      window: { api: { updater: {
        onStatus(callback) { push = callback; return () => { push = undefined } },
        getStatus() {
          assert.equal(typeof push, 'function')
          return new Promise((resolve) => { initial = resolve })
        },
        onClearDismissal() { return () => {} }
      } } }
    }
  )
  const unsubs = []
  register(unsubs)
  return {
    initial: async (value) => { initial(value); await new Promise((resolve) => setImmediate(resolve)) },
    push: (value) => push(value), notifications, status,
    focus: (value) => { focused = value },
    close: () => unsubs.forEach((fn) => fn())
  }
}

test('late snapshot, duplicate push, and stock status cannot roll back a QQ check', { skip }, async () => {
  const view = windowBridge()
  view.focus(true)
  view.push(snapshot(1, 'checking'))
  view.focus(false)
  view.push(snapshot(2))
  await view.initial(snapshot(0, 'unchecked'))
  view.focus(true)
  view.push(snapshot(1, 'checking'))
  view.push(snapshot(2))
  view.push({ state: 'not-available' })
  assert.equal(view.status.updateStatus.qq.revision, 2)
  assert.deepEqual(view.notifications, [1, 2])
  view.close()
})

test('hidden main and focused secondary see the same update, and a reopened window reads it', { skip }, async () => {
  const main = windowBridge()
  const secondary = windowBridge()
  secondary.focus(true)
  for (const view of [main, secondary]) {
    await view.initial(snapshot(0, 'unchecked'))
    view.push(snapshot(1, 'checking'))
    view.push(snapshot(2))
    assert.equal(view.status.updateStatus.qq.revision, 2)
    view.close()
  }
  assert.deepEqual(main.notifications, [])
  assert.deepEqual(secondary.notifications, [1, 2])
  const reopened = windowBridge()
  await reopened.initial(snapshot(2))
  assert.equal(reopened.status.updateStatus.qq.revision, 2)
  assert.deepEqual(reopened.notifications, [])
  reopened.close()
  const disposed = windowBridge()
  disposed.close()
  await disposed.initial(snapshot(3))
  assert.equal(disposed.status.updateStatus.qq, undefined)
})

test('Windows tray exposes a user check only on QQ and waits for updater registration', { skip }, () => {
  let pending = true
  const context = {
    process: { platform: 'win32' }, translateMain: (_, fallback) => fallback,
    pendingUpdaterSetupRegistration: () => pending
  }
  const menu = fromCheckout('main/tray/system-tray-menu.ts', 'buildTrayMenu', context)
  let calls = 0
  const opts = { onCheckForUpdates() { calls++ } }
  const update = () => menu(opts, null).find((item) => item.id === 'updates')
  assert.equal(update(), undefined)
  context.qqDesktopUpdates = {}
  assert.equal(update().enabled, false)
  pending = false
  assert.equal(update().enabled, true)
  update().click()
  assert.equal(calls, 1)
})

test('menu service publishes only to live trusted windows and honors retry selection', { skip }, () => {
  const messages = []
  const entry = (name, trust = 'full', destroyed = false) => ({
    trust, window: {
      isDestroyed: () => destroyed,
      webContents: { isDestroyed: () => destroyed, send: (channel, value) => messages.push([name, channel, value]) }
    }
  })
  const windows = [entry('hidden'), entry('secondary'), entry('closed', 'full', true), entry('utility', 'companion')]
  const current = snapshot(0).qq
  const check = snapshot(1)
  const service = fromCheckout('main/updater/lifecycle/updater-setup.ts', 'UpdaterSetup', {
    qqDesktopUpdates: current,
    appWindows: () => windows,
    fullAppWindows: () => windows.filter((entry) => entry.trust === 'full' && !entry.window.isDestroyed()),
    createReleaseJsonReader: () => 'reader',
    checkQQUpdates(state, disabled, publish, read, retry) {
      assert.equal(state, current)
      assert.equal(disabled, false)
      assert.equal(read, 'reader')
      assert.equal(retry, 'orca')
      publish(check)
    }
  })
  const instance = { updater: { settings: { isTeamUpdatesDisabled: () => false } } }
  service.prototype.checkForUpdatesFromMenu.call(instance, { qqRetry: 'orca' })
  assert.deepEqual(messages, [['hidden', 'updater:status', check], ['secondary', 'updater:status', check]])
  service.prototype.checkForUpdates.call(instance)
  service.prototype.downloadUpdate.call(instance)
})


test('updater registration refreshes an initially disabled Windows QQ tray', { skip }, async () => {
  const source = readFileSync(join(checkout, 'src/main/tray/system-tray.ts'), 'utf8')
  const body = source.slice(source.indexOf('  setTrayMenu(opts)'),
    source.indexOf('  return tray', source.indexOf('  setTrayMenu(opts)')))
  const ready = Promise.withResolvers()
  let refreshes = 0
  runInNewContext(body, {
    process: { platform: 'win32' }, qqDesktopUpdates: {},
    opts: {}, setTrayMenu() {}, tray: { setToolTip() {} }, baseTooltip() { return '' },
    pendingUpdaterSetupRegistration: () => ready.promise,
    rebuildSystemTrayMenu() { refreshes++ }
  })
  assert.equal(refreshes, 0)
  ready.resolve()
  await ready.promise
  assert.equal(refreshes, 1)
})
