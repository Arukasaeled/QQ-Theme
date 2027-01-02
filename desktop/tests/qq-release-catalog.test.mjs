import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compareDesktopVersions, readDesktopReleases, readOrcaRelease
} from '../main/qq-release-catalog.ts'

const local = { version: '1.4.323', commit: 'a'.repeat(40), electronVersion: '45.8.1' }
const next = { version: '1.4.326', commit: 'b'.repeat(40), electronVersion: '45.8.2' }
const wrongCommit = { ...next, commit: 'c'.repeat(40) }
const hash = 'd'.repeat(64)
const name = (version) => 'Orca-QQ-Theme-' + version + '-win-x64.zip'
const release = (version, hasManifest = true, digest = 'sha256:' + hash) => ({
  tag_name: 'desktop-v' + version,
  draft: false,
  prerelease: version.includes('-'),
  assets: [
    { name: name(version), state: 'uploaded', digest },
    ...(hasManifest ? [{ name: 'qq-desktop.json', state: 'uploaded' }] : [])
  ]
})
const manifest = (version, orca = local, overrides = {}) => ({
  ...orca, desktopVersion: version, zip: name(version), platform: 'win32', arch: 'x64',
  sha256: hash, ...overrides
})
const listings = (pages, manifests) => async (url) => {
  const page = new URL(url).searchParams.get('page')
  if (page) return pages[Number(page) - 1] ?? []
  const version = /desktop-v([^/]+)\/qq-desktop.json$/.exec(url)?.[1]
  if (!manifests[version]) throw new Error('Unavailable attachment')
  return manifests[version]
}
const catalog = (read, version = '1.0.0-beta.3') =>
  readDesktopReleases(read, local, version, new AbortController().signal)

test('orders desktop versions across pages and finds separate local and official matches', async () => {
  const read = listings([
    [release('1.0.0-beta.10'), ...Array(99).fill(null)],
    [release('1.0.0-beta.3'), release('1.0.0-beta.4')]
  ], {
    '1.0.0-beta.10': manifest('1.0.0-beta.10', wrongCommit),
    '1.0.0-beta.4': manifest('1.0.0-beta.4', next),
    '1.0.0-beta.3': manifest('1.0.0-beta.3')
  })
  assert.deepEqual(await catalog(read), {
    latest: '1.0.0-beta.10', required: wrongCommit, compatible: '1.0.0-beta.3',
    builds: [
      { ...wrongCommit, desktopVersion: '1.0.0-beta.10' },
      { ...next, desktopVersion: '1.0.0-beta.4' },
      { ...local, desktopVersion: '1.0.0-beta.3' }
    ]
  })
})

test('stable excludes prereleases by both tag and release flag', async () => {
  const stable = release('1.0.0')
  const prereleases = [{ ...release('2.0.0-beta.9'), prerelease: false },
    { ...release('3.0.0'), prerelease: true }]
  const read = listings([[stable, ...prereleases]], { '1.0.0': manifest('1.0.0') })
  assert.deepEqual(await catalog(read, '1.0.0'), {
    latest: '1.0.0', required: local, compatible: '1.0.0', builds: [{ ...local, desktopVersion: '1.0.0' }]
  })
})

test('alpha is stable, pairs with beta numbering and stays ahead of its beta counterpart', async () => {
  const alpha1 = { ...release('1.0.0-alpha.1'), prerelease: false }
  const beta9 = release('1.0.0-beta.9')
  const beta10 = release('1.0.0-beta.10')
  const read = listings([[beta10, alpha1, beta9]], {
    '1.0.0-alpha.1': manifest('1.0.0-alpha.1'),
    '1.0.0-beta.9': manifest('1.0.0-beta.9', wrongCommit),
    '1.0.0-beta.10': manifest('1.0.0-beta.10', next)
  })
  const stable = await catalog(read, '1.0.0-alpha.1')
  assert.deepEqual(stable, {
    latest: '1.0.0-alpha.1', required: local, compatible: '1.0.0-alpha.1',
    builds: [{ ...local, desktopVersion: '1.0.0-alpha.1' }]
  })
  const beta = await catalog(read, '1.0.0-beta.9')
  assert.equal(beta.latest, '1.0.0-beta.10')
  assert.equal(beta.required?.version, next.version)
  assert.equal(beta.compatible, '1.0.0-alpha.1')
  assert.equal(compareDesktopVersions('1.0.0-alpha.1', '1.0.0-beta.9'), 1)
  assert.equal(compareDesktopVersions('1.0.0-beta.10', '1.0.0-alpha.1'), 1)
  assert.equal(compareDesktopVersions('1.0.0-alpha.2', '1.0.0-beta.10'), 1)
})

