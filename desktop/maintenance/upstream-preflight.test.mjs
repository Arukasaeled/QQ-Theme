import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import test from 'node:test'
import { inspectTree, canReuseComparison, releaseDecision, summary, discover, inspect, preflight } from './upstream-preflight.mjs'

const sha = '1'.repeat(64)
const tagObject = '2'.repeat(40)
const baseHash = '3'.repeat(40)
const release = (next = '1.4.327', digest = 'sha256:' + sha) => ({
  tag_name: 'v' + next, draft: false, prerelease: false,
  assets: [{ name: 'orca-windows-setup.exe', state: 'uploaded', digest, size: 100 }]
})
const pinned = {
  version: '1.4.326', commit: baseHash, installerSha256: sha, electronVersion: '45.8.2'
}
const response = (published, commit) => async (path) => {
  if (path === '/releases/latest') return published
  if (path === '/git/ref/tags/' + published.tag_name) return { object: { type: 'tag', sha: tagObject } }
  assert.equal(path, '/git/tags/' + tagObject)
  return { object: { type: 'commit', sha: commit } }
}

test('the pinned release matches the dereferenced commit and installer digest', async () => {
  const report = await preflight({
    pinned, read: response(release('1.4.326'), baseHash),
    compare: () => assert.fail('No source comparison needed')
  })
  assert.equal(report.status, 'unchanged')
  assert.equal(report.official.commit, baseHash)
  assert.equal(report.official.installerSha256, sha)
})

test('rate limits and unresolvable tags keep the report unknown', async () => {
  const unavailable = async () => { throw new Error('GitHub API 403') }
  const report = await preflight({ pinned, read: unavailable, compare: assert.fail })
  assert.equal(report.status, 'unknown')
  assert.deepEqual(report.issues, ['GitHub API 403'])
  const detached = await discover(async (path) =>
    path === '/releases/latest' ? release() : { object: { type: 'blob', sha: tagObject } }
  )
  assert.equal(detached.commit, null)
  await assert.rejects(discover(async () => ({ ...release(), prerelease: true })), /official stable/)
})

test('an unchanged commit with an unavailable or replaced installer stays unknown', async () => {
  for (const digest of ['sha256:invalid', 'sha256:' + '6'.repeat(64)]) {
    const report = await preflight({
      pinned, read: response(release('1.4.326', digest), baseHash),
      compare: () => assert.fail('No source comparison needed')
    })
    assert.equal(report.status, 'unknown')
    assert.match(report.issues[0], /Windows/)
  }
})

function save(root, path, content) {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}

test('reuse depends on verified release identity, overlay and known results', async () => {
  const report = await preflight({ pinned, read: response(release('1.4.326'), baseHash), compare: assert.fail })
  const { official } = report
  report.comparisonFingerprint = 'overlay'
  assert.ok(canReuseComparison(report, official, 'overlay'))
  for (const change of [{ version: '1.4.327' }, { commit: tagObject }, { installerSha256: null }, { installerSha256: '7'.repeat(64) }]) {
    assert.equal(canReuseComparison(report, { ...official, ...change }, 'overlay'), false)
  }
  assert.equal(canReuseComparison(report, official, 'changed'), false)
  assert.equal(canReuseComparison({ ...report, status: 'unknown' }, official, 'overlay'), false)
  assert.equal(releaseDecision(report).outcome, 'no-new-candidate')
})

test('weekly report flags security and protocol mentions and keeps the complete desktop on hold', async () => {
  const published = { ...release(), published_at: '2026-12-24T08:00:00Z', body: 'Security fix. Protocol v2.' }
  const official = await discover(response(published, tagObject))
  assert.deepEqual(official.releaseNoteSignals, ['security', 'protocol'])
  const decision = releaseDecision({ status: 'candidate', checkedAt: '2026-12-27T17:00:00Z', official })
  assert.equal(decision.priority, 'review-release-notes')
  assert.equal(decision.outcome, 'hold')
  assert.equal(decision.metrics.daysSinceOfficialRelease, 3)
  assert.equal(decision.metrics.manualMinutes, null)
  assert.ok(decision.blockers.includes('mobile-web-delivery-unverified'))
  assert.ok(decision.blockers.includes('profile-compatibility-unverified'))
  assert.ok(decision.blockers.includes('remote-control-baseline-unverified'))
})

