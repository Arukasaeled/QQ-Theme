import { compare } from 'semver'
import type {
  QQRelease, QQUpdateFailure, QQUpdateSource, QQUpdates, UpdateStatus
} from '../../shared/updater/update-status-types'
import {
  compareDesktopVersions, QQReleaseError, readDesktopReleases, readOrcaRelease
} from './qq-release-catalog.ts'

type FetchReleaseJson = (url: string, signal: AbortSignal) => Promise<unknown>
type UpdateTransport = {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  isOnline?: () => boolean
}

export function createReleaseJsonReader(transport: UpdateTransport): FetchReleaseJson {
  return async (url, signal) => {
    // Chromium can report online with no route to GitHub, so requests still need error handling.
    if (transport.isOnline?.() === false) throw new QQReleaseError('offline')
    const response = await transport.fetch(url, { signal, credentials: 'omit', cache: 'no-store' })
    if (response.status === 429 ||
        (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' ||
          response.headers.has('retry-after')))) throw new QQReleaseError('rate-limit')
    if (response.status === 407) throw new QQReleaseError('proxy')
    if (response.status === 404 && url.endsWith('/releases/latest')) {
      throw new QQReleaseError('no-release')
    }
    if (!response.ok) throw new QQReleaseError('http')
    try {
      return await response.json()
    } catch (error) {
      if (signal.aborted) throw error
      throw new QQReleaseError('invalid-response')
    }
  }
}

function failureCode(error: unknown, signal: AbortSignal): QQUpdateFailure {
  if (signal.aborted) return 'timeout'
  if (error instanceof QQReleaseError) return error.code
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || /ERR_(?:CONNECTION_)?TIMED_OUT/.test(error.message)) return 'timeout'
    if (error.message.includes('ERR_INTERNET_DISCONNECTED')) return 'offline'
    if (/(?:PROXY|TUNNEL_CONNECTION|ERR_BLOCKED_BY_CLIENT)/.test(error.message)) return 'proxy'
  }
  return 'network'
}

export async function checkQQUpdates(
  state: QQUpdates,
  disabled: boolean,
  publish: (status: UpdateStatus) => void,
  read: FetchReleaseJson,
  retry?: QQUpdateSource
): Promise<void> {
  const send = () => {
    state.revision++
    publish({ state: 'idle', qq: { ...state } })
  }
  if (state.orca.phase === 'checking' || state.qq.phase === 'checking') return
  const keys: QQUpdateSource[] = retry === 'orca' || retry === 'qq' ? [retry] : ['orca', 'qq']
  for (const key of keys) {
    state[key] = { phase: 'checking', lastSuccess: state[key].lastSuccess }
  }
  send()

  async function run(key: QQUpdateSource): Promise<void> {
    const signal = AbortSignal.timeout(key === 'orca' ? 6500 : 15000)
    const json = (url: string) => read(url, signal)
    const lastSuccess = state[key].lastSuccess
    try {
      if (disabled) throw new QQReleaseError('team-disabled')
      const result: QQRelease = key === 'orca'
        ? await readOrcaRelease(json)
        : await readDesktopReleases(json, state, state.desktopVersion, signal)
      const current = key === 'orca' ? state.version : state.desktopVersion
      state[key] = {
        phase: 'checked',
        lastSuccess: {
          ...result,
          at: Date.now(),
          comparison: key === 'orca'
            ? compare(result.latest, current)
            : compareDesktopVersions(result.latest, current)
        }
      }
    } catch (error) {
      state[key] = { phase: 'failed', failure: failureCode(error, signal), lastSuccess }
    }
    send()
  }

  await Promise.all(keys.map(run))
}