test('unreadable, missing, wrong-architecture and checksum-mismatched manifests stay unconfirmed', async () => {
  const read = listings([[
    release('5.0.0'), release('4.0.0', false), release('3.0.0'), release('2.0.0', true, 'sha256:wrong'), release('1.5.0', true, null),
    { ...release('7.0.0'), draft: true },
    { ...release('6.0.0'), assets: [{ name: name('6.0.0'), state: 'new' }] },
    release('1.0.0')
  ]], {
    '3.0.0': manifest('3.0.0', local, { arch: 'arm64' }),
    '2.0.0': manifest('2.0.0'),
    '1.5.0': manifest('1.5.0'),
    '1.0.0': manifest('1.0.0')
  })
  assert.deepEqual(await catalog(read, '1.0.0'), {
    latest: '5.0.0', compatible: '1.0.0', builds: [{ ...local, desktopVersion: '1.0.0' }],
    compatibilityIssues: ['unavailable-manifest', 'missing-manifest', 'invalid-manifest', 'digest-mismatch', 'missing-digest']
  })
})

test('official annotated tags resolve to the commit rather than the tag object', async () => {
  const tag = 'f'.repeat(40)
  assert.deepEqual(await readOrcaRelease(async (url) => {
    if (url.endsWith('/latest')) return { tag_name: 'v' + next.version, draft: false, prerelease: false }
    if (url.endsWith('/tags/v' + next.version)) return { object: { type: 'tag', sha: tag } }
    if (url.endsWith('/git/tags/' + tag)) return { object: { type: 'commit', sha: next.commit } }
    assert.equal(url, 'https://raw.githubusercontent.com/stablyai/orca/' + next.commit + '/package.json')
    return { version: next.version, devDependencies: { electron: next.electronVersion } }
  }), { latest: next.version, commit: next.commit, electronVersion: next.electronVersion })
})

test('reports the official version without a confirmed commit when tag resolution fails', async () => {
  assert.deepEqual(await readOrcaRelease(async (url) => {
    if (url.endsWith('/latest')) return { tag_name: 'v' + next.version, draft: false, prerelease: false }
    throw new Error('HTTP 403')
  }), { latest: next.version })
})

test('an already cancelled read cannot report a complete catalog', async () => {
  await assert.rejects(readDesktopReleases(
    () => assert.fail('Unexpected request'), local, '1.0.0', AbortSignal.abort()
  ), { name: 'AbortError' })
})

test('a valid release for the same commit and a different Electron cannot match the local installation', async () => {
  const wrongElectron = { ...local, electronVersion: '45.8.0' }
  const read = listings([[release('1.0.0-beta.5'), release('1.0.0-beta.4'), release('1.0.0-beta.3')]], {
    '1.0.0-beta.5': manifest('1.0.0-beta.5', wrongElectron),
    '1.0.0-beta.4': manifest('1.0.0-beta.4'),
    '1.0.0-beta.3': manifest('1.0.0-beta.3')
  })
  assert.deepEqual(await catalog(read), {
    latest: '1.0.0-beta.5', required: wrongElectron, compatible: '1.0.0-beta.4',
    builds: [
      { ...wrongElectron, desktopVersion: '1.0.0-beta.5' },
      { ...local, desktopVersion: '1.0.0-beta.4' }
    ]
  })
})

test('does not confirm Electron metadata for another official version', async () => {
  assert.deepEqual(await readOrcaRelease(async (url) => {
    if (url.endsWith('/latest')) return { tag_name: 'v' + next.version, draft: false, prerelease: false }
    if (url.endsWith('/tags/v' + next.version)) return { object: { type: 'commit', sha: next.commit } }
    return { version: local.version, devDependencies: { electron: next.electronVersion } }
  }), { latest: next.version, commit: next.commit })
})