test('refuse truncated GitHub trees and source changes after resolving the tag', async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'qq-tree-test-'))
  t.after(() => {
    const ownedPath = realpathSync(scratch)
    assert.match(relative(realpathSync(tmpdir()), ownedPath), /^qq-tree-test-[a-z\d]+$/i)
    rmSync(ownedPath, { recursive: true, force: true })
  })
  const inputs = { root: scratch, base: pinned, candidate: { commit: tagObject, version: '1.4.327' } }
  mkdirSync(join(scratch, 'desktop/patches'), { recursive: true })
  const tree = { sha: 'f'.repeat(40), truncated: false, tree: [
    { path: 'package.json', mode: '100644', sha: '9'.repeat(40), type: 'blob' }
  ] }
  const reader = (changes) => async (path) => path.startsWith('/git/commits/')
    ? { sha: path.split('/').at(-1), tree: { sha: tree.sha } } : { ...tree, ...changes }
  for (const [changes, expected] of [[{ truncated: true }, /complete tree/], [{ sha: '1'.repeat(40) }, /complete tree/], [{}, /digest mismatch/]]) {
    await assert.rejects(inspectTree({
      ...inputs, scratch: mkdtempSync(join(scratch, 'case-')), read: reader(changes), blob: async () => Buffer.from('{}')
    }), expected)
  }
})

