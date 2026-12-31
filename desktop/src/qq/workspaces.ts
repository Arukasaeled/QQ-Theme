import { toast } from 'sonner'
import { profilePreference } from './profile-preferences'
import { linkSpace, parseCatalog, sessionKey, type Catalog } from './workspace-model'

const storageKey = (profile: string) => 'orca-qq-workspaces-v1-' + profile
function load(key: string) {
  try {
    return { data: parseCatalog(localStorage.getItem(key)), error: false }
  } catch {
    return { data: parseCatalog(null), error: true }
  }
}
const useCatalog = profilePreference(load)
export const useSpaces = (profile: string) => useCatalog(storageKey(profile))

export async function changeSpaces(profile: string, change: (draft: Catalog) => void) {
  const key = storageKey(profile)
  try {
    return await navigator.locks.request(key, () => {
      const data = parseCatalog(localStorage.getItem(key))
      change(data)
      localStorage.setItem(key, JSON.stringify(data))
      window.dispatchEvent(new StorageEvent('storage', { key }))
      return true
    })
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '工作区未能保存')
    return false
  }
}

export function rememberSpace(profile: string, space: string | null, host: string, workspace: string, session: string) {
  if (space) void changeSpaces(profile, data => linkSpace(data, sessionKey(host, workspace, session), space, true))
}

export type SpaceRequest = { key?: string; title?: string; path?: string }
export const spaceEvent = 'qq:workspace'
export function openSpaces(detail: SpaceRequest = {}) {
  window.dispatchEvent(new CustomEvent(spaceEvent, { detail }))
}
