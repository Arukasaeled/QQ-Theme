import { compare, parse, prerelease, valid } from 'semver'
import type {
  QQBuild, QQCompatibilityIssue, QQRelease, QQUpdateFailure
} from '../../shared/updater/update-status-types'

const api = 'https://api.github.com/repos/'
const orcaRepo = 'stablyai/orca'
const qqRepo = 'Arukasaeled/QQ-Theme'
const manifest = 'qq-desktop.json'
const commitId = /^[\da-f]{40}$/
const sha256 = /^[\da-f]{64}$/
const tagPrefix = 'desktop-v'
type ReadJson = (url: string) => Promise<unknown>

type Asset = { name: string; state: string; digest?: string | null }
type Listing = { version: string; zip: Asset; hasManifest: boolean }
type BuildResult = { build: QQBuild } | { issue: QQCompatibilityIssue }

export class QQReleaseError extends Error {
  readonly code: QQUpdateFailure

  constructor(code: QQUpdateFailure) {
    super(code)
    this.code = code
  }
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function isVersion(value: unknown): value is string {
  return typeof value === 'string' && valid(value) === value
}

const alphaBetaOffset = 8

function releaseTrack(version: string): { channel: 'alpha' | 'beta'; number: number } | undefined {
  const parts = prerelease(version)
  if (!parts || parts.length !== 2 || (parts[0] !== 'alpha' && parts[0] !== 'beta') ||
      typeof parts[1] !== 'number') return undefined
  return { channel: parts[0], number: parts[1] }
}

export function compareDesktopVersions(a: string, b: string): number {
  const left = parse(a)
  const right = parse(b)
  if (!left || !right) return compare(a, b)
  for (const [x, y] of [
    [left.major, right.major], [left.minor, right.minor], [left.patch, right.patch]
  ]) {
    if (x !== y) return x < y ? -1 : 1
  }

  const leftTrack = releaseTrack(a)
  const rightTrack = releaseTrack(b)
  if (leftTrack && rightTrack) {
    const leftOrder = leftTrack.number + (leftTrack.channel === 'alpha' ? alphaBetaOffset : 0)
    const rightOrder = rightTrack.number + (rightTrack.channel === 'alpha' ? alphaBetaOffset : 0)
    if (leftOrder !== rightOrder) return leftOrder < rightOrder ? -1 : 1
    if (leftTrack.channel !== rightTrack.channel) return leftTrack.channel === 'alpha' ? 1 : -1
    return 0
  }
  if (!left.prerelease.length || !right.prerelease.length) {
    return !left.prerelease.length ? (right.prerelease.length ? 1 : 0) : -1
  }
  return compare(a, b)
}

function isBetaTrack(version: string): boolean {
  return releaseTrack(version)?.channel === 'beta'
}

export async function readOrcaRelease(read: ReadJson): Promise<QQRelease> {
  const base = api + orcaRepo
  const release = record(await read(base + '/releases/latest'))
  const tag = release.tag_name
  const latest = typeof tag === 'string' && valid(tag)
  if (!latest || prerelease(latest) || release.draft !== false || release.prerelease !== false) {
    throw new QQReleaseError('invalid-response')
  }
  let commit: string | undefined
  try {
    let point = record(record(await read(base + '/git/ref/tags/' + encodeURIComponent(tag as string))).object)
    for (let depth = 0; depth < 5; depth++) {
      if (typeof point.sha !== 'string' || !commitId.test(point.sha)) break
      if (point.type === 'commit') {
        commit = point.sha
        break
      }
      if (point.type !== 'tag') break
      point = record(record(await read(base + '/git/tags/' + point.sha)).object)
    }
  } catch {
    // The stable version is still useful, while its build identity remains unconfirmed.
  }
  if (!commit) return { latest }
  try {
    const pkg = record(await read('https://raw.githubusercontent.com/' + orcaRepo + '/' + commit + '/package.json'))
    const electronVersion = record(pkg.devDependencies).electron
    if (pkg.version === latest && isVersion(electronVersion)) return { latest, commit, electronVersion }
  } catch {
    // A version and commit are useful even when Electron metadata cannot be confirmed.
  }
  return { latest, commit }
}

async function readDesktopBuild(read: ReadJson, entry: Listing): Promise<BuildResult> {
  if (!entry.hasManifest) return { issue: 'missing-manifest' }
  const { version, zip } = entry
  const url = 'https://github.com/' + qqRepo + '/releases/download/' + tagPrefix + version + '/' + manifest
  let data: Record<string, unknown>
  try {
    data = record(await read(url))
  } catch {
    return { issue: 'unavailable-manifest' }
  }
  if (data.desktopVersion !== version || data.platform !== 'win32' || data.arch !== 'x64' ||
      data.zip !== zip.name || !isVersion(data.version) || !isVersion(data.electronVersion) ||
      typeof data.commit !== 'string' || !commitId.test(data.commit) ||
      typeof data.sha256 !== 'string' || !sha256.test(data.sha256)) {
    return { issue: 'invalid-manifest' }
  }
  if (zip.digest == null) return { issue: 'missing-digest' }
  if (zip.digest !== 'sha256:' + data.sha256) return { issue: 'digest-mismatch' }
  return { build: { version: data.version, commit: data.commit, electronVersion: data.electronVersion } }
}

export function sameQQBuild(a: QQBuild, b: QQBuild): boolean {
  return a.version === b.version && a.commit === b.commit && a.electronVersion === b.electronVersion
}

export async function readDesktopReleases(
  read: ReadJson,
  installed: QQBuild,
  desktopVersion: string,
  signal: AbortSignal
): Promise<QQRelease> {
  const beta = isBetaTrack(desktopVersion)
  const listings: Listing[] = []
  for (let page = 1; ; page++) {
    signal.throwIfAborted()
    const releases = await read(api + qqRepo + '/releases?per_page=100&page=' + page)
    if (!Array.isArray(releases)) throw new QQReleaseError('invalid-response')
    for (const value of releases) {
      const release = record(value)
      if (release.draft !== false || typeof release.prerelease !== 'boolean' ||
          typeof release.tag_name !== 'string' || !release.tag_name.startsWith(tagPrefix)) continue
      const version = release.tag_name.slice(tagPrefix.length)
      const releasePrerelease = isVersion(version) ? prerelease(version) : null
      if (!isVersion(version) || (!beta && (release.prerelease ||
          (releasePrerelease && releaseTrack(version)?.channel !== 'alpha')))) continue
      if (!Array.isArray(release.assets)) continue
      const assets = release.assets.filter((a): a is Asset => {
        const asset = record(a)
        return asset.state === 'uploaded' && typeof asset.name === 'string'
      })
      const zip = assets.find((asset) => asset.name === 'Orca-QQ-Theme-' + version + '-win-x64.zip')
      if (zip) listings.push({ version, zip, hasManifest: assets.some((asset) => asset.name === manifest) })
    }
    if (releases.length < 100) break
  }
  listings.sort((a, b) => compareDesktopVersions(b.version, a.version))
  if (!listings.length) throw new QQReleaseError('no-release')

  const builds: (QQBuild & { desktopVersion: string })[] = []
  const issues = new Set<QQCompatibilityIssue>()
  const result: QQRelease = { latest: listings[0].version, builds }
  // Each catalog retains independently verified build tuples. A subsequent Orca-only retry
  // can select a match from this result without visiting GitHub's QQ release endpoint again.
  for (let i = 0; i < listings.length; i += 4) {
    signal.throwIfAborted()
    const batch = listings.slice(i, i + 4)
    const inspected = await Promise.all(batch.map((entry) => readDesktopBuild(read, entry)))
    for (const [index, entry] of inspected.entries()) {
      if ('issue' in entry) {
        issues.add(entry.issue)
        continue
      }
      const { build } = entry
      const version = batch[index].version
      if (i === 0 && index === 0) result.required = build
      if (!result.compatible && sameQQBuild(build, installed)) result.compatible = version
      if (!builds.some((existing) => sameQQBuild(existing, build))) {
        builds.push({ ...build, desktopVersion: version })
      }
    }
  }
  signal.throwIfAborted()
  if (issues.size) result.compatibilityIssues = [...issues]
  return result
}
