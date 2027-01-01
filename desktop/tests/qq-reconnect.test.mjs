import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

// Exercise the current overlay directly. Electron, official cloud authentication,
// and transport are isolated host boundaries. No real account or network is used.
const source = stripTypeScriptTypes(await readFile(new URL('../main/qq-bridge.ts', import.meta.url), 'utf8'))
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')
  + '\n;globalThis.__qqSocial = social;'
const origin = 'https://127.0.0.1:47439'
const user = '111111111111111111'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'orca-qq-reconnect-'))
  const profilePath = join(root, 'profile')
  const servicePath = join(root, 'service')
  await mkdir(profilePath)
  await mkdir(servicePath)
  const issuer = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' })
  await writeFile(join(servicePath, 'issuer.key'), issuer)
  t.after(() => rm(root, { recursive: true, force: true }))
  const calls = []
  const state = {
    profile: 'profile-a', userId: 'official-a', cloudProfileId: 'cloud-a',
    serviceUser: user, loginCount: 0, failures: {},
  }
  class ServiceFailure extends Error {
    constructor(message, status = 401) { super(message); this.status = status }
  }
  const failure = (name, status = 401) => new ServiceFailure(name, status)
  const binding = () => JSON.stringify([state.profile, state.userId, state.cloudProfileId])
  function host({ server = origin, paired = false } = {}) {
    const sockets = []
    const timers = []
    const intervals = []
    class Socket {
      static OPEN = 1
      readyState = Socket.OPEN
      handlers = new Map()
      constructor() { sockets.push(this) }
      on(name, fn) { this.handlers.set(name, fn); if (name === 'open') queueMicrotask(fn); return this }
      once(name, fn) { this.handlers.set(name, fn); return this }
      send(value) { calls.push({ action: 'socket', value }) }
      terminate() {
        if (this.readyState === 3) return
        this.readyState = 3
        this.handlers.get('close')?.()
      }
    }
    const config = { capabilitiesEndpoint: 'cap', refreshEndpoint: 'refresh', sessionEndpoint: 'session', authorizeEndpoint: 'authorize' }
    const identity = () => ({ userId: state.userId, cloudProfileId: state.cloudProfileId })
    const schedule = (collection, fn, delay) => {
      const timer = { fn, delay, active: true }
      collection.push(timer)
      return timer
    }
    const context = {
      Error, console, Date, URL, Buffer, queueMicrotask,
      process: { env: { QQ_SOCIAL_URL: server, QQ_SOCIAL_DIR: servicePath, QQ_SOCIAL_SYSTEM_CA: '1', ...(paired && { QQ_SOCIAL_MODE: 'device' }) } },
      setTimeout: (fn, delay) => schedule(timers, fn, delay),
      clearTimeout: (timer) => { if (timer) timer.active = false },
      setInterval: (fn, delay) => schedule(intervals, fn, delay),
      clearInterval: (timer) => { if (timer) timer.active = false },
      createHash, existsSync, readFileSync, writeFileSync, rmSync, readFile, writeFile, lstat, basename, join,
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true }) },
      Notification: { isSupported: () => false },
      powerMonitor: { getSystemIdleTime: () => 0 },
      appWindows: () => [],
      ensureActiveOrcaProfile: () => ({ profile: { id: state.profile } }),
      getProfileUserDataPath: () => profilePath,
      getOrcaProfileAuthStatusFromProfile: () => ({ state: 'connected', cloud: identity(), persistence: 'encrypted' }),
      getOrcaCloudAuthConfig: () => ({ configured: true, config }),
      isOrcaCloudDevAuthEnabled: () => false,
      refreshOrcaCloudCapabilities: async () => ({ cloud: identity() }),
      forceRefreshOrcaCloudSession: async () => ({ status: 'found', session: { identity: identity() } }),
      runWithFreshOrcaCloudSession: async (_config, _active, _path, fn) => ({ status: 'ok', value: await fn({}) }),
      delegation: async () => ({ ok: true }), clearDelegation: () => {},
      deviceKey: () => ({ key: issuer, device: 'test-device' }),
      issueProof: (subject, audience, _key, device, resume) => ({ subject, audience, device, resume }),
      callSocial: async (_origin, _ca, token, action, payload) => {
        calls.push({ action, payload, token })
        if (action === 'login') state.loginCount++
        if (state.pause?.action === action) {
          const gate = state.pause
          state.pause = undefined
          gate.started.resolve()
          return gate.result.promise
        }
        const configured = state.failures[action]
        const error = Array.isArray(configured) ? configured.shift() : configured
        if (error) throw error
        if (action === 'login') return { token: `token-${state.loginCount}`, user: state.serviceUser, expires: Date.now() + 120000 }
        if (action === 'state') return state.feed ?? { me: { id: state.serviceUser }, chats: [] }
        return action === 'erase' ? { erased: true } : { accepted: true }
      },
      ServiceFailure, WebSocket: Socket,
    }
    runInNewContext(source, context, { filename: 'qq-bridge.ts' })
    return {
      social: context.__qqSocial, sockets, timers, intervals,
      preference: () => join(profilePath, 'qq-resume-' + createHash('sha256').update(JSON.stringify([server, paired, binding()])).digest('hex')),
      runTimer() {
        const timer = timers.find((entry) => entry.active)
        assert.ok(timer, 'reconnect must be scheduled')
        timer.active = false
        timer.fn()
        return timer.delay
      },
    }
  }
  function hold(action) {
    const result = Promise.withResolvers()
    const started = Promise.withResolvers()
    state.pause = { action, result, started }
    return { started: started.promise, resolve: result.resolve, reject: result.reject }
  }
  return { state, calls, host, failure, hold, count: (action) => calls.filter((call) => call.action === action).length }
}

