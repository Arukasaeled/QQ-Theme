import { net } from 'electron'
import { compare, prerelease, valid } from 'semver'
import type { QQRelease, QQUpdates, UpdateStatus } from '../../shared/updater/update-status-types'

const repo = 'Arukasaeled/QQ-Theme'
const api = 'https://api.github.com/repos/'
const manifest = 'qq-desktop.json'

type Asset = { name: string; state: string; digest?: string }
type Release = { tag_name: string; prerelease: boolean; draft: boolean; assets: Asset[] }

async function json(url: string, signal: AbortSignal) {
  const response = await net.fetch(url, { signal, credentials: 'omit', cache: 'no-store' })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}

async function official(signal: AbortSignal): Promise<QQRelease> {
  const release: Release = await json(api + 'stablyai/orca/releases/latest', signal)
  const latest = valid(release.tag_name)
  if (!latest || prerelease(latest) || release.draft !== false || release.prerelease !== false) {
    throw new Error('Invalid stable release')
  }
  return { latest }
}

async function desktop(current: string, signal: AbortSignal): Promise<QQRelease> {
  const beta = prerelease(current) !== null
  let best: { latest: string; zip: Asset; hasManifest: boolean } | undefined
  for (let page = 1; ; page++) {
    const releases: Release[] = await json(api + repo + '/releases?per_page=100&page=' + page, signal)
    if (!Array.isArray(releases)) throw new Error('Invalid release list')
    for (const release of releases) {
      if (release.draft !== false || !release.tag_name?.startsWith('desktop-v')) continue
      const latest = release.tag_name.slice('desktop-v'.length)
      if (valid(latest) !== latest || (!beta && (release.prerelease || prerelease(latest)))) continue
      const assets = release.assets.filter((a) => a.state === 'uploaded')
      const zip = assets.find((a) => a.name === 'Orca-QQ-Theme-' + latest + '-win-x64.zip')
      if (zip && (!best || compare(latest, best.latest) > 0)) {
        best = { latest, zip, hasManifest: assets.some((a) => a.name === manifest) }
      }
    }
    if (releases.length < 100) break
  }
  if (!best) throw new Error('No published desktop ZIP')
  const { latest, zip } = best
  if (best.hasManifest) {
    try {
      const url = 'https://github.com/' + repo + '/releases/download/desktop-v' + latest + '/' + manifest
      const m = await json(url, signal)
      if (m.desktopVersion === latest && m.platform === 'win32' && m.arch === 'x64' &&
          m.zip === zip.name && typeof m.version === 'string' && valid(m.version) === m.version &&
          typeof m.commit === 'string' && /^[\da-f]{40}$/.test(m.commit) &&
          typeof m.sha256 === 'string' && /^[\da-f]{64}$/.test(m.sha256) &&
          (!zip.digest || zip.digest === 'sha256:' + m.sha256)) {
        return { latest, required: { version: m.version, commit: m.commit } }
      }
    } catch {
      // A missing or unreadable attachment cannot establish compatibility.
    }
  }
  return { latest }
}

// One in-memory snapshot for menu, tray, settings and their notifications.
export async function checkQQUpdates(
  state: QQUpdates,
  disabled: boolean,
  publish: (status: UpdateStatus) => void,
  retry?: 'orca' | 'qq'
): Promise<void> {
  const send = () => publish({ state: 'idle', qq: state })
  if (disabled || !net.fetch) {
    state.orca = state.qq = { phase: 'unsupported' }
    send()
    return
  }
  async function check(key: 'orca' | 'qq') {
    if ((retry && retry !== key) || state[key].phase === 'checking') return
    state[key] = { phase: 'checking' }
    send()
    try {
      const signal = AbortSignal.timeout(15000)
      const result = await (key === 'orca' ? official(signal) : desktop(state.desktopVersion, signal))
      const current = key === 'orca' ? state.version : state.desktopVersion
      state[key] = { ...result, phase: 'checked', at: Date.now(), comparison: compare(result.latest, current) }
    } catch {
      state[key] = { phase: 'failed' }
    }
    send()
  }
  await Promise.all([check('orca'), check('qq')])
}