test('clean replay preserves patch ordering and reports conflicts, imports and public contracts', async () => {
  const testRoot = mkdtempSync(join(tmpdir(), 'qq-preflight-test-'))
  try {
    const upstream = join(testRoot, 'orca')
    const root = join(testRoot, 'overlay')
    const scratch = join(testRoot, 'inspect')
    mkdirSync(upstream)
    mkdirSync(scratch)
    const git = (...args) => execFileSync('git', ['-C', upstream, ...args], {
      env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
      encoding: 'utf8', stdio: 'pipe'
    }).trim()
    const commit = () => {
      git('add', '--all')
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'Fixture')
      return git('rev-parse', 'HEAD')
    }
    const packageJson = (version, electron) => JSON.stringify({
      version, devDependencies: { electron }, packageManager: 'pnpm@12.18.0+sha512.12345678'
    })
    git('init', '--quiet')
    git('config', 'core.autocrlf', 'false')
    save(upstream, 'package.json', packageJson('1.4.326', '45.8.2'))
    save(upstream, 'ordered.txt', 'original\n')
    save(upstream, 'conflict.txt', 'old\n')
    save(upstream, 'docs/reference/plugin-manifest.md', 'v2\n')
    save(upstream, 'docs/reference/plugin-theme-tokens.md', 'token\n')
    save(upstream, 'docs/reference/plugin-host-api.md', '1.10\n')
    save(upstream, 'src/shared/old.ts', 'export type Old = string\n')
    save(upstream, 'src/preload/index.ts', 'export const api = "old"\n')
    const before = commit()
    save(upstream, 'package.json', packageJson('1.4.327', '46.0.0'))
    save(upstream, 'conflict.txt', 'changed by upstream\n')
    save(upstream, 'docs/reference/plugin-manifest.md', 'v3\n')
    save(upstream, 'docs/reference/plugin-theme-tokens.md', 'token next\n')
    save(upstream, 'docs/reference/plugin-host-api.md', '1.11\n')
    save(upstream, 'src/preload/index.ts', 'export const api = "next"\n')
    const sensitive = {
      mobileWebProtocol: 'mobile/src/transport/connection/protocol-version.ts',
      mobileRelay: 'src/main/runtime/mobile-cloud-relay/relay-host-install.ts',
      cloudLogin: 'src/main/orca-profiles/cloud-auth/profile-cloud-auth-status.ts',
      nativeDependencies: 'native/windows-power/package.json',
      profileMigrations: 'src/main/persistence/loading-store/profile-loading/migration.ts'
    }
    for (const path of Object.values(sensitive)) save(upstream, path, 'new feature\n')
    git('mv', 'src/shared/old.ts', 'src/shared/new.ts')
    const after = commit()
    const patch = (path, from, to) => [
      'diff --git a/' + path + ' b/' + path,
      '--- a/' + path, '+++ b/' + path, '@@ -1 +1 @@',
      '-' + from, '+' + to, ''
    ].join('\n')
    save(root, 'desktop/patches/01-first.patch', patch('ordered.txt', 'original', 'intermediate'))
    save(root, 'desktop/patches/02-second.patch', patch('ordered.txt', 'intermediate', 'complete'))
    save(root, 'desktop/patches/03-conflict.patch', patch('conflict.txt', 'old', 'overlay'))
    save(root, 'desktop/patches/04-independent.patch', patch('ordered.txt', 'complete', 'latest overlay'))
    save(root, 'desktop/patches/05-dependent.patch', patch('conflict.txt', 'overlay', 'dependent'))
    save(root, 'desktop/src/qq/panel.ts', "import type { Old } from '../../../shared/old'\n")
    save(root, 'desktop/main/entry.ts', 'export {}\n')
    const base = { ...pinned, commit: before }
    const report = await preflight({
      pinned: base, read: response(release(), after),
      compare: (candidate) => inspect({ root, scratch, base, candidate, remote: upstream })
    })
    assert.equal(report.status, 'candidate-needs-review', JSON.stringify(report, null, 2))
    assert.deepEqual(report.comparison.package.candidate, {
      version: '1.4.327', electron: '46.0.0', pnpm: '12.18.0'
    })
    assert.deepEqual(report.comparison.replay.map((row) => row.result), ['applied', 'applied', 'failed', 'applied', 'failed'])
    assert.deepEqual(report.comparison.replay[3].skippedEarlierPatches, ['03-conflict.patch'])
    assert.deepEqual(report.comparison.replay[4].skippedEarlierPatches, ['03-conflict.patch'])
    assert.match(report.comparison.replay[2].detail, /conflict\.txt/)
    const { manifest, theme, hostApi, patched, runtimeAndPreload, directImports, typeReferences } = report.comparison.changes
    assert.equal(manifest[0].path, 'docs/reference/plugin-manifest.md')
    assert.equal(theme[0].path, 'docs/reference/plugin-theme-tokens.md')
    assert.equal(hostApi[0].path, 'docs/reference/plugin-host-api.md')
    assert.equal(patched[0].path, 'conflict.txt')
    assert.ok(runtimeAndPreload.some((item) => item.path === 'src/preload/index.ts'))
    assert.equal(directImports.changes[0].status, 'missing')
    assert.equal(directImports.changes[0].change.path, 'src/shared/new.ts')
    assert.equal(typeReferences.changed[0].specifier, '../../../shared/old')
    for (const [name, path] of Object.entries(sensitive)) {
      assert.ok(report.comparison.changes[name].some((item) => item.path === path), path)
    }
    const decision = releaseDecision(report)
    assert.equal(decision.metrics.failedPatches, 2)
    assert.equal(decision.metrics.failedFilesFromPatchErrors, 1)
    assert.equal(decision.metrics.overlappingFiles, 2)
    assert.deepEqual(report.comparison.replay[2].failures, [{ path: 'conflict.txt', line: 1 }])
    assert.deepEqual(report.comparison.replay[2].overlaps, [
      { name: '05-dependent.patch', paths: ['conflict.txt'] }
    ])
    const markdown = summary({ ...report, decision })
    assert.match(markdown, /conflict\.txt:1/)
    assert.match(markdown, /Recheck .05-dependent\.patch/)
    assert.match(markdown, /Earlier failures skipped: 03-conflict\.patch/)
    assert.ok(decision.blockers.includes('patch-conflict'))
    const fallback = await inspectTree({
      root, scratch: mkdtempSync(join(testRoot, 'tree-')), base, candidate: report.official,
      read: async (path) => {
        if (path.startsWith('/git/commits/')) {
          const sha = path.split('/').at(-1)
          return { sha, tree: { sha: git('rev-parse', sha + '^{tree}') } }
        }
        const sha = path.split('/').at(-1).split('?')[0]
        return { sha, truncated: false, tree: git('ls-tree', '-r', '-z', sha).split('\0').filter(Boolean).map((line) => {
          const [metadata, path] = line.split('\t')
          const [mode, type, sha] = metadata.split(' ')
          return { mode, type, sha, path }
        }) }
      },
      blob: async (sha, path) => execFileSync('git', ['-C', upstream, 'show', sha + ':' + path], { windowsHide: true })
    })
    assert.equal(fallback.source.detectsRenames, false)
    assert.deepEqual(fallback.replay, report.comparison.replay)
    assert.equal(fallback.changes.directImports.changes[0].status, 'missing')
    assert.deepEqual(fallback.changes.patched, report.comparison.changes.patched)
    assert.equal(git('status', '--porcelain'), '')
  } finally {
    const ownedPath = realpathSync(testRoot)
    assert.match(relative(realpathSync(tmpdir()), ownedPath), /^qq-preflight-test-[a-z\d]+$/i)
    rmSync(ownedPath, { recursive: true, force: true })
  }
})
