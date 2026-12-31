import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const project = resolve(import.meta.dirname, '../..')
const repository = 'https://github.com/stablyai/orca.git'
const api = 'https://api.github.com/repos/stablyai/orca'
const commitId = /^[a-f0-9]{40}$/
const sha256 = /^[a-f0-9]{64}$/
const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const version = /^\d+\.\d+\.\d+$/
const installerName = 'orca-windows-setup.exe'
const reportSchema = 4
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

async function github(path) {
  const treeRequest = path.startsWith('/git/trees/')
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(api + path, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'QQ-Theme-upstream-preflight',
          ...(process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {})
        },
        redirect: 'error',
        signal: AbortSignal.timeout(treeRequest ? 120000 : 15000)
      })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return await response.json()
    } catch (error) {
      if (treeRequest && attempt === 0 && ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)) continue
      throw new Error('GitHub API ' + path + ': ' + error)
    }
  }
}

export async function discover(read) {
  const release = await read('/releases/latest')
  const tag = release?.tag_name
  if (typeof tag !== 'string' || !stable.test(tag) ||
      release.draft !== false || release.prerelease !== false) {
    throw new Error('GitHub did not return an official stable release')
  }
  const installer = (Array.isArray(release.assets) ? release.assets : []).find(
    (asset) => asset?.name === installerName && asset.state === 'uploaded'
  )
  const digest = installer?.digest
  const installerSha256 = typeof digest === 'string' && digest.startsWith('sha256:') &&
    sha256.test(digest.slice(7)) ? digest.slice(7) : null
  const result = {
    tag, version: tag.slice(1), commit: null, installerSha256,
    publishedAt: Number.isFinite(Date.parse(release.published_at)) ? new Date(release.published_at).toISOString() : null,
    releaseNoteSignals: typeof release.body === 'string'
      ? [
        ...(/\b(?:security\s+(?:fix|update|advisory)|CVE-\d{4}-\d+)\b/i.test(release.body) ? ['security'] : []),
        ...(/\b(?:protocol|breaking change)\b/i.test(release.body) ? ['protocol'] : [])
      ] : [],
    installer: installer ? { name: installerName, size: installer.size,
      url: 'https://github.com/stablyai/orca/releases/download/' + tag + '/' + installerName } : null
  }
  try {
    let object = (await read('/git/ref/tags/' + tag))?.object
    for (let depth = 0; depth < 8 && typeof object?.sha === 'string' && commitId.test(object.sha); depth++) {
      if (object.type === 'commit') return { ...result, commit: object.sha }
      if (object.type !== 'tag') break
      object = (await read('/git/tags/' + object.sha))?.object
    }
    return { ...result, discoveryIssue: 'The stable tag did not resolve to a commit' }
  } catch (error) {
    return { ...result, discoveryIssue: error.message }
  }
}

function gitEnvironment(directory) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  return {
    ...env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(directory, '..', 'empty-git-config')
  }
}

function git(directory, args, extraEnv, input) {
  return execFileSync('git', ['-c', 'core.quotepath=false', '--git-dir', directory, ...args], {
    env: { ...gitEnvironment(directory), ...extraEnv },
    encoding: 'utf8', stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], input, timeout: 120000,
    maxBuffer: 32 * 1024 * 1024, windowsHide: true
  })
}

function cleanError(error) {
  return (String(error.stderr ?? '').trim() || error.message).replace(/\r/g, '').slice(0, 10000)
}

function files(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => join(item.parentPath, item.name)).sort()
}

export function comparisonFingerprint(root) {
  const inputs = [
    'desktop/versions.json', 'desktop/maintenance/upstream-preflight.mjs',
    ...['desktop/patches', 'desktop/src', 'desktop/main'].flatMap((path) =>
      files(join(root, path)).map((file) => slash(relative(root, file))).sort()
    )
  ]
  const hash = createHash('sha256')
  for (const path of inputs) {
    hash.update(JSON.stringify([path, createHash('sha256').update(readFileSync(join(root, path))).digest('hex')]))
  }
  return hash.digest('hex')
}

function slash(path) {
  return path.split(sep).join('/')
}

