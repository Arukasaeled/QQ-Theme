import { compare, prerelease, valid } from 'semver'
import type { QQBuild, QQRelease } from '../../shared/updater/update-status-types'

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

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

export async function readOrcaRelease(read: ReadJson): Promise<QQRelease> {
  const base = api + orcaRepo
  const release = record(await read(base + '/releases/latest'))
  const tag = release.tag_name
  const latest = typeof tag === 'string' && valid(tag)
  if (!latest || prerelease(latest) || release.draft !== false || release.prerelease !== false) {
    throw new Error('Invalid stable release')
  }
  try {
    let point = record(record(await read(base + '/git/ref/tags/' + encodeURIComponent(tag as string))).object)
    for (let depth = 0; depth < 5; depth++) {
      if (typeof point.sha !== 'string' || !commitId.test(point.sha)) break
      if (point.type === 'commit') return { latest, commit: point.sha }
      if (point.type !== 'tag') break
      point = record(record(await read(base + '/git/tags/' + point.sha)).object)
    }
  } catch {
    // The stable version is still useful, while its build identity remains unconfirmed.
  }
  return { latest }
}

async function readDesktopBuild(read: ReadJson, entry: Listing): Promise<QQBuild | undefined> {
  if (!entry.hasManifest) return undefined
  try {
    const { version, zip } = entry
    const url = 'https://github.com/' + qqRepo + '/releases/download/' + tagPrefix + version + '/' + manifest
    const data = record(await read(url))
    if (data.desktopVersion === version && data.platform === 'win32' && data.arch === 'x64' &&
        data.zip === zip.name && typeof data.version === 'string' && valid(data.version) === data.version &&
        typeof data.commit === 'string' && commitId.test(data.commit) &&
        typeof data.sha256 === 'string' && sha256.test(data.sha256) &&
        (zip.digest == null || zip.digest === 'sha256:' + data.sha256)) {
      return { version: data.version, commit: data.commit }
    }
  } catch {
    // A single unreadable manifest must not hide the rest of the catalog.
  }
  return undefined
}

export async function readDesktopReleases(
  read: ReadJson,
  installed: QQBuild,
  desktopVersion: string,
  official: Promise<QQRelease | undefined>,
  signal: AbortSignal
): Promise<QQRelease> {
  const beta = prerelease(desktopVersion) !== null
  const listings: Listing[] = []
  for (let page = 1; ; page++) {
    signal.throwIfAborted()
    const releases = await read(api + qqRepo + '/releases?per_page=100&page=' + page)
    if (!Array.isArray(releases)) throw new Error('Invalid release list')
    for (const value of releases) {
      const release = record(value)
      if (release.draft !== false || typeof release.prerelease !== 'boolean' ||
          typeof release.tag_name !== 'string' || !release.tag_name.startsWith(tagPrefix)) continue
      const version = release.tag_name.slice(tagPrefix.length)
      if (valid(version) !== version || (!beta && (release.prerelease || prerelease(version)))) continue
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
  listings.sort((a, b) => compare(b.version, a.version))
  if (!listings.length) throw new Error('No published desktop ZIP')

  const upstream = await official
  const result: QQRelease = { latest: listings[0].version }
  const sameBuild = (build: QQBuild, target: QQBuild) =>
    build.version === target.version && build.commit === target.commit
  const upgrade = upstream?.commit && compare(upstream.latest, installed.version) > 0
    ? { version: upstream.latest, commit: upstream.commit }
    : undefined
  // Process small batches in version order so network timing cannot change the selected version.
  for (let i = 0; i < listings.length; i += 4) {
    signal.throwIfAborted()
    const batch = listings.slice(i, i + 4)
    const builds = await Promise.all(batch.map((entry) => readDesktopBuild(read, entry)))
    for (const [index, build] of builds.entries()) {
      const version = batch[index].version
      if (!build) {
        if (!result.compatible) result.compatibilityUnconfirmed = true
        continue
      }
      if (i === 0 && index === 0) result.required = build
      if (!result.compatible && sameBuild(build, installed)) result.compatible = version
      if (upgrade && !result.upgrade && sameBuild(build, upgrade)) {
        result.upgrade = { ...upgrade, desktopVersion: version }
      }
    }
    if (result.compatible && (!upgrade || result.upgrade)) break
  }
  signal.throwIfAborted()
  return result
}
