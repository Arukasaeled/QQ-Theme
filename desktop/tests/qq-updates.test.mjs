import assert from 'node:assert/strict'
import test from 'node:test'
import { checkQQUpdates, createReleaseJsonReader } from '../main/qq-updates.ts'

const local = { version: '1.4.326', commit: 'a'.repeat(40), electronVersion: '45.8.2' }
const next = { version: '1.4.327', commit: 'b'.repeat(40), electronVersion: '45.8.3' }
const desktopVersion = '1.0.0-beta.5'
const zip = 'Orca-QQ-Theme-' + desktopVersion + '-win-x64.zip'
const sha256 = 'c'.repeat(64)

function fixture() {
  const state = { ...local, desktopVersion, entryMode: 'preview', revision: 0,
    orca: { phase: 'unchecked' }, qq: { phase: 'unchecked' } }
  const requests = []
  const statuses = []
  const run = (fetch, retry, disabled = false, isOnline) => checkQQUpdates(
    state, disabled, ({ qq }) => statuses.push(qq),
    createReleaseJsonReader({ fetch: (...args) => {
      requests.push(args[0])
      assert.equal(args[1].credentials, 'omit')
      assert.equal(args[1].cache, 'no-store')
      assert.ok(args[1].signal instanceof AbortSignal)
      return fetch(...args)
    }, isOnline }), retry
  )
  return { state, requests, statuses, run }
}

async function success(url) {
  if (url.endsWith('/releases/latest')) {
    return Response.json({ tag_name: 'v' + next.version, draft: false, prerelease: false })
  }
  if (url.endsWith('/git/ref/tags/v' + next.version)) {
    return Response.json({ object: { type: 'commit', sha: next.commit } })
  }
  if (url.endsWith(next.commit + '/package.json')) {
    return Response.json({ version: next.version, devDependencies: { electron: next.electronVersion } })
  }
  if (url.includes('/QQ-Theme/releases?')) {
    return Response.json([{
      draft: false, prerelease: true, tag_name: 'desktop-v' + desktopVersion,
      assets: [{ name: zip, state: 'uploaded', digest: 'sha256:' + sha256 },
        { name: 'qq-desktop.json', state: 'uploaded' }]
    }])
  }
  assert.ok(url.endsWith('/qq-desktop.json'), url)
  return Response.json({ ...local, desktopVersion, zip, sha256, platform: 'win32', arch: 'x64' })
}

test('checks independently, publishes start and both finishes, and deduplicates concurrent clicks', async () => {
  const { state, requests, statuses, run } = fixture()
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const pending = run(async (url) => {
    if (url.endsWith('/releases/latest')) await gate
    return success(url)
  })
  await run(() => assert.fail('A second click must not start a request'))
  while (statuses.length === 1) await new Promise((resolve) => setImmediate(resolve))
  try {
    assert.deepEqual(statuses.map(({ orca, qq }) => [orca.phase, qq.phase]), [
      ['checking', 'checking'], ['checking', 'checked']
    ])
  } finally {
    release()
    await pending
  }
  assert.deepEqual(statuses.map((status) => status.revision), [1, 2, 3])
  assert.equal(requests.length, 5)
  assert.equal(state.orca.lastSuccess.latest, next.version)
  assert.equal(state.orca.lastSuccess.electronVersion, next.electronVersion)
  assert.equal(state.qq.lastSuccess.compatible, desktopVersion)
})

for (const key of ['orca', 'qq']) {
  test(key + ' retry keeps the other row and preserves prior success until recovery', async () => {
    const { state, requests, statuses, run } = fixture()
    await run(success)
    const other = key === 'orca' ? 'qq' : 'orca'
    const otherRow = state[other]
    const previous = state[key].lastSuccess
    requests.length = 0
    await run(async () => new Response(null, { status: 503 }), key)
    assert.equal(requests.length, 1)
    assert.ok(requests[0].includes(key === 'orca' ? 'stablyai/orca' : 'Arukasaeled/QQ-Theme'))
    assert.equal(state[other], otherRow)
    assert.equal(state[key].phase, 'failed')
    assert.equal(state[key].failure, 'http')
    assert.equal(state[key].lastSuccess, previous)
    assert.equal(statuses.at(-2)[key].lastSuccess, previous)
    await run(success, key)
    assert.equal(state[other], otherRow)
    assert.equal(state[key].phase, 'checked')
    assert.ok(state[key].lastSuccess.at >= previous.at)
  })
}

const cases = [
  ['offline', () => assert.fail('Offline checks should not reach fetch'), { isOnline: () => false }],
  ['proxy', async () => new Response(null, { status: 407 })],
  ['proxy', async () => { throw new Error('net::ERR_TUNNEL_CONNECTION_FAILED') }],
  ['timeout', async () => { throw new DOMException('Test timeout', 'TimeoutError') }],
  ['rate-limit', async () => new Response(null, { status: 429 })],
  ['rate-limit', async () => new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0' } })],
  ['no-release', async () => new Response(null, { status: 404 })],
  ['invalid-response', async () => new Response('[ malformed')],
  ['network', async () => { throw new TypeError('fetch failed') }],
  ['team-disabled', () => assert.fail('Organization policy must skip fetch'), { disabled: true }]
]

for (const [code, fetch, { isOnline, disabled } = {}] of cases) {
  test('classifies ' + code + ' without overriding the unchecked QQ result', async () => {
    const { state, run } = fixture()
    await run(fetch, 'orca', disabled, isOnline)
    assert.equal(state.orca.phase, 'failed')
    assert.equal(state.orca.failure, code)
    assert.equal(state.qq.phase, 'unchecked')
  })
}

test('an empty QQ catalog yields its own no-release result with no Orca request', async () => {
  const { state, run } = fixture()
  await run(async (url) => {
    assert.ok(url.includes('/QQ-Theme/releases?'))
    return Response.json([])
  }, 'qq')
  assert.equal(state.qq.failure, 'no-release')
  assert.equal(state.orca.phase, 'unchecked')
})

test('the stable alpha.1 release is newer than its beta.9 counterpart', async () => {
  const { state, run } = fixture()
  state.desktopVersion = '1.0.0-beta.9'
  const alpha = '1.0.0-alpha.1'
  const alphaZip = 'Orca-QQ-Theme-' + alpha + '-win-x64.zip'
  await run(async (url) => {
    if (url.includes('/QQ-Theme/releases?')) return Response.json([{
      draft: false, prerelease: false, tag_name: 'desktop-v' + alpha,
      assets: [
        { name: alphaZip, state: 'uploaded', digest: 'sha256:' + sha256 },
        { name: 'qq-desktop.json', state: 'uploaded' }
      ]
    }])
    assert.ok(url.endsWith('/qq-desktop.json'), url)
    return Response.json({ ...local, desktopVersion: alpha, zip: alphaZip,
      sha256, platform: 'win32', arch: 'x64' })
  }, 'qq')
  assert.equal(state.qq.lastSuccess.latest, alpha)
  assert.equal(state.qq.lastSuccess.comparison, 1)
})