test('active connect logs in once and remember stores only the service identity', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  const connected = await h.social('connect')
  assert.equal(connected.ok, true)
  assert.equal(connected.live, true)
  assert.equal(connected.value.remember, false)
  assert.equal(f.count('login'), 1)
  assert.equal(f.count('state'), 1)
  const remembered = await h.social('remember', { as: user, payload: true })
  assert.equal(remembered.value, true)
  assert.equal(readFileSync(h.preference(), 'utf8'), user)
  assert.equal((await h.social('remember', { as: user, payload: false })).value, false)
  assert.equal(existsSync(h.preference()), false)
})

test('restart resume authenticates for the exact remembered identity', async (t) => {
  const f = await fixture(t)
  const first = f.host()
  await first.social('connect')
  await first.social('remember', { as: user, payload: true })
  const restarted = f.host()
  assert.equal((await restarted.social('resume')).ok, true)
  assert.equal(f.count('login'), 2)
  const proofs = f.calls.filter((call) => call.action === 'login').map((call) => call.payload.proof)
  assert.equal(proofs[0].resume, undefined)
  assert.equal(proofs[1].resume, user)
  assert.equal((await restarted.social('state')).value.remember, true)
})

test('legacy preferences and other origins or trust modes cannot silently reconnect', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  writeFileSync(h.preference(), 'true')
  assert.equal((await h.social('resume')).error, 'inactive')
  assert.equal(f.count('login'), 0)
  writeFileSync(h.preference(), user)
  assert.equal((await f.host({ server: 'https://127.0.0.1:47440' }).social('resume')).error, 'inactive')
  assert.equal((await f.host({ paired: true }).social('resume')).error, 'inactive')
  assert.equal(f.count('login'), 0)
})

test('profile and official account switches stop the old session without reuse', async (t) => {
  for (const field of ['profile', 'userId', 'cloudProfileId']) {
    await t.test(field, async (t) => {
      const f = await fixture(t)
      const h = f.host()
      await h.social('connect')
      await h.social('remember', { as: user, payload: true })
      const oldPreference = h.preference()
      f.state[field] += '-other'
      assert.equal((await h.social('resume')).error, 'inactive')
      assert.equal(f.count('login'), 1)
      assert.equal(f.count('logout'), 1)
      assert.equal(h.sockets[0].readyState, 3)
      assert.equal(existsSync(oldPreference), true)
      assert.equal(existsSync(h.preference()), false)
      assert.equal((await h.social('connect')).ok, true)
      assert.equal(f.count('login'), 2)
    })
  }
})

test('explicit disconnect clears the opt-in and prevents automatic resume', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  await h.social('connect')
  await h.social('remember', { as: user, payload: true })
  assert.equal((await h.social('disconnect')).ok, true)
  assert.equal(existsSync(h.preference()), false)
  assert.equal((await h.social('resume')).error, 'inactive')
  assert.equal(f.count('login'), 1)
  assert.equal(h.intervals.every((entry) => !entry.active), true)
})

test('erasure clears opt-in and cannot silently create another identity', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  await h.social('connect')
  await h.social('remember', { as: user, payload: true })
  assert.equal((await h.social('erase', { as: user, payload: { confirm: user } })).ok, true)
  assert.equal(existsSync(h.preference()), false)
  f.state.serviceUser = '222222222222222222'
  assert.equal((await h.social('resume')).error, 'inactive')
  assert.equal((await f.host().social('resume')).error, 'inactive')
  assert.equal(f.count('login'), 1)
  assert.equal(f.count('erase'), 1)
})

test('revoked identities and devices clear reconnect preferences', async (t) => {
  for (const reason of ['identity_changed', 'unpaired']) {
    await t.test(reason, async (t) => {
      const f = await fixture(t)
      const h = f.host()
      await h.social('connect')
      await h.social('remember', { as: user, payload: true })
      f.state.failures.message = f.failure(reason)
      assert.equal((await h.social('message', { as: user, payload: 'one write' })).error, reason)
      assert.equal(existsSync(h.preference()), false)
      assert.equal((await h.social('resume')).error, 'inactive')
      assert.equal(f.count('login'), 1)
      assert.equal(f.count('message'), 1)
    })
  }
})

