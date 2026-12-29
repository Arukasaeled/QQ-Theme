import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = resolve(import.meta.dirname, '../..')
const repository = 'https://github.com/stablyai/orca.git'
const api = 'https://api.github.com/repos/stablyai/orca'
const commitId = /^[a-f0-9]{40}$/
const sha256 = /^[a-f0-9]{64}$/
const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const version = /^\d+\.\d+\.\d+$/
const installerName = 'orca-windows-setup.exe'
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

async function github(path) {
  const response = await fetch(api + path, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'QQ-Theme-upstream-preflight',
      ...(process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {})
    },
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) throw new Error('GitHub API ' + response.status + ' for ' + path)
  return response.json()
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
    ...env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(directory, '..', 'empty-git-config')
  }
}

function git(directory, args, extraEnv) {
  return execFileSync('git', ['-c', 'core.quotepath=false', '--git-dir', directory, ...args], {
    env: { ...gitEnvironment(directory), ...extraEnv },
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000,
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

function patchReport(directory, scratch, patches, commit) {
  const index = { GIT_INDEX_FILE: join(scratch, 'candidate.index') }
  git(directory, ['read-tree', commit], index)
  const failed = []
  return patches.map((patch) => {
    const name = posix.basename(slash(patch))
    const skippedEarlierPatches = [...failed]
    // Git applies the whole patch atomically. Keep checking later patches against the successful layers.
    try {
      git(directory, ['apply', '--cached', patch], index)
      return { name, result: 'applied', skippedEarlierPatches }
    } catch (error) {
      failed.push(name)
      return { name, result: 'failed', skippedEarlierPatches, detail: cleanError(error) }
    }
  })
}

function packageData(directory, commit) {
  const pkg = JSON.parse(git(directory, ['show', commit + ':package.json']))
  const pnpm = /^pnpm@(\d+\.\d+\.\d+)(?:\+sha\d+\.[a-f0-9]+)?$/.exec(pkg.packageManager ?? '')
  const electron = pkg.devDependencies?.electron ?? pkg.dependencies?.electron
  return {
    version: typeof pkg.version === 'string' && version.test(pkg.version) ? pkg.version : null,
    electron: typeof electron === 'string' && version.test(electron) ? electron : null,
    pnpm: pnpm?.[1] ?? null
  }
}

export function inspect({ root, scratch, base, candidate, remote }) {
  if (!commitId.test(base.commit) || !commitId.test(candidate.commit)) throw new Error('Invalid commit ID')
  const directory = join(scratch, 'objects.git')
  writeFileSync(join(scratch, 'empty-git-config'), '', { flag: 'wx' })
  git(directory, ['init', '--bare', '--template='])
  git(directory, [
    '-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=30',
    'fetch', '--quiet', '--no-tags', '--depth=1', remote, base.commit, candidate.commit
  ])
  const baseline = packageData(directory, base.commit)
  const actual = packageData(directory, candidate.commit)
  const problems = []
  if (baseline.version !== base.version || baseline.electron !== base.electronVersion || !baseline.pnpm) {
    problems.push('Pinned Orca source does not match desktop/versions.json')
  }
  if (actual.version !== candidate.version || !actual.electron || !actual.pnpm) {
    problems.push('Candidate package version or toolchain could not be confirmed')
  }
  const changed = fileChanges(directory, base.commit, candidate.commit)
  const at = (ref) => new Set(git(directory, ['ls-tree', '-rz', '--name-only', ref]).split('\0').filter(Boolean))
  const imports = overlayImports(root, at(base.commit), at(candidate.commit))
  const patchDirectory = join(root, 'desktop/patches')
  const patches = readdirSync(patchDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.patch'))
    .map((entry) => join(patchDirectory, entry.name)).sort()
  const touched = new Set(patches.flatMap((path) => [...readFileSync(path, 'utf8')
    .matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].flatMap((match) => match.slice(1))))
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
  const replay = patchReport(directory, scratch, patches, candidate.commit)
  return {
    package: { baseline, candidate: actual },
    issues: problems,
    changes: {
      manifest: keep((path) => /^docs\/reference\/plugin-manifest\.md$|^src\/shared\/plugins\/manifest\//.test(path)),
      theme: keep((path) => /^docs\/reference\/plugin-theme|(^|\/)plugin-theme-(token|artifact|contrast)/.test(path)),
      hostApi: keep((path) => /^docs\/reference\/plugin-host-api\.md$|plugin-host-api|^src\/main\/plugins\/workers\/host-api\//.test(path)),
      patched: keep((path) => touched.has(path)),
      runtimeAndPreload: keep((path) => /^(resources\/|native\/|src\/preload\/|src\/main\/ipc\/|pnpm-lock\.yaml$|package\.json$|electron\.vite\.config\.ts$|config\/(?:electron-builder|bundled-|scripts\/(?:desktop-distribution|native-build)\/))/.test(path)),
      directImports: { checked: imports.length, changes: importChanges },
      typeReferences: {
        changed: importChanges.filter((item) => item.typeReference),
        validation: 'source-path-diff-only'
      }
    },
    replay
  }
}

export async function preflight({ pinned, read, compare }) {
  const report = {
    schemaVersion: 1,
    status: 'unknown',
    baseline: pinned,
    validation: { installerBytes: 'not-downloaded', types: 'not-run', windowsBuild: 'not-run', runtime: 'not-run' },
    issues: []
  }
  try {
    report.official = await discover(read)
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

function summary(report) {
  const lines = ['## Orca upstream preflight', '', '- Status is **' + report.status + '**.']
  const official = report.official
  if (official?.tag) lines.push('- Official release is `' + official.tag + '`.')
  if (official?.commit) lines.push('- The tag resolves to `' + official.commit + '`.')
  if (official?.installerSha256) lines.push('- GitHub reports installer SHA-256 `' + official.installerSha256 + '`.')
  const result = report.comparison
  if (result) {
    const { electron, pnpm } = result.package.candidate
    if (electron && pnpm) lines.push('- The candidate declares Electron `' + electron + '` and pnpm `' + pnpm + '`.')
    const failed = result.replay.filter((row) => row.result === 'failed')
    lines.push('- ' + (result.replay.length - failed.length) + ' patches applied and ' + failed.length + ' failed.')
    if (failed.length) lines.push('- The JSON report lists patch errors and checks that skipped earlier failures.')
    const { manifest, theme, hostApi, patched, runtimeAndPreload, directImports } = result.changes
    lines.push('- Changed paths include ' + [
      manifest.length + ' manifest', theme.length + ' theme', hostApi.length + ' Host API',
      patched.length + ' patched', runtimeAndPreload.length + ' runtime or preload'
    ].join(', ') + ' files. Categories can overlap.')
    lines.push('- ' + directImports.changes.length + ' of ' + directImports.checked + ' direct imports need review.')
  }
  if (report.issues.length) lines.push('- The JSON report describes ' + report.issues.length + ' unconfirmed checks.')
  lines.push('- This check uses release metadata and source files. Installer bytes, TypeScript, the Windows build and runtime need separate validation.', '')
  return lines.join('\n')
}

async function main(directory) {
  mkdirSync(directory, { recursive: true })
  const scratch = mkdtempSync(join(directory, '.preflight-'))
  try {
    const pinned = readJson(join(project, 'desktop/versions.json'))
    const report = await preflight({
      pinned, read: github, compare: (candidate) => inspect({ root: project, scratch, base: pinned, candidate, remote: repository })
    })
    writeFileSync(join(directory, 'upstream-preflight.json'), JSON.stringify(report, null, 2) + '\n')
    const details = summary(report)
    writeFileSync(join(directory, 'upstream-preflight.md'), details)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, details)
    console.log(details)
  } finally {
    const ownedPath = realpathSync(scratch)
    if (!relative(realpathSync(directory), ownedPath).match(/^\.preflight-[a-z\d]+$/i)) {
      throw new Error('Unexpected preflight scratch path')
    }
    rmSync(ownedPath, { recursive: true, force: true, maxRetries: 5 })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error('Usage: node desktop/maintenance/upstream-preflight.mjs <report-directory>')
  await main(resolve(process.argv[2]))
}