function overlayImports(root, base, candidate) {
  const renderer = join(root, 'desktop/src')
  const main = join(root, 'desktop/main')
  const inputs = [
    ...files(renderer).map((path) => [path, 'src/renderer/src/' + slash(relative(renderer, path))]),
    ...files(main).map((path) => [path, 'src/main/updater/' + slash(relative(main, path))])
  ]
  const overlayFiles = new Set(inputs.map(([, path]) => path))
  const imports = new Map()
  function locate(stem, tree) {
    return [
      stem, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '/index.ts', '/index.tsx', '/index.js']
        .map((suffix) => stem + suffix)
    ].find((path) => tree.has(path))
  }
  for (const [path, destination] of inputs) {
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue
    const source = readFileSync(path, 'utf8')
    const typeReferences = new Set([...source.matchAll(
      /\b(?:import|export)\s+type\s+[^;'"]*?\sfrom\s*['"]([^'"\r\n]+)['"]/g
    )].map((match) => match[1]))
    const specifiers = source.matchAll(
      /\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)['"]([^'"\r\n]+)['"]/g
    )
    for (const [, specifier] of specifiers) {
      const stem = specifier.startsWith('@/') ? 'src/renderer/src/' + specifier.slice(2)
        : specifier.startsWith('#shared/') ? 'src/shared/' + specifier.slice(8)
          : specifier.startsWith('.') ? posix.normalize(posix.join(posix.dirname(destination), specifier)) : null
      if (!stem || locate(stem, overlayFiles)) continue
      const key = destination + '\0' + specifier
      imports.set(key, {
        file: destination, specifier, typeReference: typeReferences.has(specifier),
        base: locate(stem, base) ?? null, candidate: locate(stem, candidate) ?? null
      })
    }
  }
  return [...imports.values()]
}

function fileChanges(directory, base, target) {
  const values = git(directory, ['diff', '--name-status', '-z', '-M', base, target, '--']).split('\0').slice(0, -1)
  const result = []
  for (let i = 0; i < values.length;) {
    const status = values[i++]
    const from = values[i++]
    const path = /^[RC]/.test(status) ? values[i++] : from
    result.push({ status, path, ...(path !== from ? { from } : {}) })
  }
  return result
}

function patchReport(directory, scratch, patches, prepare) {
  const index = { GIT_INDEX_FILE: join(scratch, 'candidate.index') }
  prepare(index)
  const failed = []
  return patches.map(({ name, file, paths }, i) => {
    const skippedEarlierPatches = [...failed]
    // Git skips the entire failed layer, including hunks that would have applied.
    // Shared files identify possible dependencies, not proof of a causal conflict.
    const overlaps = patches.slice(i + 1).flatMap((later) => {
      const common = [...paths].filter((path) => later.paths.has(path))
      return common.length ? [{ name: later.name, paths: common }] : []
    })
    const row = { name, skippedEarlierPatches, overlaps }
    try {
      git(directory, ['apply', '--cached', file], index)
      return { ...row, result: 'applied' }
    } catch (error) {
      failed.push(name)
      const detail = cleanError(error)
      const failures = [...detail.matchAll(/^error: patch failed: (.+):(\d+)$/gm)]
        .map(([, path, line]) => ({ path, line: Number(line) }))
      for (const [, path] of detail.matchAll(/^error: (.+): (?:does not exist in index|already exists in index)$/gm)) {
        failures.push({ path, line: null })
      }
      return { ...row, result: 'failed', failures, detail }
    }
  })
}

function packageData(pkg) {
  const pnpm = /^pnpm@(\d+\.\d+\.\d+)(?:\+sha\d+\.[a-f0-9]+)?$/.exec(pkg.packageManager ?? '')
  const electron = pkg.devDependencies?.electron ?? pkg.dependencies?.electron
  return {
    version: typeof pkg.version === 'string' && version.test(pkg.version) ? pkg.version : null,
    electron: typeof electron === 'string' && version.test(electron) ? electron : null,
    pnpm: pnpm?.[1] ?? null
  }
}