test('another window cannot refresh, reauthenticate or write during erasure', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  await h.social('connect')
  await h.social('remember', { as: user, payload: true })
  const before = f.hold('state')
  const stale = h.social('state')
  await before.started
  const gate = f.hold('erase')
  const deletion = h.social('erase', { as: user, payload: { confirm: user } })
  await gate.started
  try {
    for (const action of ['connect', 'resume', 'state', 'erase', 'message', 'remember', 'tasklocal']) {
      assert.equal((await h.social(action, { as: user, payload: true })).error, 'erasing')
    }
    before.reject(f.failure('sign_in'))
    assert.equal((await stale).error, 'erasing')
    assert.equal(f.count('erase'), 1)
    assert.equal(f.count('login'), 1)
    assert.equal(f.count('message'), 0)
    assert.equal(f.count('state'), 2)
  } finally {
    before.resolve({ me: { id: user } })
    gate.resolve({ erased: true })
  }
  assert.equal((await deletion).ok, true)
  assert.equal((await h.social('resume')).error, 'inactive')
})

test('denied erasure releases the guard and keeps the active connection', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  await h.social('connect')
  f.state.failures.erase = f.failure('write_in_progress', 409)
  assert.equal((await h.social('erase', { as: user, payload: { confirm: user } })).error, 'write_in_progress')
  assert.equal((await h.social('state')).ok, true)
  assert.equal(f.count('login'), 1)
})

test('a late response after disconnect cannot adopt or terminate the next session', async (t) => {
  for (const action of ['login', 'state', 'erase', 'message']) {
    await t.test(action, async (t) => {
      const f = await fixture(t)
      const h = f.host()
      if (action !== 'login') await h.social('connect')
      const gate = f.hold(action)
      const delayed = h.social(action === 'login' ? 'connect' : action, { as: user, payload: { confirm: user } })
      await gate.started
      await h.social('disconnect')
      if (action !== 'login') f.state.userId = 'other-account'
      f.state.serviceUser = '222222222222222222'
      assert.equal((await h.social('connect')).ok, true)
      await h.social('remember', { as: f.state.serviceUser, payload: true })
      if (action === 'erase') gate.resolve({ erased: true })
      else gate.reject(f.failure(action === 'message' ? 'unpaired' : 'identity_changed'))
      assert.ok((await delayed).error)
      assert.equal((await h.social('disconnect', { as: user })).error, 'identity')
      assert.equal((await h.social('state')).value.me.id, f.state.serviceUser)
      assert.equal(readFileSync(h.preference(), 'utf8'), f.state.serviceUser)
      assert.equal(f.count('login'), 2)
      assert.equal(h.sockets.at(-1).readyState, 1)
    })
  }
})

test('state for another identity or without a principal is not exposed', async (t) => {
  for (const feed of [{ chats: [] }, { me: { id: '222222222222222222' }, chats: [] }]) {
    const f = await fixture(t)
    const h = f.host()
    f.state.feed = feed
    const reply = await h.social('connect')
    assert.equal(reply.error, 'protocol')
    assert.equal(reply.value, undefined)
    assert.equal(h.sockets[0].readyState, 3)
    assert.equal((await h.social('state')).error, 'inactive')
  }
})

test('resume rejects a service identity mismatch instead of adopting it', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  writeFileSync(h.preference(), user)
  f.state.serviceUser = '222222222222222222'
  assert.equal((await h.social('resume')).error, 'protocol')
  assert.equal(f.count('login'), 1)
  assert.equal(f.count('state'), 0)
  assert.equal(h.sockets.length, 0)
})

test('service restart reauthenticates and retries state at most once', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  await h.social('connect')
  f.state.failures.state = [f.failure('sign_in'), undefined]
  assert.equal((await h.social('state')).ok, true)
  assert.equal(f.count('login'), 2)
  assert.equal(f.count('state'), 3)
  const lastProof = f.calls.filter((call) => call.action === 'login').at(-1).payload.proof
  assert.equal(lastProof.resume, user)
  f.state.failures.state = f.failure('sign_in')
  assert.equal((await h.social('state')).error, 'sign_in')
  assert.equal(f.count('login'), 3)
  assert.equal(f.count('state'), 5)
})

test('transport close schedules one bounded reconnect without another login', async (t) => {
  const f = await fixture(t)
  const h = f.host()
  await h.social('connect')
  h.sockets[0].terminate()
  const delay = h.runTimer()
  assert.ok(delay >= 1000 && delay < 1450)
  assert.equal(h.sockets.length, 2)
  assert.equal(f.count('login'), 1)
  assert.equal(f.count('state'), 1)
})

test('ambiguous writes and rejected writes are each sent once without replay', async (t) => {
  for (const serviceError of [false, true]) {
    await t.test(serviceError ? 'sign_in' : 'transport failure', async (t) => {
      const f = await fixture(t)
      const h = f.host()
      await h.social('connect')
      f.state.failures.message = serviceError ? f.failure('sign_in') : new Error('socket reset')
      assert.equal((await h.social('message', { as: user, payload: 'write once' })).error, serviceError ? 'sign_in' : 'unknown')
      assert.equal(f.count('message'), 1)
      assert.equal(f.count('login'), 1)
    })
  }
})
