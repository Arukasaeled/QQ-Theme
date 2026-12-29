import { net } from 'electron'
import { compare } from 'semver'
import type { QQRelease, QQUpdates, UpdateStatus } from '../../shared/updater/update-status-types'
import { readDesktopReleases, readOrcaRelease } from './qq-release-catalog'

async function json(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await net.fetch(url, { signal, credentials: 'omit', cache: 'no-store' })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}

// The official build and its QQ recommendation must come from the same check.
export async function checkQQUpdates(
  state: QQUpdates,
  disabled: boolean,
  publish: (status: UpdateStatus) => void,
  retry?: 'orca' | 'qq'
): Promise<void> {
  const send = () => publish({ state: 'idle', qq: { ...state } })
  if (state.orca.phase === 'checking' || state.qq.phase === 'checking') return
  if (disabled || !net.fetch) {
    state.orca = state.qq = { phase: 'unsupported' }
    send()
    return
  }

  const cached = retry === 'qq' && state.orca.phase === 'checked' ? state.orca : undefined
  const checkOfficial = retry !== 'qq'
  if (checkOfficial) state.orca = { phase: 'checking' }
  state.qq = { phase: 'checking' }
  send()

  const finish = (key: 'orca' | 'qq', result: QQRelease | undefined) => {
    const current = key === 'orca' ? state.version : state.desktopVersion
    state[key] = result
      ? { ...result, phase: 'checked', at: Date.now(), comparison: compare(result.latest, current) }
      : { phase: 'failed' }
    send()
  }

  const officialSignal = AbortSignal.timeout(6500)
  const official = checkOfficial
    ? readOrcaRelease((url) => json(url, officialSignal)).then(
        (result) => { finish('orca', result); return result },
        () => { finish('orca', undefined); return undefined }
      )
    : Promise.resolve(cached)
  const signal = AbortSignal.timeout(15000)
  await Promise.all([
    official,
    readDesktopReleases((url) => json(url, signal), state, state.desktopVersion, official, signal).then(
      (result) => finish('qq', result),
      () => finish('qq', undefined)
    )
  ])
}