function getPatches(root) {
  const patchDirectory = join(root, 'desktop/patches')
  const patches = readdirSync(patchDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.patch'))
    .map((entry) => entry.name).sort().map((name) => {
      const file = join(patchDirectory, name)
      const paths = new Set([...readFileSync(file, 'utf8')
        .matchAll(/^diff --git (.+)$/gm)].flatMap(([, header]) => {
        const match = /^a\/(\S+) b\/(\S+)$/.exec(header.trimEnd())
        if (!match) throw new Error('Unsupported path in patch header ' + relative(root, file))
        return match.slice(1)
      }))
      return { name, file, paths }
    })
  const touched = new Set(patches.flatMap(({ paths }) => [...paths]))
  return { patches, touched }
}

function compareSources({ root, base, candidate, baseline, actual, changed, basePaths, candidatePaths, touched, replay, source }) {
  const problems = []
  if (baseline.version !== base.version || baseline.electron !== base.electronVersion || !baseline.pnpm) {
    problems.push('Pinned Orca source does not match desktop/versions.json')
  }
  if (actual.version !== candidate.version || !actual.electron || !actual.pnpm) {
    problems.push('Candidate package version or toolchain could not be confirmed')
  }
  const imports = overlayImports(root, basePaths, candidatePaths)
  const byPath = new Map(changed.flatMap((change) =>
    change.from ? [[change.path, change], [change.from, change]] : [[change.path, change]]
  ))
  const keep = (test) => changed.filter(({ path, from }) => test(path) || (from && test(from)))
  const importChanges = imports.flatMap((item) => {
    const change = byPath.get(item.base) ?? byPath.get(item.candidate)
    if (!item.candidate) return [{ ...item, status: item.base ? 'missing' : 'unresolved', change }]
    if (item.base !== item.candidate) return [{ ...item, status: 'resolved-to-different-path', change }]
    if (change) return [{ ...item, status: 'source-changed', change }]
    return []
  })
  return {
    source,
    package: { baseline, candidate: actual },
    issues: problems,
    changes: {
      manifest: keep((path) => /^docs\/reference\/plugin-manifest\.md$|^src\/shared\/plugins\/manifest\//.test(path)),
      theme: keep((path) => /^docs\/reference\/plugin-theme|(^|\/)plugin-theme-(token|artifact|contrast)/.test(path)),
      hostApi: keep((path) => /^docs\/reference\/plugin-host-api\.md$|plugin-host-api|^src\/main\/plugins\/workers\/host-api\//.test(path)),
      patched: keep((path) => touched.has(path)),
      runtimeAndPreload: keep((path) => /^(resources\/|native\/|src\/preload\/|src\/main\/ipc\/|pnpm-lock\.yaml$|package\.json$|electron\.vite\.config\.ts$|config\/(?:electron-builder|bundled-|scripts\/(?:desktop-distribution|native-build)\/))/.test(path)),
      cloudLogin: keep((path) => /(?:^|\/)(?:cloud-auth|cloud-login)(?:\/|-)|orca-cloud-auth|\/orca-cloud\.mdx$/i.test(path)),
      mobileRelay: keep((path) => /mobile-cloud-relay|mobile-relay|(?:^|\/)relay-host-|^cloud\/(?:apps\/(?:relay[^/]*|connector-wake)|packages\/(?:relay-contract|connector-contract))\//i.test(path)),
      mobileWebProtocol: keep((path) => /mobile-web|transport\/(?:web-bundle|connection)|advertised-runtime-capabilities|runtime-rpc-pairing-types|protocol-version|\/mobile\.mdx$/i.test(path)),
      nativeDependencies: keep((path) => /^(?:native\/|config\/(?:electron-builder|bundled-|scripts\/(?:native-build|desktop-distribution)\/)|pnpm-lock\.yaml$|package\.json$)|(?:^|\/)Cargo\.(?:toml|lock)$|\.node$/.test(path)),
      profileMigrations: keep((path) => /^src\/main\/(?:persistence\/|orca-profiles\/|startup\/)/.test(path) &&
        /migrat|profile-state|profile-index|default-on|loaded-store|profile-loading/i.test(path) ||
        /^src\/main\/updater\/|^src\/shared\/migrations?\/|^config\/.*(?:installer|upgrade)/.test(path)),
      directImports: { checked: imports.length, changes: importChanges },
      typeReferences: {
        changed: importChanges.filter((item) => item.typeReference),
        validation: 'source-path-diff-only'
      }
    },
    patchFiles: touched.size,
    replay
  }
}

function initObjects(scratch) {
  const directory = join(scratch, 'objects.git')
  writeFileSync(join(scratch, 'empty-git-config'), '', { flag: 'wx' })
  git(directory, ['init', '--bare', '--template='])
  return directory
}

function verifyCommits(base, candidate) {
  if (!commitId.test(base.commit) || !commitId.test(candidate.commit)) throw new Error('Invalid commit ID')
}

export function inspect({ root, scratch, base, candidate, remote }) {
  verifyCommits(base, candidate)
  const directory = initObjects(scratch)
  try {
    git(directory, [
      '-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=30',
      'fetch', '--quiet', '--no-tags', '--depth=1', remote, base.commit, candidate.commit
    ])
  } catch (error) {
    throw new SourceFetchError(cleanError(error))
  }
  const baseline = packageData(JSON.parse(git(directory, ['show', base.commit + ':package.json'])))
  const actual = packageData(JSON.parse(git(directory, ['show', candidate.commit + ':package.json'])))
  const changed = fileChanges(directory, base.commit, candidate.commit)
  const at = (ref) => new Set(git(directory, ['ls-tree', '-rz', '--name-only', ref]).split('\0').filter(Boolean))
  const { patches, touched } = getPatches(root)
  const replay = patchReport(directory, scratch, patches, (index) => git(directory, ['read-tree', candidate.commit], index))
  return compareSources({ root, base, candidate, baseline, actual, changed, basePaths: at(base.commit),
    candidatePaths: at(candidate.commit), touched, replay, source: { method: 'git-shallow-fetch' } })
}

class SourceFetchError extends Error {}

const validTreePath = (path) => typeof path === 'string' && path.split('/').every((part) =>
  part && part !== '.' && part !== '..' && !/[\u0000-\u001f\\]/.test(part)
)

async function readTree(read, commit) {
  const info = await read('/git/commits/' + commit)
  if (info?.sha !== commit || !commitId.test(info?.tree?.sha)) throw new Error('GitHub did not resolve the requested commit tree')
  const rootSha = info.tree.sha
  const tree = await read('/git/trees/' + rootSha + '?recursive=1')
  if (tree?.sha !== rootSha || tree.truncated !== false || !Array.isArray(tree.tree)) {
    throw new Error('GitHub did not return the complete tree for ' + commit)
  }
  const entries = new Map()
  for (const { path, mode, sha, type } of tree.tree) {
    if (type === 'tree') continue
    if (!validTreePath(path) || !commitId.test(sha) ||
        !((type === 'blob' && /^(100644|100755|120000)$/.test(mode)) || (type === 'commit' && mode === '160000')) ||
        entries.has(path)) throw new Error('Invalid GitHub tree entry for ' + commit)
    entries.set(path, { mode, sha, type })
  }
  return entries
}

async function rawBlob(commit, path) {
  const url = 'https://raw.githubusercontent.com/stablyai/orca/' + commit + '/' +
    path.split('/').map(encodeURIComponent).join('/')
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
      if (!response.ok) {
        try { await response.body?.cancel() } catch {}
        const error = new Error('HTTP ' + response.status)
        error.status = response.status
        throw error
      }
      return Buffer.from(await response.arrayBuffer())
    } catch (error) {
      const retryable = error.status === 429 || error.status >= 500 ||
        ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)
      if (attempt === 0 && retryable) {
        await delay(1500)
        continue
      }
      throw new Error('GitHub raw source ' + path + ': ' + error)
    }
  }
}

async function sourceBlob(read, commit, path, sha) {
  try {
    return await rawBlob(commit, path)
  } catch (rawError) {
    try {
      const item = await read('/git/blobs/' + sha)
      if (item?.sha !== sha || item.encoding !== 'base64' || typeof item.content !== 'string' ||
          !Number.isSafeInteger(item.size) || item.size < 0) throw new Error('Invalid GitHub blob response')
      const content = Buffer.from(item.content, 'base64')
      if (content.length !== item.size) throw new Error('Incomplete GitHub blob response')
      return content
    } catch (apiError) {
      throw new Error(cleanError(rawError) + '\nBlob lookup: ' + cleanError(apiError))
    }
  }
}

export async function inspectTree({ root, scratch, base, candidate, read, blob, sourceFetchIssue }) {
  verifyCommits(base, candidate)
  const directory = initObjects(scratch)
  const [oldTree, newTree] = await Promise.all([readTree(read, base.commit), readTree(read, candidate.commit)])
  const { patches, touched } = getPatches(root)
  const changed = [...new Set([...oldTree.keys(), ...newTree.keys()])].sort().flatMap((path) => {
    const before = oldTree.get(path)
    const after = newTree.get(path)
    if (before?.mode === after?.mode && before?.sha === after?.sha) return []
    return [{ path, status: !before ? 'A' : !after ? 'D' : before.type !== after.type ? 'T' : 'M' }]
  })
  async function checkedBlob(commit, path, entry) {
    if (entry?.type !== 'blob') throw new Error('The commit does not contain a blob for ' + path)
    const content = await (blob ? blob(commit, path, entry.sha) : sourceBlob(read, commit, path, entry.sha))
    const digest = createHash('sha1').update('blob ' + content.length + '\0').update(content).digest('hex')
    if (digest !== entry.sha) throw new Error('GitHub source blob digest mismatch for ' + path)
    return content
  }
  const [baseline, actual] = await Promise.all([[base.commit, oldTree], [candidate.commit, newTree]].map(
    async ([commit, tree]) => packageData(JSON.parse(await checkedBlob(commit, 'package.json', tree.get('package.json'))))
  ))
  const paths = [...touched].filter((path) => newTree.has(path))
  const indexInfo = []
  for (let offset = 0; offset < paths.length; offset += 4) {
    const batch = paths.slice(offset, offset + 4)
    const data = await Promise.all(batch.map((path) => {
      const entry = newTree.get(path)
      return entry.type === 'blob' ? checkedBlob(candidate.commit, path, entry) : null
    }))
    // Write only after the entire batch succeeded. A rejected request may trigger scratch cleanup.
    for (const [i, path] of batch.entries()) {
      const entry = newTree.get(path)
      if (data[i]) git(directory, ['hash-object', '-w', '--stdin'], undefined, data[i])
      indexInfo.push(entry.mode + ' ' + entry.sha + '\t' + path + '\0')
    }
  }
  const replay = patchReport(directory, scratch, patches, (index) => {
    git(directory, ['read-tree', '--empty'], index)
    if (indexInfo.length) git(directory, ['update-index', '-z', '--index-info'], index, indexInfo.sort().join(''))
  })
  return compareSources({ root, base, candidate, baseline, actual, changed, basePaths: new Set(oldTree.keys()),
    candidatePaths: new Set(newTree.keys()), touched, replay,
    source: { method: 'github-tree-and-verified-patch-blobs', detectsRenames: false, gitFetchIssue: sourceFetchIssue } })
}

export async function preflight({ pinned, read, compare, official }) {
  const report = {
    schemaVersion: reportSchema,
    status: 'unknown',
    baseline: pinned,
    validation: { installerBytes: 'not-downloaded', types: 'not-run', windowsBuild: 'not-run', runtime: 'not-run' },
    issues: []
  }
  try {
    report.official = official ?? await discover(read)
    const { version, commit, installerSha256, discoveryIssue } = report.official
    if (!commit) report.issues.push(discoveryIssue)
    if (!installerSha256) report.issues.push('Windows x64 installer SHA-256 is unavailable from GitHub')
    if (!commit) return report
    if (version === pinned.version && commit === pinned.commit) {
      if (installerSha256 === pinned.installerSha256) report.status = 'unchanged'
      else if (installerSha256) report.issues.push('Published Windows installer SHA-256 differs from the pinned baseline')
      return report
    }
    if (version === pinned.version) {
      report.issues.push('Published tag commit differs from the pinned baseline for the same Orca version')
    }
    report.comparison = await compare(report.official)
    report.issues.push(...report.comparison.issues)
    if (!report.issues.length) {
      const conflicts = report.comparison.replay.some((item) => item.result === 'failed')
      const moved = report.comparison.changes.directImports.changes.some(
        (item) => item.status === 'missing' || item.status === 'resolved-to-different-path'
      )
      report.status = conflicts || moved ? 'candidate-needs-review' : 'candidate'
    }
  } catch (error) {
    report.issues.push(cleanError(error))
  }
  return report
}

export function canReuseComparison(report, official, fingerprint) {
  return report?.schemaVersion === reportSchema && report.comparisonFingerprint === fingerprint &&
    Boolean(official.commit && official.installerSha256) &&
    report.official?.commit === official.commit &&
    report.official?.version === official.version &&
    report.official?.installerSha256 === official.installerSha256 &&
    ['unchanged', 'candidate', 'candidate-needs-review'].includes(report.status)
}

export function releaseDecision(report) {
  const { status, official, comparison, checkedAt } = report
  const failedPatches = comparison?.replay.filter((patch) => patch.result === 'failed').length ?? null
  const failedFilesFromPatchErrors = comparison ? new Set(comparison.replay.flatMap(({ failures }) =>
    failures?.map(({ path }) => path) ?? [])).size : null
  const blockers = status === 'unchanged' ? [] : [
    ...(status === 'unknown' ? ['source-or-release-metadata-unconfirmed'] : []),
    ...(failedPatches ? ['patch-conflict'] : []),
    ...(comparison?.changes.directImports.changes.some(({ status }) =>
      status === 'missing' || status === 'resolved-to-different-path') ? ['private-import-review'] : []),
    'windows-candidate-build-unverified', 'mobile-web-delivery-unverified',
    'profile-compatibility-unverified', 'remote-control-baseline-unverified'
  ]
  return {
    outcome: status === 'unchanged' ? 'no-new-candidate' : 'hold',
    priority: official?.releaseNoteSignals?.length ? 'review-release-notes' : 'weekly-review',
    blockers,
    guidance: 'Use current official Orca with the QQ color plugin while a full layout build is on hold. Keep the migrated Profile and exact build checks.',
    metrics: {
      failedPatches, failedFilesFromPatchErrors,
      patchesChecked: comparison?.replay.length ?? null,
      patchedFiles: comparison?.patchFiles ?? null,
      overlappingFiles: comparison ? new Set(comparison.replay.flatMap(({ overlaps }) =>
        overlaps.flatMap(({ paths }) => paths))).size : null,
      manualMinutes: null,
      hasValidatedCandidate: status === 'unchanged' ? null : false,
      daysSinceOfficialRelease: checkedAt && official?.publishedAt && status !== 'unchanged'
        ? Math.max(0, Math.floor((Date.parse(checkedAt) - Date.parse(official.publishedAt)) / 86400000)) : null
    }
  }
}

export function summary(report) {
  const lines = ['## Orca upstream preflight', '', '- Status is **' + report.status + '**.']
  const official = report.official
  if (official?.tag) lines.push('- Official release is `' + official.tag + '`.')
  if (official?.commit) lines.push('- The tag resolves to `' + official.commit + '`.')
  if (official?.installerSha256) lines.push('- GitHub reports installer SHA-256 `' + official.installerSha256 + '`.')
  if (official?.releaseNoteSignals?.length) {
    lines.push('- Review release notes for ' + official.releaseNoteSignals.join(' and ') + ' signals.')
  }
  if (report.reusedComparison) lines.push('- This commit and QQ overlay already have a source comparison.')
  const result = report.comparison
  if (result) {
    lines.push('- Source comparison used `' + result.source.method + '`.')
    if (result.source.detectsRenames === false) lines.push('- The tree comparison reports renames as deletion and addition.')
    const { electron, pnpm } = result.package.candidate
    if (electron && pnpm) lines.push('- The candidate declares Electron `' + electron + '` and pnpm `' + pnpm + '`.')
    const failed = result.replay.filter((row) => row.result === 'failed')
    lines.push('- ' + (result.replay.length - failed.length) + ' patches applied and ' + failed.length + ' failed.')
    lines.push('- ' + report.decision.metrics.overlappingFiles + ' files are touched by multiple patches.')
    for (const row of failed) {
      const locations = row.failures.map(({ path, line }) => '`' + path + (line ? ':' + line : '') + '`')
      lines.push('- `' + row.name + '` failed at ' + (locations.join(', ') || 'an unparsed location (see JSON)') + '.')
      if (row.skippedEarlierPatches.length) lines.push('  - Earlier failures skipped: ' + row.skippedEarlierPatches.join(', '))
      for (const later of row.overlaps) {
        lines.push('  - Recheck `' + later.name + '` after fixing this layer. Shared paths: ' + later.paths.join(', '))
      }
    }
    const {
      manifest, theme, hostApi, patched, runtimeAndPreload, directImports,
      cloudLogin, mobileRelay, mobileWebProtocol, nativeDependencies, profileMigrations
    } = result.changes
    lines.push('- Changed paths include ' + [
      manifest.length + ' manifest', theme.length + ' theme', hostApi.length + ' Host API',
      patched.length + ' patched', runtimeAndPreload.length + ' runtime or preload'
    ].join(', ') + ' files. Categories can overlap.')
    lines.push('- ' + directImports.changes.length + ' of ' + directImports.checked + ' direct imports need review.')
    lines.push('- Release-sensitive paths include ' + [
      cloudLogin.length + ' cloud login', mobileRelay.length + ' mobile Relay',
      mobileWebProtocol.length + ' mobile Web protocol', nativeDependencies.length + ' native dependency',
      profileMigrations.length + ' Profile or migration'
    ].join(', ') + ' files.')
  }
  if (report.issues.length) lines.push('- The JSON report describes ' + report.issues.length + ' unconfirmed checks.')
  lines.push('- Desktop release decision is **' + report.decision.outcome + '**.')
  if (report.decision.blockers.length) {
    lines.push('- Open checks include ' + report.decision.blockers.map((item) => '`' + item + '`').join(', ') + '.')
    lines.push('- ' + report.decision.guidance)
  }
  lines.push('- This check uses release metadata and source files. Installer bytes, TypeScript, the Windows build and runtime need separate validation.', '')
  return lines.join('\n')
}

async function main(directory, mode) {
  mkdirSync(directory, { recursive: true })
  const fingerprint = comparisonFingerprint(project)
  const savedDiscovery = join(directory, 'official-release.json')
  const official = mode === '--compare-discovery' ? readJson(savedDiscovery) :
    await discover(github).catch((error) => ({
      commit: null, installerSha256: null, releaseNoteSignals: [], discoveryIssue: cleanError(error)
    }))
  if (mode === '--discover-only') {
    writeFileSync(join(directory, 'official-release.json'), JSON.stringify(official, null, 2) + '\n')
    const key = official.commit && official.installerSha256
      ? [official.commit, official.version, official.installerSha256, fingerprint].join('-') : ''
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'key=' + key + '\n')
    return
  }
  const reportPath = join(directory, 'upstream-preflight.json')
  const previous = existsSync(reportPath) ? tryReadJson(reportPath) : null
  const scratch = mkdtempSync(join(directory, '.preflight-'))
  try {
    const pinned = readJson(join(project, 'desktop/versions.json'))
    const report = canReuseComparison(previous, official, fingerprint)
      ? { ...previous, official, reusedComparison: true }
      : await preflight({
          pinned, official,
          compare: async (target) => {
            const inputs = { root: project, scratch, base: pinned, candidate: target }
            // A timed-out Git fetch on Windows can leave child processes writing its scratch pack.
            if (process.platform === 'win32') return inspectTree({ ...inputs, read: github })
            try {
              return inspect({ ...inputs, remote: repository })
            } catch (error) {
              if (!(error instanceof SourceFetchError)) throw error
              return inspectTree({
                ...inputs, scratch: mkdtempSync(join(scratch, 'tree-')), read: github, sourceFetchIssue: error.message
              }).catch((fallback) => {
                throw new Error('Git fetch failed. ' + error.message + '\nGitHub tree fallback failed. ' + cleanError(fallback))
              })
            }
          }
        })
    report.comparisonFingerprint = fingerprint
    report.checkedAt = new Date().toISOString()
    report.decision = releaseDecision(report)
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n')
    if (process.env.GITHUB_OUTPUT) {
      const reusable = canReuseComparison(report, official, fingerprint)
      appendFileSync(process.env.GITHUB_OUTPUT, 'reusable=' + reusable + '\n')
    }
    const details = summary(report)
    writeFileSync(join(directory, 'upstream-preflight.md'), details)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, details)
    console.log(details)
  } finally {
    const ownedPath = realpathSync(scratch)
    if (!relative(realpathSync(directory), ownedPath).match(/^\.preflight-[a-z\d]+$/i)) {
      throw new Error('Unexpected preflight scratch path')
    }
    // Git writes loose objects read-only. Windows can refuse to remove them with rmSync.
    if (process.platform === 'win32') {
      for (const file of files(ownedPath)) chmodSync(file, 0o600)
    }
    rmSync(ownedPath, { recursive: true, force: true, maxRetries: 5 })
  }
}

function tryReadJson(path) {
  try {
    return readJson(path)
  } catch {
    return null
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , directory, mode] = process.argv
  if (!directory || (mode && !['--discover-only', '--compare-discovery'].includes(mode)) || process.argv.length > 4) {
    throw new Error('Usage: node desktop/maintenance/upstream-preflight.mjs <report-directory> [--discover-only | --compare-discovery]')
  }
  await main(resolve(directory), mode)
}
